import { Router, type Request } from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Config } from './config.js';
import { AppError, safeUrl } from './domain.js';
import { dbCheck } from './db.js';
import { credentialsFor } from './discovery/service.js';
import { shopeeConversions } from './shopee-conversions.js';
import { dayOffset, localDay, readWorkspace, saleSchema, scheduleStatus, updateWorkspace, workspaceDefaults, workspacePatch } from './workspace-state.js';

type AdminRequest = Request & { db: SupabaseClient; userId: string };
const pageSize = 1000;
async function metricRows<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>) {
  const rows: T[] = [];
  for (let offset = 0; offset < 15000; offset += pageSize) {
    const page = dbCheck(await query(offset, offset + pageSize - 1)) ?? [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
  throw new AppError(422, 'O período tem muitos registros. Escolha um intervalo menor.');
}

const dateRange = z.object({ from: z.string().date().optional(), to: z.string().date().optional() });
const round = (number: number) => Math.round(number * 100) / 100;

export function workspaceRouter(config: Config) {
  const router = Router();
  router.get('/', async (request, res) => {
    const { db, userId } = request as AdminRequest;
    const [state, settings] = await Promise.all([
      readWorkspace(config), db.from('automation_settings').select('channel_name,start_hour,end_hour,daily_limit,interval_minutes').eq('user_id', userId).maybeSingle(),
    ]);
    const prefs = state?.owner === userId ? state.settings : workspaceDefaults;
    const channel = dbCheck(settings) || { channel_name: 'VORKA PROMO', start_hour: 8, end_hour: 22, daily_limit: 20, interval_minutes: 15 };
    res.json({ ...prefs, channel, schedule: scheduleStatus(prefs.days, channel.start_hour, channel.end_hour) });
  });
  router.put('/', async (request, res) => {
    const { userId } = request as AdminRequest;
    const change = workspacePatch.parse(request.body);
    if (change.site?.enabled && !config.serviceRoleKey)
      throw new AppError(422, 'Configure a chave de serviço no backend para ativar a vitrine.');
    const state = await updateWorkspace(config, userId, (current) => ({ ...current, settings: { ...current.settings, ...change } }));
    res.json(state.settings);
  });
  router.get('/whatsapp', async (request, res) => {
    const c = config.discovery;
    const instance = c?.evolutionInstance || '';
    if (!c?.evolutionUrl || !c.evolutionKey || !/^[\w-]+$/.test(instance))
      return res.json({ connection: 'unconfigured', instance, name: null, number: null });
    const { db, userId } = request as AdminRequest;
    const today = localDay(new Date());
    const result = { connection: 'unavailable', instance, name: null as string | null, number: null as string | null,
      channel: null as { name: string | null; followers: number | null } | null };
    const query = Promise.all([
      db.from('publication_history').select('published_at').eq('user_id', userId).order('published_at', { ascending: false }).limit(1).maybeSingle(),
      db.from('publication_history').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('published_at', `${today}T00:00:00-03:00`),
    ]);
    try {
      const base = c.evolutionUrl.replace(/\/$/, '');
      const response = await fetch(`${base}/instance/fetchInstances?instanceName=${encodeURIComponent(instance)}`, {
        headers: { apikey: c.evolutionKey }, redirect: 'error', signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        const instances = z.array(z.object({ name: z.string(), connectionStatus: z.string(), ownerJid: z.string().nullish(), profileName: z.string().nullish() })).parse(await response.json());
        const record = instances.find((item) => item.name === instance);
        if (record) {
          result.connection = record.connectionStatus === 'open' ? 'connected' : 'disconnected';
          result.name = record.profileName || null;
          result.number = record.ownerJid?.match(/^(\d{10,15})(?::\d+)?@s\.whatsapp\.net$/)?.[1] || null;
        }
      }
      if (result.connection === 'connected' && c.channelAdapter === 'vorka-v1' && c.channelVerified) {
        const channel = await fetch(`${base}/vorka/channel/resolve/${encodeURIComponent(instance)}`, {
          method: 'POST', headers: { apikey: c.evolutionKey }, redirect: 'error', signal: AbortSignal.timeout(12000),
        });
        if (channel.ok) {
          const metadata = z.object({ id: z.string(), name: z.string().nullish(), followers: z.number().int().nonnegative().nullish() }).parse(await channel.json());
          if (metadata.id === c.channelJid) result.channel = { name: metadata.name ?? null, followers: metadata.followers ?? null };
        }
      }
    } catch { /* Nenhum dado do provedor vai para a resposta de erro. */ }
    const [latest, posted] = await query;
    return res.json({ ...result, last_post: dbCheck(latest)?.published_at ?? null, posted_today: posted.error ? null : posted.count });
  });
  router.get('/metrics', async (request, res) => {
    const { db, userId } = request as AdminRequest;
    const today = localDay(new Date());
    const input = dateRange.parse(request.query);
    const to = input.to || today;
    const from = input.from || dayOffset(to, -6);
    if (from > to || dayOffset(from, 89) < to || to > today)
      throw new AppError(422, 'Escolha um período de até 90 dias, encerrado até hoje.');
    const fromISO = `${from}T00:00:00-03:00`;
    const untilISO = `${dayOffset(to, 1)}T00:00:00-03:00`;
    const [posts, clickRows, latest, state] = await Promise.all([
      metricRows((start, end) => db.from('all_publications').select('published_at').eq('user_id', userId).gte('published_at', fromISO).lt('published_at', untilISO).order('published_at').range(start, end)),
      metricRows((start, end) => db.from('click_tracking').select('clicks').eq('user_id', userId).gte('day', from).lte('day', to).order('day').order('offer_id').range(start, end)),
      db.from('publication_history').select('published_at,delivery_mode,offers(id,title,marketplace_slug,image_url)').eq('user_id', userId).order('published_at', { ascending: false }).limit(8),
      readWorkspace(config),
    ]);
    const sales = (state?.owner === userId ? state.sales : []).filter((sale) => sale.date >= from && sale.date <= to);
    const series = new Map<string, { day: string; posts: number; commission: number }>();
    for (let day = from; day <= to; day = dayOffset(day, 1)) series.set(day, { day, posts: 0, commission: 0 });
    for (const post of posts) {
      const day = series.get(localDay(new Date(post.published_at)));
      if (day) day.posts++;
    }
    const stores = new Map<string, { store: string; sales: number; gross: number; commission: number }>();
    for (const sale of sales) {
      const store = stores.get(sale.store) || { store: sale.store, sales: 0, gross: 0, commission: 0 };
      store.sales++;
      store.gross = round(store.gross + sale.gross);
      store.commission = round(store.commission + sale.commission);
      stores.set(sale.store, store);
      const day = series.get(sale.date)!;
      day.commission = round(day.commission + sale.commission);
    }
    const totals = {
      posts: posts.length, clicks: clickRows.reduce((sum, row) => sum + Number(row.clicks), 0), sales: sales.length,
      commission: round(sales.reduce((sum, sale) => sum + sale.commission, 0)), gross: round(sales.reduce((sum, sale) => sum + sale.gross, 0)),
    };
    res.json({ from, to, totals, series: [...series.values()], stores: [...stores.values()], sales: sales.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20), latest: dbCheck(latest) });
  });
  router.post('/sales', async (request, res) => {
    const { userId } = request as AdminRequest;
    const { sales } = z.object({ sales: z.array(saleSchema).min(1).max(100) }).strict().parse(request.body);
    const today = localDay(new Date());
    if (sales.some((sale) => sale.date > today || sale.source !== 'csv')) throw new AppError(422, 'Confira as datas e a origem das vendas no CSV.');
    const state = await updateWorkspace(config, userId, (current) => {
      const synchronized = new Set(current.sales.filter((sale) => sale.source === 'shopee_estimated').map((sale) => sale.date));
      if (sales.some((sale) => sale.store === 'shopee' && synchronized.has(sale.date)))
        throw new AppError(409, 'O período já tem vendas da Shopee sincronizadas. Importe apenas as outras lojas nestas datas.');
      const rows = new Map(current.sales.map((sale) => [`${sale.store}:${sale.reference}`, sale]));
      for (const sale of sales) rows.set(`${sale.store}:${sale.reference}`, sale);
      if (rows.size > 10000) throw new AppError(422, 'A instalação atingiu o limite de 10.000 registros de vendas.');
      return { ...current, sales: [...rows.values()] };
    });
    res.json({ imported: sales.length, total: state.sales.length });
  });
  router.post('/sales/shopee', async (request, res) => {
    const { db, userId } = request as AdminRequest;
    const { from, to } = z.object({ from: z.string().date(), to: z.string().date() }).strict().parse(request.body);
    if (from > to || dayOffset(from, 30) < to || to > localDay(new Date()))
      throw new AppError(422, 'Selecione um período de até 31 dias, encerrado até hoje.');
    const settings = dbCheck(await db.from('store_settings').select('*').eq('user_id', userId).eq('store_slug', 'shopee').maybeSingle());
    if (!settings?.encrypted_credentials) throw new AppError(422, 'Conecte a API de afiliados da Shopee em Lojas e automação.');
    const sales = await shopeeConversions(credentialsFor(settings, config), from, to);
    await updateWorkspace(config, userId, (current) => {
      const fromInterval = (sale: (typeof current.sales)[number]) => sale.store === 'shopee' && sale.date >= from && sale.date <= to;
      if (current.sales.some((sale) => fromInterval(sale) && sale.source === 'csv'))
        throw new AppError(409, 'Já existem vendas da Shopee importadas por CSV no período. Escolha outras datas para evitar duplicidade.');
      const rows = [...current.sales.filter((sale) => !fromInterval(sale)), ...sales];
      if (rows.length > 10000) throw new AppError(422, 'A instalação atingiu o limite de 10.000 registros de vendas.');
      return { ...current, sales: rows };
    });
    res.json({ imported: sales.length });
  });
  return router;
}

export function storefrontRouter(config: Config) {
  const router = Router();
  const db = config.serviceRoleKey && config.supabaseUrl ? createClient(config.supabaseUrl, config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }) : null;
  let cache: { owner: string; images: boolean; until: number; offers: object[] } | undefined;
  router.get('/:slug', async (req, res) => {
    const state = await readWorkspace(config);
    if (!db || config.adminEmails.length !== 1 || !state?.settings.site.enabled || req.params.slug !== state.settings.site.slug)
      throw new AppError(404, 'Vitrine indisponível.');
    const images = state.settings.site.show_images;
    if (!cache || cache.owner !== state.owner || cache.images !== images || cache.until <= Date.now()) {
      const rows = dbCheck(await db.from('publication_history')
        .select('published_at,offers(id,title,marketplace_slug,affiliate_url,current_price,coupon,category,image_url,discovered_offers(store_slug))')
        .eq('user_id', state.owner).order('published_at', { ascending: false }).limit(60)) ?? [];
      const sources = images ? dbCheck(await db.from('store_settings').select('store_slug,images_allowed').eq('user_id', state.owner)) ?? [] : [];
      const offers = rows.flatMap(({ published_at, offers }) => {
        const offer = Array.isArray(offers) ? offers[0] : offers;
        if (!offer || !safeUrl.safeParse(offer.affiliate_url).success) return [];
        const { image_url, discovered_offers, ...publicOffer } = offer;
        const source = Array.isArray(discovered_offers) ? discovered_offers[0] : discovered_offers;
        const showImage = images && safeUrl.safeParse(image_url).success &&
          (!source || sources.some((settings) => settings.store_slug === source.store_slug && settings.images_allowed));
        return [{ ...publicOffer, published_at, ...(showImage ? { image_url } : {}) }];
      });
      cache = { owner: state.owner, images, until: Date.now() + 60000, offers };
    }
    const { brand, site } = state.settings;
    res.set('Cache-Control', 'no-store').json({ brand, site, offers: cache.offers });
  });
  return router;
}
