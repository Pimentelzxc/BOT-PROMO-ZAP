import { Router, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Config } from '../config.js';
import { AppError, canonicalUrl, categories, safeUrl } from '../domain.js';
import { seal } from '../crypto.js';
import {
  activeStoreSlugs,
  autoBlockReasons,
  candidateSchema,
  defaultStoreSettings,
  promotionalDescription,
  storeHosts,
  storeNames,
  storeSettingsSchema,
  storeSlugs,
  type StoreSettings,
} from './domain.js';
import { collectStore, credentialsFor, dbCheck, officialConnectionNote } from './service.js';
import { allowedPublicUrl, assertRobots, publicRequest } from './network.js';
import { createPublisher } from './publisher.js';
import { evaluateTrackedOffers } from '../radar/evaluate.js';

type AuthRequest = Request & { db: SupabaseClient; userId: string };
const uuid = z.string().uuid();
const credentialsSchema = z
  .object({
    access_token: z.string().trim().min(10).max(4096).optional(),
    app_id: z.string().regex(/^\d+$/).max(100).optional(),
    app_secret: z.string().min(5).max(4096).optional(),
    client_id: z.string().min(5).max(4096).optional(),
    client_secret: z.string().min(5).max(4096).optional(),
    partner_tag: z.string().min(3).max(100).optional(),
  })
  .strict();
