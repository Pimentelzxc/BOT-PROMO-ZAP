import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import axios from 'axios';
import { Router, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Config } from './config.js';
import { AppError, safeUrl } from './domain.js';
import { dbCheck } from './db.js';
import { defaultStoreSettings, storeHosts, type StoreSettings } from './discovery/domain.js';
import { lookupOfficialProduct } from './discovery/official.js';
import { credentialsFor } from './discovery/service.js';
import { allowedPublicUrl, assertRobots, networkBudget, pinnedAgent, userAgent } from './discovery/network.js';
import { mercadoLivreProductUrl, mercadoLivreSession } from './mercado-livre-session.js';

type Market = 'mercado-livre' | 'amazon' | 'shopee';
const markets: Record<Market, string[]> = {
  'mercado-livre': [...storeHosts['mercado-livre'], 'meli.la'],
  amazon: [...storeHosts.amazon, 'amzn.to', 'a.co'],
  shopee: [...storeHosts.shopee, 's.shopee.com.br', 'shope.ee'],
};
const shortHosts = new Set(['meli.la', 'amzn.to', 'a.co', 's.shopee.com.br', 'shope.ee']);
const groupId = z.string().regex(/^\d+(?:-\d+)?@g\.us$/);
const groupState = z.object({ id: groupId, name: z.string(), instance: z.string() });
type InboxGroup = z.infer<typeof groupState>;
type AdminRequest = Request & { userId: string; db: SupabaseClient };

function marketplace(url: URL) {
  return (Object.keys(markets) as Market[]).find((market) => markets[market].includes(url.hostname));
}

function isShort(url: URL) {
  return shortHosts.has(url.hostname) || (url.hostname === 'www.mercadolivre.com.br' && /^\/sec\//.test(url.pathname));
}

async function redirectLocation(url: URL) {
  const delay = await assertRobots(url.toString(), [url.hostname]);
  return networkBudget.run(url.hostname, delay, async () => {
    const agent = await pinnedAgent(url.hostname);
    try {
      const result = await axios.get(url.toString(), {
        maxRedirects: 0, proxy: false, timeout: 8000, httpsAgent: agent,
        headers: { 'User-Agent': userAgent }, responseType: 'stream', validateStatus: () => true,
      });
      result.data.destroy();
      return [301, 302, 303, 307, 308].includes(result.status) ? result.headers.location : null;
    } finally {
      agent.destroy();
    }
  });
}

export async function inboxProductLink(value: string, redirect = redirectLocation) {
  let url = new URL(safeUrl.parse(value));
  const market = marketplace(url);
  if (!market) throw new AppError(422, 'Use um link do Mercado Livre, da Amazon Brasil ou da Shopee.');
  for (let hop = 0; isShort(url) && hop < 3; hop++) {
    allowedPublicUrl(url.toString(), markets[market]);
    const location = await redirect(url).catch(() => null);
    if (!location) break;
    url = allowedPublicUrl(new URL(location, url).toString(), markets[market]);
  }
  if (isShort(url)) throw new AppError(422, 'Abra o link na loja e cole o endereço completo da página do produto.');
  url = allowedPublicUrl(url.toString(), storeHosts[market]);
  url.search = '';
  url.hash = '';
  if (market === 'mercado-livre') return { market, url: mercadoLivreProductUrl(url.toString()) };
  if (market === 'amazon') {
    const asin = url.pathname.match(/\/(?:dp|gp\/product)\/([a-z\d]{10})(?:\/|$)/i)?.[1];
    if (asin) return { market, url: `https://www.amazon.com.br/dp/${asin.toUpperCase()}` };
  }
  if (market === 'shopee') {
    const ids = url.pathname.match(/^\/product\/(\d+)\/(\d+)\/?$/) || url.pathname.match(/-i\.(\d+)\.(\d+)\/?$/);
    if (ids) return { market, url: `https://shopee.com.br/product/${ids[1]}/${ids[2]}` };
  }
  throw new AppError(422, 'Abra a oferta na loja e copie o endereço completo da página do produto.');
}

export function inboxMessageLinks(records: unknown[], group: string) {
  const results = new Map<string, { url: string; store: Market; received_at: string }>();
  for (const entry of records.slice(0, 50)) {
    const parsed = messageRecord.safeParse(entry);
    if (!parsed.success) continue;
    const row = parsed.data;
    if (row.key.remoteJid !== group || !row.key.fromMe) continue;
    const received = new Date(Number(row.messageTimestamp) * 1000);
    if (!Number.isFinite(received.getTime())) continue;
    const message = row.message;
    const text = message?.conversation ?? message?.extendedTextMessage?.text ??
      message?.imageMessage?.caption ?? message?.videoMessage?.caption;
    if (typeof text !== 'string') continue;
    for (const match of text.slice(0, 12000).matchAll(/https:\/\/[^\s<>"']+/gi)) {
      try {
        const raw = match[0].replace(/[),.!;\]}*]+$/, '');
        const url = new URL(safeUrl.parse(raw));
        const store = marketplace(url);
        if (!store || (url.port && url.port !== '443')) continue;
        if (!isShort(url)) url.search = '';
        url.hash = '';
        const clean = url.toString();
        if (!results.has(clean)) results.set(clean, { url: clean, store, received_at: received.toISOString() });
      } catch { /* Links inválidos e domínios externos não entram na caixa. */ }
    }
  }
  return [...results.values()].slice(0, 40);
}

