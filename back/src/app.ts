import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z, ZodError } from 'zod';
import { randomBytes } from 'node:crypto';
import { type Config, configured } from './config.js';
import {
  AppError,
  activeMarketplaces,
  canonicalUrl,
  defaultTemplate,
  offerSchema,
  renderMessage,
  safeUrl,
  settingsSchema,
  statuses,
} from './domain.js';
import { seal, unseal } from './crypto.js';
import { adapters } from './marketplaces.js';
import { mercadoLivreSession } from './mercado-livre-session.js';
import { mercadoLivreRouter } from './mercado-livre-routes.js';
import { offerInboxRouter } from './offer-inbox.js';
import { storefrontRouter, workspaceRouter } from './workspace.js';
import { discoveryRouter } from './discovery/routes.js';
import { createPublisher } from './discovery/publisher.js';
import { radarRouter } from './radar/routes.js';
import { operationsRouter } from './operations/routes.js';
import { manualPublication } from './manual-publication.js';
import { runtimeHash } from './operations/guard.js';

interface AuthRequest extends Request {
  db: SupabaseClient;
  userId: string;
}
const uuid = z.string().uuid();
const pagination = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  search: z.string().max(100).default(''),
});
function check<T>(result: { data: T; error: any }): T {
  if (result.error) {
    if (result.error.code === '23505')
      throw new AppError(409, 'Este produto já possui uma oferta. Edite a oferta existente.');
    if (result.error.code === 'P0001') throw new AppError(422, result.error.message);
    if (['42P01', 'PGRST202', 'PGRST205'].includes(result.error.code))
      throw new AppError(503, 'Execute a migration SQL no projeto Supabase antes de continuar.');
    throw new AppError(503, 'Não foi possível acessar o banco. Confira a conexão e as migrations.');
  }
  return result.data;
}
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };
function assertPublicKey(key: string) {
  if (key.startsWith('sb_publishable_')) return;
  try {
    const body = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
    if (body.role === 'anon') return;
  } catch {
    /* Invalid or private key */
  }
  throw new AppError(503, 'SUPABASE_ANON_KEY deve ser uma chave pública anon ou publishable.');
}
export function createApp(c: Config) {
  const app = express();
  const publicationKey = randomBytes(32).toString('hex');
  const manual = manualPublication(c);
  const mlSession = mercadoLivreSession(c);
  app.disable('x-powered-by');
  if (c.trustProxy) app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: c.origin.split(',').map((origin) => origin.trim()).filter(Boolean) }));
  app.use(express.json({ limit: '64kb' }));
  app.use(
    '/api',
    rateLimit({
      windowMs: 60000,
      limit: 180,
      skip: (req) => req.path === '/operations/emergency-stop',
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Muitas solicitações. Aguarde um minuto.' },
    }),
  );
  app.use(
    '/api/operations/emergency-stop',
    rateLimit({ windowMs: 60000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false }),
  );
  app.get('/api/health', (_req, res) =>
    res.json({
      status: 'ok',
      configured: configured(c),
      stage: 2,
      whatsapp: createPublisher(c).enabled ? 'configured_not_checked' : 'manual',
    }),
  );
  app.get('/api/config', (_req, res) => {
    if (c.adminEmails.length > 1)
      throw new AppError(503, 'A V1.0 aceita exatamente um administrador em ADMIN_EMAILS.');
    if (c.anonKey) assertPublicKey(c.anonKey);
    res.set('Cache-Control', 'no-store').json({
      configured: configured(c),
      supabaseUrl: c.supabaseUrl,
      supabaseAnonKey: c.anonKey,
      stage: 2,
      whatsappMode: createPublisher(c).enabled ? 'configured_not_checked' : 'manual',
    });
  });
  app.get(
    '/r/:token',
    rateLimit({ windowMs: 60000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false }),
    async (req, res) => {
      const token = uuid.parse(req.params.token);
      if (!configured(c)) throw new AppError(503, 'Serviço não configurado.');
      assertPublicKey(c.anonKey);
      const db = createClient(c.supabaseUrl, c.anonKey, clientOptions);
      const url = check(await db.rpc('resolve_tracking', { p_token: token }));
      if (!url) throw new AppError(404, 'Link não encontrado.');
      res.set('Cache-Control', 'no-store').redirect(302, safeUrl.parse(url));
    },
  );
  app.use('/api/storefront', storefrontRouter(c));
  app.use('/api', async (req, res, next) => {
    if (!configured(c))
      throw new AppError(503, 'Configure o Supabase e ADMIN_EMAILS no arquivo .env.');
    assertPublicKey(c.anonKey);
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new AppError(401, 'Faça login para continuar.');
    const db = createClient(c.supabaseUrl, c.anonKey, {
      ...clientOptions,
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user)
      throw new AppError(401, 'Sessão inválida ou expirada. Entre novamente.');
    if (!c.adminEmails.includes((data.user.email || '').toLowerCase()))
      throw new AppError(403, 'Este e-mail não está autorizado em ADMIN_EMAILS.');
    Object.assign(req, { db, userId: data.user.id });
    res.set('Cache-Control', 'no-store');
    next();
  });
  const route =
    (handler: (req: AuthRequest, res: Response) => Promise<unknown>) =>
    (req: Request, res: Response) =>
      handler(req as AuthRequest, res);
  app.use('/api/discovery', discoveryRouter(c));
  app.use('/api/radar', radarRouter(c));
  app.use('/api/operations', operationsRouter(c));
  app.use('/api/mercado-livre', mercadoLivreRouter(c, mlSession));
  app.use('/api/offer-inbox', offerInboxRouter(c, mlSession));
  app.use('/api/workspace', workspaceRouter(c));
  app.get(
    '/api/dashboard',
    route(async (req, res) => res.json(check(await req.db.rpc('dashboard_metrics')))),
  );
  app.get(
    '/api/offers',
    route(async (req, res) => {
      const { page, search } = pagination.parse(req.query);
      let query = req.db
        .from('offers')
        .select('*, publication_queue(id,status,scheduled_at)', { count: 'exact' })
        .order('created_at', { ascending: false });
      if (search) query = query.ilike('title', `%${search.replace(/[%_\\]/g, '\\$&')}%`);
      const result = await query.range((page - 1) * 12, page * 12 - 1);
      res.json({ items: check(result), total: result.count || 0, page });
    }),
  );
  app.post(
    '/api/offers',
    route(async (req, res) => {
      const payload = offerSchema.parse(req.body);
      z.enum(activeMarketplaces).parse(payload.marketplace_slug);
      const id = check(
        await req.db.rpc('save_offer', {
          p_payload: { ...payload, canonical_url: canonicalUrl(payload.original_url) },
        }),
      );
      res.status(201).json({ id });
    }),
  );
  app.put(
    '/api/offers/:id',
    route(async (req, res) => {
      const id = uuid.parse(req.params.id);
      const payload = offerSchema.parse(req.body);
      check(
        await req.db.rpc('save_offer', {
          p_id: id,
          p_payload: { ...payload, canonical_url: canonicalUrl(payload.original_url) },
        }),
      );
      res.json({ id });
    }),
  );
  app.delete(
    '/api/offers/:id',
    route(async (req, res) => {
      const id = uuid.parse(req.params.id);
      // A exclusão e a validação de estado são atômicas no banco.
      check(await req.db.rpc('delete_offer', { p_id: id }));
      res.status(204).end();
    }),
  );
  app.get(
    '/api/queue',
    route(async (req, res) => {
      const { page } = pagination.parse(req.query);
      const status = req.query.status ? z.enum(statuses).parse(req.query.status) : null;
      let query = req.db
        .from('publication_queue')
        .select(
          'id,user_id,offer_id,status,scheduled_at,attempts,last_error,created_at,updated_at,publication_mode,offers!inner(*),publication_history(delivery_mode)',
          { count: 'exact' },
        )
        .order('created_at', { ascending: false });
      if (status) query = query.eq('status', status);
      if (req.query.store) query = query.eq('offers.marketplace_slug', z.enum(activeMarketplaces).parse(req.query.store));
      const result = await query.range((page - 1) * 12, page * 12 - 1);
      res.json({ items: check(result), total: result.count || 0, page });
    }),
  );
  async function messageFor(req: AuthRequest, offer: any) {
    const [template, settings] = await Promise.all([
      req.db.from('message_templates').select('body').eq('is_default', true).maybeSingle(),
      req.db
        .from('automation_settings')
        .select('signature')
        .eq('user_id', req.userId)
        .maybeSingle(),
    ]);
    const body = check(template)?.body || defaultTemplate;
    const signature = check(settings)?.signature ?? '💜 VORKA PROMO';
    return renderMessage(
      offer,
      body,
      signature,
      `${c.publicBaseUrl.replace(/\/$/, '')}/r/${offer.tracking_token}`,
    );
  }
  app.get(
    '/api/offers/:id/message',
    route(async (req, res) => {
      const offer = check(
        await req.db.from('offers').select('*').eq('id', uuid.parse(req.params.id)).maybeSingle(),
      );
      if (!offer) throw new AppError(404, 'Oferta não encontrada.');
      const message = await messageFor(req, offer);
      const proof = seal(
        JSON.stringify({
          offerId: offer.id,
          updatedAt: offer.updated_at,
          message,
          imageUrl: offer.image_url || null,
          channel: c.discovery?.channelJid || '',
          context: runtimeHash(c),
          expires: Date.now() + 30 * 60000,
        }),
        publicationKey,
        req.userId,
      );
      res.json({ message, proof, image_url: offer.image_url, mode: 'manual',
        click_publish_eligible: !offer.discovery_id, channel: c.discovery?.channelJid || null });
    }),
  );
  app.get('/api/whatsapp/manual', route(async (req, res) => res.json(await manual.status(req.userId))));
  app.post('/api/whatsapp/manual/authorize', route(async (req, res) => {
    const input = z.object({ revision: z.number().int().min(1), confirmed: z.literal(true) }).strict().parse(req.body);
    res.json(await manual.authorize(req.userId, input.revision));
  }));
  app.post('/api/queue/:id/publish', route(async (req, res) => {
    const input = z.object({ proof: z.string().max(20000), verified: z.literal(true), dry_run: z.boolean().default(false), include_image: z.boolean().default(true) }).strict().parse(req.body);
    let snapshot: any;
    try {
      snapshot = JSON.parse(unseal(input.proof, publicationKey, req.userId));
      if (typeof snapshot.expires !== 'number' || snapshot.expires < Date.now() || !snapshot.message || !snapshot.offerId || !snapshot.updatedAt) throw new Error();
    } catch { throw new AppError(422, 'Prévia expirada ou inválida. Prepare a publicação novamente.'); }
    const result = await manual.send(req.userId, uuid.parse(req.params.id), snapshot, input.dry_run, input.include_image);
    res.status(result.kind === 'uncertain' ? 202 : 200).json(result);
  }));
  app.post(
    '/api/queue/:id/action',
    route(async (req, res) => {
      const id = uuid.parse(req.params.id);
      const input = z
        .object({
          action: z.enum(['approve', 'cancel', 'reschedule', 'release_now', 'confirm_manual']),
          scheduled_at: z.string().datetime({ offset: true }).optional(),
          verified: z.boolean().default(false),
          proof: z.string().max(20000).optional(),
        })
        .strict()
        .parse(req.body);
      let message: string | null = null;
      let expectedUpdatedAt: string | null = null;
      if (input.action === 'confirm_manual') {
        const queue = check(
          await req.db.from('publication_queue').select('offer_id').eq('id', id).maybeSingle(),
        );
        if (!queue) throw new AppError(404, 'Item não encontrado.');
        try {
          const snapshot = JSON.parse(unseal(input.proof || '', publicationKey, req.userId));
          if (snapshot.offerId !== queue.offer_id || snapshot.expires < Date.now())
            throw new Error();
          message = snapshot.message;
          expectedUpdatedAt = snapshot.updatedAt;
        } catch {
          throw new AppError(
            422,
            'Prévia expirada ou inválida. Prepare a publicação novamente antes de confirmar.',
          );
        }
      }
      check(
        await req.db.rpc('queue_action', {
          p_id: id,
          p_action: input.action,
          p_scheduled_at: input.scheduled_at || null,
          p_message: message,
          p_verified: input.verified,
          p_expected_updated_at: expectedUpdatedAt,
        }),
      );
      res.json({ ok: true });
    }),
  );
  app.get(
    '/api/settings',
    route(async (req, res) =>
      res.json(
        check(
          await req.db
            .from('automation_settings')
            .select('*')
            .eq('user_id', req.userId)
            .maybeSingle(),
        ),
      ),
    ),
  );
  app.put(
    '/api/settings',
    route(async (req, res) => {
      const payload = settingsSchema.parse(req.body);
      check(
        await req.db
          .from('automation_settings')
          .upsert({ ...payload, user_id: req.userId, enabled: false }),
      );
      res.json({ ok: true });
    }),
  );
  app.get(
    '/api/templates',
    route(async (req, res) =>
      res.json(
        check(
          await req.db
            .from('message_templates')
            .select('*')
            .order('updated_at', { ascending: false })
            .limit(50),
        ),
      ),
    ),
  );
  app.put(
    '/api/templates',
    route(async (req, res) => {
      const payload = z
        .object({
          id: uuid.optional(),
          name: z.string().trim().min(1).max(80),
          body: z.string().min(20).max(5000),
          is_default: z.boolean(),
        })
        .strict()
        .parse(req.body);
      if (
        !payload.body.includes('{{link}}') ||
        !payload.body.includes('{{title}}') ||
        !payload.body.includes('{{current_price}}')
      )
        throw new AppError(422, 'Mantenha {{title}}, {{current_price}} e {{link}} no template.');
      const id = check(
        await req.db.rpc('save_template', {
          p_id: payload.id || null,
          p_name: payload.name,
          p_body: payload.body,
          p_default: payload.is_default,
        }),
      );
      res.json({ id });
    }),
  );
  app.get(
    '/api/affiliates',
    route(async (req, res) => {
      const records = check(
        await req.db
          .from('affiliate_accounts')
          .select('marketplace_slug,identifier,encrypted_credentials,updated_at'),
      );
      res.json(
        (records || [])
          .filter((v) => (activeMarketplaces as readonly string[]).includes(v.marketplace_slug))
          .map((v) => ({
            marketplace_slug: v.marketplace_slug,
            identifier: v.identifier,
            has_credentials: Boolean(v.encrypted_credentials),
            updated_at: v.updated_at,
          })),
      );
    }),
  );
  app.put(
    '/api/affiliates/:slug',
    route(async (req, res) => {
      const slug = z.enum(activeMarketplaces).parse(req.params.slug);
      const input = z
        .object({
          identifier: z.string().trim().max(200),
          access_token: z.string().trim().min(10).max(4096).optional(),
          clear_credentials: z.boolean().optional(),
        })
        .strict()
        .parse(req.body);
      const payload: Record<string, unknown> = {
        user_id: req.userId,
        marketplace_slug: slug,
        identifier: input.identifier,
        updated_at: new Date().toISOString(),
      };
      if (input.access_token) {
        if (slug !== 'mercado-livre')
          throw new AppError(422, 'Esta integração aceita apenas links manuais nesta etapa.');
        payload.encrypted_credentials = seal(
          input.access_token,
          c.encryptionKey,
          `${req.userId}:${slug}`,
        );
      } else if (input.clear_credentials) payload.encrypted_credentials = null;
      check(
        await req.db
          .from('affiliate_accounts')
          .upsert(payload, { onConflict: 'user_id,marketplace_slug' }),
      );
      res.json({ ok: true });
    }),
  );
  app.post(
    '/api/import',
    route(async (req, res) => {
      const { url } = z.object({ url: safeUrl }).strict().parse(req.body);
      if ((await mlSession.state(req.userId)).configured) {
        res.json(await mlSession.importProduct(req.userId, url));
        return;
      }
      const account = check(
        await req.db
          .from('affiliate_accounts')
          .select('encrypted_credentials')
          .eq('marketplace_slug', 'mercado-livre')
          .maybeSingle(),
      );
      if (!account?.encrypted_credentials)
        throw new AppError(
          422,
          'Cadastre o token autorizado do Mercado Livre em Afiliados ou preencha a oferta manualmente.',
        );
      let token: string;
      try {
        token = unseal(
          account.encrypted_credentials,
          c.encryptionKey,
          `${req.userId}:mercado-livre`,
        );
      } catch {
        throw new AppError(
          503,
          'Não foi possível abrir a credencial. Confira a chave de criptografia ou cadastre o token novamente.',
        );
      }
      res.json(await adapters.get('mercado-livre')!.importProduct(url, token));
    }),
  );
  app.post('/api/automation/start', (_req, _res) => {
    throw new AppError(
      409,
      'Configure e autorize as automações individualmente em Lojas e automação. Não há início global de envios sem essas permissões.',
    );
  });
  app.post(
    '/api/automation/pause',
    route(async (req, res) => {
      check(
        await req.db
          .from('automation_settings')
          .update({ enabled: false })
          .eq('user_id', req.userId),
      );
      check(
        await req.db
          .from('store_settings')
          .update({ auto_publish_enabled: false })
          .eq('user_id', req.userId),
      );
      res.json({ enabled: false });
    }),
  );
  app.use((_req, _res, next) => next(new AppError(404, 'Recurso não encontrado.')));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ZodError)
      return res
        .status(422)
        .json({ error: error.issues.map((v) => `${v.path.join('.')}: ${v.message}`).join(' · ') });
    if (error instanceof AppError) return res.status(error.status).json({ error: error.message });
    if (error instanceof SyntaxError) return res.status(400).json({ error: 'JSON inválido.' });
    if (error instanceof Error && 'status' in error && error.status === 413)
      return res.status(413).json({ error: 'Requisição muito grande. Limite de 64 KB.' });
    // Não registrar requisições, tokens ou respostas externas.
    return res
      .status(500)
      .json({ error: 'Erro interno. Verifique a configuração do servidor e tente novamente.' });
  });
  return app;
}
