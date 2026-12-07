import { Router, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Config } from '../config.js';
import { AppError } from '../domain.js';
import { dbCheck } from '../db.js';
import { allowedPublicUrl } from '../discovery/network.js';
import { activeStoreSlugs, storeHosts } from '../discovery/domain.js';
import { defaultRadarSettings, monitorSchema, radarSettingsSchema, radarStores } from './domain.js';
import { hydrateMonitor, radarMessageFor } from './evaluate.js';
import { runRadarMonitor } from './worker.js';
import { telegramConfigured } from './notifications.js';
type AuthRequest = Request & { db: SupabaseClient; userId: string };
const uuid = z.string().uuid();
const pages = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(12),
});
const publicMonitor = (row: any) => {
  const { run_token, ...monitor } = hydrateMonitor(row) as any;
  return monitor;
};
export function radarRouter(config: Config) {
  const router = Router();
  const route =
    (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => (req: Request, res: Response) =>
      fn(req as AuthRequest, res);
  router.get(
    '/status',
    route(async (_req, res) =>
      res.json({
        worker_enabled: Boolean(config.radar?.workerEnabled && config.serviceRoleKey),
        telegram_configured: telegramConfigured(config),
        publication_policy: 'official_api_only',
        default_interval_minutes: 30,
      }),
    ),
  );
  router.get(
    '/monitors',
    route(async (req, res) => {
      const { page, page_size } = pages.parse(req.query);
      const state = z.enum(['active', 'paused', 'all']).parse(req.query.state || 'all');
      let query = req.db
        .from('radar_monitors')
        .select('*,radar_keywords(kind,term)', { count: 'exact' })
        .order('created_at', { ascending: false });
      if (state !== 'all') query = query.eq('active', state === 'active');
      const result = await query.range((page - 1) * page_size, page * page_size - 1);
      res.json({
        items: (dbCheck(result) || []).map(publicMonitor),
        total: result.count || 0,
        page,
      });
    }),
  );
  const save = (editing: boolean) =>
    route(async (req, res) => {
      const input = monitorSchema.parse(req.body);
      if (input.stores.some((store) => !(activeStoreSlugs as readonly string[]).includes(store)))
        throw new AppError(422, 'Selecione somente lojas disponíveis nas integrações ativas.');
      if (input.direct_url)
        allowedPublicUrl(
          input.direct_url,
          input.stores.flatMap((store) => storeHosts[store]),
        );
      const id = dbCheck(
        await req.db.rpc('save_radar_monitor', {
          p_payload: input,
          p_id: editing ? uuid.parse(req.params.id) : null,
        }),
      );
      res.status(editing ? 200 : 201).json({ id });
    });
  router.post('/monitors', save(false));
  router.put('/monitors/:id', save(true));
  router.patch(
    '/monitors/:id/state',
    route(async (req, res) => {
      const input = z.object({ active: z.boolean() }).strict().parse(req.body);
      const row = dbCheck(
        await req.db
          .from('radar_monitors')
          .update({
            ...input,
            ...(input.active ? { next_run_at: new Date().toISOString() } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq('id', uuid.parse(req.params.id))
          .select('id')
          .maybeSingle(),
      );
      if (!row) throw new AppError(404, 'Monitor não encontrado.');
      res.json({ ok: true });
    }),
  );
  router.post(
    '/monitors/:id/run',
    route(async (req, res) => {
      const row = dbCheck(
        await req.db
          .from('radar_monitors')
          .select('*,radar_keywords(kind,term)')
          .eq('id', uuid.parse(req.params.id))
          .maybeSingle(),
      );
      if (!row) throw new AppError(404, 'Monitor não encontrado.');
      const token = dbCheck(
        await req.db.rpc('claim_radar_monitor', { p_id: row.id, p_owner: req.userId }),
      );
      if (!token)
        throw new AppError(409, 'Monitor pausado, em execução ou em intervalo de segurança.');
      void runRadarMonitor(req.db, hydrateMonitor(row), config, { claimToken: token }).catch(() =>
        console.info('Radar: execução manual interrompida. Confira o histórico e a conexão.'),
      );
      res.status(202).json({
        status: 'running',
        message: 'Verificação iniciada no servidor. Atualize o painel para acompanhar.',
      });
    }),
  );
  router.get(
    '/results',
    route(async (req, res) => {
      const { page, page_size } = pages.parse(req.query);
      const input = z
        .object({
          monitor_id: uuid.optional(),
          offer_id: uuid.optional(),
          store: z.enum(radarStores).optional(),
          min_score: z.coerce.number().int().min(0).max(100).optional(),
          sort: z.enum(['score', 'price', 'recent']).default('score'),
          unpublished: z.enum(['true', 'false']).default('false'),
          include_inactive: z.enum(['true', 'false']).default('false'),
          compare: z.enum(['true', 'false']).default('false'),
        })
        .parse(req.query);
      let query = req.db
        .from(input.compare === 'true' ? 'radar_comparison' : 'radar_results')
        .select('*', { count: 'exact' })
        .eq('discarded', false);
      if (input.include_inactive !== 'true') query = query.eq('current_match', true);
      if (input.monitor_id) query = query.eq('monitor_id', input.monitor_id);
      if (input.store) query = query.eq('store_slug', input.store);
      if (input.offer_id) query = query.eq('discovered_offer_id', input.offer_id);
      if (input.min_score !== undefined) query = query.gte('current_score', input.min_score);
      if (input.unpublished === 'true') query = query.is('published_at', null);
      const result = await query
        .order(
          { score: 'current_score', price: 'current_price', recent: 'last_checked_at' }[input.sort],
          { ascending: input.sort === 'price' },
        )
        .order('id')
        .range((page - 1) * page_size, page * page_size - 1);
      res.json({ items: dbCheck(result) || [], total: result.count || 0, page });
    }),
  );
  router.get(
    '/results/:id/message',
    route(async (req, res) => {
      const result = await radarMessageFor(req.db, uuid.parse(req.params.id), req.userId);
      if (!result) throw new AppError(404, 'Resultado não encontrado.');
      res.json({
        message: result.message,
        template_body: result.template,
        link: result.match.offer.affiliate_url || result.match.offer.original_url,
      });
    }),
  );
  router.get(
    '/history',
    route(async (req, res) => {
      const input = z
        .object({
          match_id: uuid,
          days: z.coerce
            .number()
            .refine((n) => [7, 15, 30, 90].includes(n))
            .default(30),
          payment_key: z.string().max(600).optional(),
          compare: z.enum(['true', 'false']).default('true'),
        })
        .parse(req.query);
      const data = dbCheck(
        await req.db.rpc('radar_chart', {
          p_match: input.match_id,
          p_days: input.days,
          p_key: input.payment_key || null,
          p_compare: input.compare === 'true',
        }),
      );
      res.json(data);
    }),
  );
  router.get(
    '/alerts',
    route(async (req, res) => {
      const { page, page_size } = pages.parse(req.query);
      const filter = z.enum(['unread', 'all', 'archived']).parse(req.query.filter || 'unread');
      let query = req.db
        .from('radar_alerts')
        .select(
          'id,monitor_id,discovered_offer_id,kind,title,detail,created_at,read_at,archived_at,delivery_status,delivery_error',
          { count: 'exact' },
        )
        .order('created_at', { ascending: false });
      if (filter === 'archived') query = query.not('archived_at', 'is', null);
      else query = query.is('archived_at', null);
      if (filter === 'unread') query = query.is('read_at', null);
      const result = await query.range((page - 1) * page_size, page * page_size - 1);
      res.json({ items: dbCheck(result) || [], total: result.count || 0, page });
    }),
  );
  router.patch(
    '/alerts/:id',
    route(async (req, res) => {
      const input = z
        .object({ read: z.boolean().optional(), archived: z.boolean().optional() })
        .strict()
        .parse(req.body);
      const patch: Record<string, unknown> = {};
      if (input.read !== undefined) patch.read_at = input.read ? new Date().toISOString() : null;
      if (input.archived !== undefined)
        patch.archived_at = input.archived ? new Date().toISOString() : null;
      const row = dbCheck(
        await req.db
          .from('radar_alerts')
          .update(patch)
          .eq('id', uuid.parse(req.params.id))
          .select('id')
          .maybeSingle(),
      );
      if (!row) throw new AppError(404, 'Alerta não encontrado.');
      res.json({ ok: true });
    }),
  );
  router.get(
    '/settings',
    route(async (req, res) =>
      res.json({
        ...defaultRadarSettings,
        ...(dbCheck(
          await req.db.from('radar_settings').select('*').eq('user_id', req.userId).maybeSingle(),
        ) || {}),
      }),
    ),
  );
  router.put(
    '/settings',
    route(async (req, res) => {
      const input = radarSettingsSchema.parse(req.body);
      dbCheck(await req.db.from('radar_settings').upsert({ ...input, user_id: req.userId }));
      res.json({ ok: true });
    }),
  );
  router.get(
    '/logs',
    route(async (req, res) => {
      const { page, page_size } = pages.parse(req.query);
      let query = req.db
        .from('collector_logs')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false });
      if (req.query.monitor_id) query = query.eq('monitor_id', uuid.parse(req.query.monitor_id));
      const result = await query.range((page - 1) * page_size, page * page_size - 1);
      res.json({ items: dbCheck(result) || [], total: result.count || 0, page });
    }),
  );
  router.get(
    '/usage',
    route(async (req, res) => res.json(dbCheck(await req.db.rpc('radar_usage')))),
  );
  router.get(
    '/summary',
    route(async (req, res) => res.json(dbCheck(await req.db.rpc('radar_summary')))),
  );
  return router;
}