const messageRecord = z.object({
  key: z.object({ remoteJid: z.string(), fromMe: z.boolean() }),
  messageTimestamp: z.union([z.number(), z.string()]),
  message: z.object({
    conversation: z.string().optional(),
    extendedTextMessage: z.object({ text: z.string().optional() }).optional(),
    imageMessage: z.object({ caption: z.string().optional() }).optional(),
    videoMessage: z.object({ caption: z.string().optional() }).optional(),
  }),
});

export function offerInboxRouter(config: Config, mlSession: ReturnType<typeof mercadoLivreSession>) {
  const router = Router();
  const c = config.discovery;
  const instance = c?.evolutionInstance || '';
  const available = Boolean(c?.evolutionUrl && c.evolutionKey && /^[\w-]+$/.test(instance));
  const encoded = encodeURIComponent(instance);
  const directory = config.operations?.stateDirectory || fileURLToPath(new URL('../../.vorka-state/', import.meta.url));
  const statePath = (owner: string) => join(directory, `offer-inbox-${z.string().uuid().parse(owner)}.json`);
  const route = (handler: (req: AdminRequest, res: Response) => Promise<unknown>) =>
    (req: Request, res: Response) => handler(req as AdminRequest, res);
  let creating = false;
  async function evolution(path: string, body?: object): Promise<unknown> {
    if (!available || !c) throw new AppError(503, 'Conecte a instância do WhatsApp para usar a caixa de entrada.');
    try {
      const response = await fetch(c.evolutionUrl.replace(/\/$/, '') + path, {
        method: body ? 'POST' : 'GET',
        headers: { apikey: c.evolutionKey, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(12000), redirect: 'error',
      });
      if (!response.ok) throw new AppError(422, `A Evolution recusou a operação (HTTP ${response.status}). Confira a conexão do WhatsApp.`);
      return await response.json();
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(503, 'A Evolution não respondeu. Confira a conexão e tente novamente.');
    }
  }
  async function readGroup(owner: string): Promise<InboxGroup | null> {
    try {
      const data = groupState.parse(JSON.parse(await readFile(statePath(owner), 'utf8')));
      return data.instance === instance ? data : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw new AppError(503, 'Não foi possível ler o grupo salvo da caixa de entrada.');
    }
  }
  router.get('/group', route(async (req, res) => res.json({ available, group: await readGroup(req.userId) })));
  router.post('/group', route(async (req, res) => {
    if (creating) throw new AppError(409, 'Aguarde a criação do grupo em andamento.');
    creating = true;
    try {
      const saved = await readGroup(req.userId);
      if (saved) return res.json({ group: saved });
      // Identificador fixo para recuperar uma criação que chegou à Evolution antes de uma falha local.
      const suffix = createHash('sha256').update(req.userId + ':' + instance).digest('hex').slice(0, 8);
      const name = `Vorka Promo • Entrada ${suffix}`;
      const description = `Caixa de entrada privada do Vorka (${suffix})`;
      const instances = z.array(z.object({ name: z.string(), connectionStatus: z.string(), ownerJid: z.string().nullish() }))
        .parse(await evolution(`/instance/fetchInstances?instanceName=${encoded}`));
      const account = instances.find((entry) => entry.name === instance && entry.connectionStatus === 'open');
      const ownNumber = account?.ownerJid?.match(/^(\d{10,15})(?::\d+)?@s\.whatsapp\.net$/)?.[1];
      if (!ownNumber) throw new AppError(422, 'A Evolution não confirmou o número da conta conectada.');
      const groups = z.array(z.unknown()).parse(await evolution(`/group/fetchAllGroups/${encoded}?getParticipants=false`));
      const expectedGroup = z.object({ id: groupId, subject: z.literal(name), desc: z.literal(description) });
      const matches = groups.map((group) => expectedGroup.safeParse(group)).flatMap((group) => group.success ? [group.data] : []);
      if (matches.length > 1) throw new AppError(409, 'Foram encontrados grupos de entrada duplicados. Confira os grupos no WhatsApp.');
      const result = matches[0] ?? await evolution(`/group/create/${encoded}`, {
        subject: name, description, participants: [ownNumber],
      });
      const id = z.object({ id: groupId }).parse(result).id;
      const group = { id, name, instance };
      await mkdir(directory, { recursive: true, mode: 0o700 });
      await writeFile(`${statePath(req.userId)}.tmp`, JSON.stringify(group), { mode: 0o600 });
      await rename(`${statePath(req.userId)}.tmp`, statePath(req.userId));
      return res.status(201).json({ group });
    } finally {
      creating = false;
    }
  }));
  router.get('/messages', route(async (req, res) => {
    const group = await readGroup(req.userId);
    if (!group) return res.json({ items: [] });
    const payload = await evolution(`/chat/findMessages/${encoded}`, {
      where: { key: { remoteJid: group.id, fromMe: true } }, page: 1, offset: 50,
    });
    const { messages } = z.object({ messages: z.object({ records: z.array(z.unknown()) }) }).parse(payload);
    return res.json({ items: inboxMessageLinks(messages.records, group.id) });
  }));
  router.post('/prepare', route(async (req, res) => {
    const input = z.object({ url: safeUrl }).strict().parse(req.body);
    const product = await inboxProductLink(input.url);
    const slug = product.market;
    const draft = { marketplace_slug: slug, original_url: product.url, affiliate_url: '', title: '', current_price: null as number | null, image_url: '', notice: '' };
    const row = dbCheck(await req.db.from('store_settings').select('*').eq('store_slug', slug).maybeSingle());
    const settings = { ...defaultStoreSettings, ...row, store_slug: slug, user_id: req.userId } as StoreSettings;
    const credentials = credentialsFor(settings, config);
    if (slug === 'amazon') {
      const account = dbCheck(await req.db.from('affiliate_accounts').select('identifier').eq('marketplace_slug', slug).maybeSingle());
      const tag = account?.identifier || credentials.partner_tag;
      if (typeof tag === 'string' && /^[a-z\d][a-z\d_-]{0,97}-\d{2}$/i.test(tag)) {
        const url = new URL(product.url);
        url.searchParams.set('tag', tag);
        draft.affiliate_url = url.toString();
      }
    }
    try {
      if (slug === 'mercado-livre') {
        const link = await mlSession.generate(req.userId, product.url);
        draft.affiliate_url = link.affiliate_url;
      }
      if (row?.mode === 'official_api' && row.encrypted_credentials) {
        const candidate = await lookupOfficialProduct(settings, credentials, product.url);
        draft.title = candidate.title;
        if (candidate.available !== false && ['standard', 'cash'].includes(candidate.price_basis))
          draft.current_price = candidate.current_price;
        if (candidate.affiliate_verified && candidate.affiliate_url) draft.affiliate_url = candidate.affiliate_url;
        if (settings.images_allowed && candidate.image_url) draft.image_url = candidate.image_url;
      } else if (slug === 'mercado-livre' && draft.affiliate_url) {
        const details = await mlSession.importProduct(req.userId, product.url);
        draft.title = details.title;
        draft.current_price = details.current_price;
        if (settings.images_allowed && details.image_url) draft.image_url = details.image_url;
      }
    } catch (error) {
      draft.notice = error instanceof AppError ? error.message : 'Confira os dados do produto na loja antes de publicar.';
    }
    if (!draft.notice && draft.current_price === null) draft.notice = 'Confira o nome, o preço e o estoque na loja antes de salvar.';
    if (!draft.affiliate_url) {
      const affiliateHelp = slug === 'amazon'
        ? 'Cadastre seu ID da Amazon em Afiliados ou informe seu link no editor.'
        : 'Informe seu link de afiliado no editor antes de salvar.';
      draft.notice = [draft.notice, affiliateHelp].filter(Boolean).join(' ');
    }
    return res.json(draft);
  }));
  return router;
}