const credentialKeys: Record<string, string[]> = {
  'mercado-livre': ['access_token'],
  shopee: ['app_id', 'app_secret'],
  amazon: ['client_id', 'client_secret', 'partner_tag'],
};
const publicSettings = (row: any) => {
  const { encrypted_credentials, run_token, ...settings } = row;
  return { ...settings, has_credentials: Boolean(encrypted_credentials) };
};
export function discoveryRouter(config: Config) {
  const router = Router();
  const route =
    (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => (req: Request, res: Response) =>
      fn(req as AuthRequest, res);
  router.get(
    '/status',
    route(async (_req, res) =>
      res.json({
        worker_enabled: Boolean(config.discovery?.workerEnabled && config.serviceRoleKey),
        official_schedule_available: Boolean(config.serviceRoleKey && config.adminEmails.length),
        publisher: {
          enabled: createPublisher(config).enabled,
          mode: createPublisher(config).enabled ? 'evolution' : 'manual',
          connection: 'not_checked',
          media_verified: Boolean(config.discovery?.mediaVerified),
        },
        policies: {
          scraping_auto_publish: false,
          feed_auto_publish: false,
          manual_auto_publish: false,
        },
      }),
    ),
  );
  router.get(
    '/stores',
    route(async (req, res) => {
      const rows = dbCheck(await req.db.from('store_settings').select('*')) || [];
      res.json(
        activeStoreSlugs.map((slug) => ({
          ...defaultStoreSettings,
          store_slug: slug,
          user_id: req.userId,
          name: storeNames[slug],
          ...publicSettings(rows.find((row) => row.store_slug === slug) || {}),
          capabilities: {
            official_api: ['mercado-livre', 'shopee', 'amazon'].includes(slug),
            scraping: false,
            automatic_complete: slug === 'amazon',
            image_download: slug !== 'amazon',
          },
          limitations:
            slug === 'mercado-livre'
              ? 'Consulta de vendedor autorizado. Sem geração pública de link de afiliado neste adaptador.'
              : slug === 'shopee'
                ? 'A consulta de ofertas não comprova estoque; envio automático bloqueado até existir validação oficial.'
                : slug === 'amazon'
                  ? 'Creators API NA 3.1 exige aprovação e Partner Tag válido. Imagens não são oferecidas para download.'
                  : slug === 'magalu'
                    ? 'Influenciador Magalu: use links oficiais cadastrados manualmente ou feed autorizado. Sem API de coleta integrada.'
                    : 'AliExpress: use links do programa de afiliados cadastrados manualmente ou feed autorizado. Sem API de coleta integrada.',
        })),
      );
    }),
  );
  router.put(
    '/stores/:slug',
    route(async (req, res) => {
      const slug = z.enum(activeStoreSlugs).parse(req.params.slug);
      const input = z
        .object({
          settings: z.record(z.string(), z.unknown()),
          credentials: credentialsSchema.optional(),
          clear_credentials: z.boolean().default(false),
          start_collection: z.boolean().default(false),
        })
        .strict()
        .parse(req.body);
      const start = input.start_collection;
      if (start && (input.settings.mode !== 'official_api' || input.clear_credentials))
        throw new AppError(422, 'Selecione API oficial e mantenha as credenciais para iniciar a coleta.');
      const settings = storeSettingsSchema.parse(start ? {
        ...input.settings,
        collection_enabled: true,
        collection_authorized: true,
        authorization_note: officialConnectionNote,
      } : input.settings);
      if (settings.mode === 'official_api' && !['mercado-livre', 'shopee', 'amazon'].includes(slug))
        throw new AppError(422, 'API oficial indisponível para esta loja.');
      if (settings.mode === 'scraping' && !['pichau', 'kabum', 'terabyte'].includes(slug))
        throw new AppError(422, 'Coletor de scraping indisponível para esta loja.');
      if (slug === 'amazon' && settings.image_download_allowed)
        throw new AppError(422, 'O adaptador Amazon não disponibiliza download de imagens.');
      if (settings.mode === 'scraping')
        for (const url of settings.page_urls) allowedPublicUrl(url, storeHosts[slug]);
      if (settings.mode === 'feed' && settings.feed_url)
        allowedPublicUrl(settings.feed_url, config.discovery?.feedHosts || []);
      if (
        input.credentials &&
        Object.keys(input.credentials).some((key) => !credentialKeys[slug]?.includes(key))
      )
        throw new AppError(422, 'Credencial incompatível com a loja selecionada.');
      const payload: Record<string, unknown> = {
        ...settings,
        user_id: req.userId,
        store_slug: slug,
        next_run_at: new Date().toISOString(),
      };
      let credentials = input.credentials;
      if (start) {
        const saved = dbCheck(await req.db.from('store_settings').select('*').eq('store_slug', slug).maybeSingle());
        credentials = { ...(saved ? credentialsFor(saved, config) : {}), ...input.credentials };
        if (!credentialKeys[slug]?.every((key) => credentials?.[key as keyof typeof credentials]))
          throw new AppError(422, 'Complete as credenciais da API oficial desta loja.');
        if (slug === 'mercado-livre' ? !settings.seller_id : !settings.keywords.length)
          throw new AppError(422, slug === 'mercado-livre' ? 'Informe o ID do vendedor autorizado.' : 'Informe pelo menos uma palavra-chave para a busca.');
      }
      if (credentials && Object.keys(credentials).length)
        payload.encrypted_credentials = seal(
          JSON.stringify(credentials),
          config.encryptionKey,
          `${req.userId}:discovery:${slug}`,
        );
      else if (input.clear_credentials) payload.encrypted_credentials = null;
      dbCheck(
        await req.db.from('store_settings').upsert(payload, { onConflict: 'user_id,store_slug' }),
      );
      if (start) {
        try {
          const result = await collectStore(req.db, payload as unknown as StoreSettings, config, undefined, {
            collectionOnly: true,
          });
          res.json({ ok: true, collection: result });
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
          res.json({ ok: true, collection_error: error.message });
        }
        return;
      }
      res.json({ ok: true });
    }),
  );
  router.post(
    '/stores/:slug/collect',
    route(async (req, res) => {
      const slug = z.enum(activeStoreSlugs).parse(req.params.slug);
      const settings = dbCheck(
        await req.db.from('store_settings').select('*').eq('store_slug', slug).maybeSingle(),
      ) as StoreSettings;
      if (!settings) throw new AppError(422, 'Configure e autorize a loja antes de coletar.');
      res.json(await collectStore(req.db, settings, config));
    }),
  );
  router.get(
    '/runs',
    route(async (req, res) =>
      res.json(
        dbCheck(
          await req.db
            .from('collection_runs')
            .select('id,store_slug,status,collected_count,detail,started_at,finished_at')
            .order('started_at', { ascending: false })
            .limit(20),
        ),
      ),
    ),
  );
  router.get(
    '/offers',
    route(async (req, res) => {
      const input = z
        .object({
          page: z.coerce.number().int().min(1).max(10000).default(1),
          search: z.string().max(100).optional(),
          store: z.enum(storeSlugs).optional(),
          category: z.enum(categories).optional(),
          source: z.enum(['official_api', 'scraping', 'feed', 'manual']).optional(),
          min_price: z.coerce.number().min(0).optional(),
          max_price: z.coerce.number().positive().optional(),
          min_discount: z.coerce.number().min(0).max(99).optional(),
          historical_low: z.enum(['true']).optional(),
          availability: z.enum(['true', 'false', 'unknown']).optional(),
          after: z.string().datetime({ offset: true }).optional(),
          before: z.string().datetime({ offset: true }).optional(),
          unpublished: z.enum(['true']).optional(),
          affiliate: z.enum(['yes', 'no']).optional(),
          favorite: z.enum(['true']).optional(),
          configured_only: z.enum(['true', 'false']).default('true'),
          discarded: z.enum(['true', 'false']).default('false'),
          sort: z.enum(['relevance', 'discount', 'price', 'recent']).default('relevance'),
        })
        .parse(req.query);
      let query = req.db
        .from('discovery_catalog')
        .select('*', { count: 'exact' })
        .eq('discarded', input.discarded === 'true');
      if (input.search)
        query = query.ilike('title', `%${input.search.replace(/[%_\\]/g, '\\$&')}%`);
      if (input.store) query = query.eq('store_slug', input.store);
      if (input.source) query = query.eq('source_kind', input.source);
      if (input.category) query = query.eq('category', input.category);
      if (input.min_price !== undefined) query = query.gte('current_price', input.min_price);
      if (input.max_price !== undefined) query = query.lte('current_price', input.max_price);
      if (input.min_discount !== undefined) query = query.gte('discount_pct', input.min_discount);
      if (input.historical_low) query = query.eq('historical_low_now', true);
      if (input.availability === 'unknown') query = query.is('available', null);
      else if (input.availability) query = query.eq('available', input.availability === 'true');
      if (input.after) query = query.gte('discovered_at', input.after);
      if (input.before) query = query.lte('discovered_at', input.before);
      if (input.unpublished) query = query.is('published_at', null);
      if (input.affiliate === 'no') query = query.is('affiliate_url', null);
      else if (input.affiliate === 'yes') query = query.not('affiliate_url', 'is', null);
      if (input.favorite) query = query.eq('favorite', true);
      if (input.configured_only === 'true') query = query.eq('matches_store_filters', true);
      const order = {
        relevance: 'relevance_score',
        discount: 'discount_pct',
        price: 'current_price',
        recent: 'discovered_at',
      }[input.sort];
      const result = await query
        .order(order, { ascending: input.sort === 'price', nullsFirst: false })
        .order('id')
        .range((input.page - 1) * 12, input.page * 12 - 1);
      res.json({ items: dbCheck(result), total: result.count || 0, page: input.page });
    }),
  );
  router.post(
    '/import',
    route(async (req, res) => {
      const input = z
        .object({
          store_slug: z.enum(activeStoreSlugs),
          items: z.array(candidateSchema).min(1).max(50),
          image_use_authorized: z.boolean().default(false),
        })
        .strict()
        .parse(req.body);
      const items = input.items.map((item) => {
        allowedPublicUrl(item.original_url, storeHosts[input.store_slug]);
        return {
          ...item,
          image_url: input.image_use_authorized ? item.image_url : null,
          affiliate_verified: false,
          canonical_url: canonicalUrl(item.original_url),
        };
      });
      const rows = dbCheck(
        await req.db.rpc('record_discoveries', {
          p_store: input.store_slug,
          p_source: 'manual',
          p_items: items,
        }),
      );
      await evaluateTrackedOffers(req.db, rows || [], req.userId);
      res.status(201).json({ items: rows });
    }),
  );
  router.get(
    '/offers/:id/history',
    route(async (req, res) => {
      const id = uuid.parse(req.params.id);
      const offer = dbCheck(
        await req.db.from('discovered_offers').select('*').eq('id', id).maybeSingle(),
      );
      if (!offer) throw new AppError(404, 'Oferta não encontrada.');
      const history = dbCheck(
        await req.db
          .from('price_observations')
          .select('id,price,price_basis,observed_at')
          .eq('discovered_offer_id', id)
          .order('observed_at', { ascending: false })
          .limit(120),
      );
      let comparisons: any[] = [];
      if (
        offer.comparison_key &&
        ['cash', 'installment'].includes(offer.price_basis) &&
        (offer.price_basis === 'cash' || offer.installment_count)
      ) {
        let peers = req.db
          .from('discovered_offers')
          .select('id,title,store_slug,current_price,price_basis,last_checked_at,original_url')
          .eq('comparison_key', offer.comparison_key)
          .eq('price_basis', offer.price_basis)
          .neq('store_slug', offer.store_slug)
          .eq('available', true)
          .eq('discarded', false)
          .gte('last_checked_at', new Date(Date.now() - 86400000).toISOString());
        if (offer.price_basis === 'installment')
          peers = peers.eq('installment_count', offer.installment_count);
        comparisons = dbCheck(await peers.limit(20)) || [];
      }
      res.json({ history, comparisons });
    }),
  );
  router.patch(
    '/offers/:id',
    route(async (req, res) => {
      const id = uuid.parse(req.params.id);
      const patch = z
        .object({
          affiliate_url: safeUrl.nullable().optional(),
          promotional_description: z.string().trim().min(1).max(3000).optional(),
          favorite: z.boolean().optional(),
          discarded: z.boolean().optional(),
          published: z.literal(true).optional(),
          confirmed: z.literal(true).optional(),
        })
        .strict()
        .parse(req.body);
      if (patch.published && !patch.confirmed)
        throw new AppError(422, 'Confirme que já publicou esta oferta manualmente.');
      dbCheck(await req.db.rpc('review_discovery', { p_id: id, p_patch: patch }));
      res.json({ ok: true });
    }),
  );
  router.post(
    '/offers/:id/enqueue',
    route(async (req, res) =>
      res.json({
        queue_id: dbCheck(
          await req.db.rpc('enqueue_discovered', {
            p_id: uuid.parse(req.params.id),
            p_automatic: false,
          }),
        ),
      }),
    ),
  );
  router.get(
    '/offers/:id/message',
    route(async (req, res) => {
      const offer = dbCheck(
        await req.db
          .from('discovered_offers')
          .select('*')
          .eq('id', uuid.parse(req.params.id))
          .maybeSingle(),
      );
      if (!offer) throw new AppError(404, 'Oferta não encontrada.');
      const settings = dbCheck(
        await req.db
          .from('store_settings')
          .select('*')
          .eq('store_slug', offer.store_slug)
          .maybeSingle(),
      );
      res.json({
        message: promotionalDescription(offer, offer.promotional_description),
        automatic_block_reasons: autoBlockReasons(offer, settings),
        link: offer.affiliate_url || offer.original_url,
      });
    }),
  );
  router.get(
    '/offers/:id/image',
    route(async (req, res) => {
      const offer = dbCheck(
        await req.db
          .from('discovered_offers')
          .select('store_slug,image_url')
          .eq('id', uuid.parse(req.params.id))
          .maybeSingle(),
      );
      if (!offer?.image_url) throw new AppError(404, 'Imagem indisponível.');
      const settings = dbCheck(
        await req.db
          .from('store_settings')
          .select('images_allowed,image_download_allowed')
          .eq('store_slug', offer.store_slug)
          .maybeSingle(),
      );
      if (
        !settings?.images_allowed ||
        !settings.image_download_allowed ||
        offer.store_slug === 'amazon'
      )
        throw new AppError(403, 'Download de imagem não autorizado para esta loja.');
      const cdnHosts: Record<string, string[]> = {
        pichau: ['media.pichau.com.br', 'www.pichau.com.br'],
        kabum: ['images.kabum.com.br', 'static.kabum.com.br'],
        terabyte: ['img.terabyteshop.com.br', 'www.terabyteshop.com.br'],
        'mercado-livre': ['http2.mlstatic.com'],
        shopee: ['down-br.img.susercontent.com'],
      };
      const hosts = cdnHosts[offer.store_slug] || [];
      const delay = await assertRobots(offer.image_url, hosts);
      const image = await publicRequest(offer.image_url, hosts, true, delay);
      const extensions: Record<string, string> = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif',
      };
      if (!extensions[image.contentType])
        throw new AppError(422, 'Formato de imagem não permitido.');
      res
        .type(image.contentType)
        .set(
          'Content-Disposition',
          `attachment; filename="vorka-${req.params.id}.${extensions[image.contentType]}"`,
        )
        .send(image.body);
    }),
  );
  return router;
}
