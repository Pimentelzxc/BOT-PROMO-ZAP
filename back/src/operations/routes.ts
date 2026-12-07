import { Router, type Request, type Response } from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Config } from '../config.js';
import { AppError } from '../domain.js';
import { dbCheck } from '../db.js';
import {
  diagnosticOverview,
  diagnosticServices,
  probeIntegration,
  storeContexts,
} from './diagnostics.js';
import {
  abortPublications,
  currentStopEpoch,
  locallyStopped,
  publicationPolicy,
  releaseLocalStop,
  runtimeHash,
  stopLocally,
} from './guard.js';
import { runAutomationTest } from './test-runner.js';
type AuthRequest = Request & { db: SupabaseClient; userId: string };
const uuid = z.string().uuid();
export function operationsRouter(config: Config) {
  const router = Router();
  const route =
    (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => (req: Request, res: Response) =>
      fn(req as AuthRequest, res);
  const service =
    config.serviceRoleKey && config.supabaseUrl
      ? createClient(config.supabaseUrl, config.serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;
  async function ready(owner: string) {
    if (!service)
      throw new AppError(
        503,
        'Configure SUPABASE_SERVICE_ROLE_KEY no backend para diagnóstico, testes e controle da instalação.',
      );
    dbCheck(await service.rpc('bind_v1_owner', { p_owner: owner }));
    return service;
  }
  router.get(
    '/status',
    route(async (req, res) => {
      if (!service)
        return res.json({
          available: false,
          control: {
            test_mode: true,
            automatic_enabled: false,
            emergency_stopped: locallyStopped(config),
            revision: 0,
          },
          local_stopped: locallyStopped(config),
          services: [],
          tests: [],
          worker: { discovery: false, radar: false },
          message:
            'Configure a chave de serviço apenas no backend. Envios automáticos estão bloqueados.',
        });
      const db = await ready(req.userId);
      dbCheck(await db.rpc('prune_v1_operations'));
      const [control, services, tests, policy] = await Promise.all([
        db
          .from('installation_control')
          .select('test_mode,automatic_enabled,emergency_stopped,revision,authorized_at,stopped_at')
          .eq('owner_id', req.userId)
          .single(),
        diagnosticOverview(db, config, req.userId),
        db
          .from('automation_test_runs')
          .select('id,monitor_id,store_slug,status,steps,preview,started_at,finished_at')
          .eq('owner_id', req.userId)
          .order('started_at', { ascending: false })
          .limit(12),
        publicationPolicy(db, config, req.userId),
      ]);
      res.json({
        available: true,
        control: dbCheck(control),
        local_stopped: locallyStopped(config),
        live: policy.live,
        services,
        tests: dbCheck(tests) || [],
        worker: {
          discovery: Boolean(config.discovery?.workerEnabled),
          radar: Boolean(config.radar?.workerEnabled),
        },
        target: {
          instance: config.discovery?.evolutionInstance || null,
          channel: config.discovery?.channelJid || null,
        },
        message: policy.live
          ? 'Autorização central ativa. Cada oferta ainda passa por todas as validações.'
          : 'Automação bloqueada. O envio por clique possui autorização separada em WhatsApp; coleta, revisão e testes permanecem disponíveis.',
      });
    }),
  );
  router.post(
    '/diagnostics/:key',
    route(async (req, res) => {
      const key = z.enum(diagnosticServices).parse(req.params.key);
      const db = await ready(req.userId);
      const context =
        (await storeContexts(db, req.userId)).find((row) => row.store_slug === key)?.context_hash ||
        runtimeHash(config);
      const token = dbCheck(
        await db.rpc('claim_integration_probe', {
          p_owner: req.userId,
          p_key: key,
          p_context: context,
        }),
      );
      if (!token)
        throw new AppError(
          409,
          'Diagnóstico em andamento ou em intervalo de segurança. Atualize em um minuto.',
        );
      void probeIntegration(db, config, req.userId, key, token).catch(() =>
        console.info('Diagnóstico interrompido. Consulte o painel.'),
      );
      res.status(202).json({
        message:
          'Diagnóstico iniciado no servidor, sem publicação no WhatsApp. Atualize para acompanhar.',
      });
    }),
  );
  router.post(
    '/emergency-stop',
    route(async (req, res) => {
      const persistedLocal = stopLocally(config);
      try {
        const db = await ready(req.userId);
        const result = dbCheck(
          await db.rpc('v1_control', { p_owner: req.userId, p_action: 'stop' }),
        );
        res.json({
          control: result,
          local_persisted: persistedLocal,
          message:
            'Publicações interrompidas. Itens pendentes exigem revisão. Pedidos já aceitos pelo provedor podem concluir.',
        });
      } catch {
        throw new AppError(
          503,
          persistedLocal
            ? 'Parada persistida neste servidor. Não foi possível registrar a parada no banco; confira credenciais e conexão antes de reativar.'
            : 'Novos envios bloqueados neste processo, mas não foi possível persistir a parada. Mantenha o servidor interrompido e verifique disco e banco.',
        );
      }
    }),
  );
  router.post(
    '/test-mode',
    route(async (req, res) => {
      const db = await ready(req.userId);
      dbCheck(await db.rpc('v1_control', { p_owner: req.userId, p_action: 'test' }));
      abortPublications();
      res.json({ message: 'Modo de teste ativado. Autorização de envio real revogada.' });
    }),
  );
  router.post(
    '/tests',
    route(async (req, res) => {
      const input = z
        .object({
          monitor_id: uuid,
          store: z.enum(['mercado-livre', 'shopee', 'amazon', 'pichau', 'kabum', 'terabyte']),
        })
        .strict()
        .parse(req.body);
      const db = await ready(req.userId);
      dbCheck(await db.rpc('prune_v1_operations'));
      dbCheck(await db.rpc('v1_control', { p_owner: req.userId, p_action: 'test' }));
      abortPublications();
      const monitor = dbCheck(
        await db
          .from('radar_monitors')
          .select('id,stores,active')
          .eq('id', input.monitor_id)
          .eq('user_id', req.userId)
          .maybeSingle(),
      );
      if (!monitor?.active || !monitor.stores.includes(input.store))
        throw new AppError(422, 'Selecione um monitor ativo que inclua esta loja.');
      const recent = dbCheck(
        await db
          .from('automation_test_runs')
          .select('id')
          .eq('owner_id', req.userId)
          .gte('started_at', new Date(Date.now() - 60000).toISOString())
          .limit(1),
      );
      if (recent?.length) throw new AppError(409, 'Aguarde um minuto entre testes.');
      const result = await db
        .from('automation_test_runs')
        .insert({ owner_id: req.userId, monitor_id: input.monitor_id, store_slug: input.store })
        .select('*')
        .single();
      if (result.error?.code === '23505')
        throw new AppError(409, 'Já existe um teste em execução.');
      const run = dbCheck(result);
      void runAutomationTest(db, config, req.userId, run).catch(() =>
        console.info('Teste interrompido. Confira a conexão e o diagnóstico.'),
      );
      res.status(202).json({
        id: run.id,
        message:
          'Teste iniciado. Nenhuma mensagem será enviada pelo teste e a publicação real permanece desativada.',
      });
    }),
  );
  router.post(
    '/authorize',
    route(async (req, res) => {
      const input = z
        .object({
          confirmed_integrations: z.literal(true),
          confirmed_channel: z.literal(true),
          confirmed_live: z.literal(true),
          revision: z.number().int().min(1),
          stores: z
            .array(z.enum(['mercado-livre', 'shopee', 'amazon']))
            .min(1)
            .max(3),
        })
        .strict()
        .parse(req.body);
      const epoch = currentStopEpoch();
      const db = await ready(req.userId);
      const contexts = await storeContexts(db, req.userId);
      const hashes = Object.fromEntries(
        input.stores.map((slug) => [
          slug,
          contexts.find((row) => row.store_slug === slug && row.automatic)?.context_hash ||
            'invalid',
        ]),
      );
      dbCheck(
        await db.rpc('v1_control', {
          p_owner: req.userId,
          p_action: 'authorize',
          p_runtime_hash: runtimeHash(config),
          p_store_hashes: hashes,
          p_confirmed: true,
          p_expected_revision: input.revision,
        }),
      );
      try {
        releaseLocalStop(config, epoch);
      } catch {
        throw new AppError(
          409,
          'O bloqueio local permanece ativo. Atualize o painel e revise a parada antes de autorizar novamente.',
        );
      }
      res.json({
        message: 'Publicação real autorizada somente para as APIs e configurações validadas.',
      });
    }),
  );
  return router;
}
