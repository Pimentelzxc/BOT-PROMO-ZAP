import type { SupabaseClient } from '@supabase/supabase-js';
import type { Config } from '../config.js';
import { AppError } from '../domain.js';
import { dbCheck } from '../db.js';
import { collectStore } from '../discovery/service.js';
import { createPublisher } from '../discovery/publisher.js';
import { storeNames, type StoreSettings } from '../discovery/domain.js';
import { telegramConfigured } from '../radar/notifications.js';
import { runtimeHash } from './guard.js';
export const diagnosticServices = [
  'supabase',
  'whatsapp',
  'telegram',
  'mercado-livre',
  'shopee',
  'amazon',
] as const;
export async function storeContexts(db: SupabaseClient, owner: string) {
  return dbCheck(await db.rpc('v1_store_contexts', { p_owner: owner })) as {
    store_slug: string;
    context_hash: string;
    automatic: boolean;
  }[];
}
export async function checkWhatsApp(config: Config) {
  if (!createPublisher(config).enabled)
    throw new AppError(
      422,
      'Configure uma instância, um canal @newsletter e a validação de suporte do provedor.',
    );
  const c = config.discovery!;
  const response = await fetch(
    `${c.evolutionUrl.replace(/\/$/, '')}/instance/connectionState/${encodeURIComponent(c.evolutionInstance)}`,
    { headers: { apikey: c.evolutionKey }, signal: AbortSignal.timeout(10000), redirect: 'error' },
  );
  if (!response.ok) throw new AppError(422, `Provedor retornou HTTP ${response.status}.`);
  if (((await response.json()) as any).instance?.state !== 'open')
    throw new AppError(422, 'A única instância configurada não está conectada.');
  if (c.channelAdapter === 'vorka-v1') {
    const checked = await fetch(
      `${c.evolutionUrl.replace(/\/$/, '')}/vorka/channel/resolve/${encodeURIComponent(c.evolutionInstance)}`,
      { method: 'POST', headers: { apikey: c.evolutionKey, 'Content-Type': 'application/json' },
        body: '{}', signal: AbortSignal.timeout(15000), redirect: 'error' },
    );
    const channel = await checked.json() as any;
    if (!checked.ok || channel.id !== c.channelJid || !['OWNER', 'ADMIN'].includes(channel.role))
      throw new AppError(422, 'O adaptador não confirmou o canal configurado e a permissão de administrador. Nenhuma mensagem enviada.');
    if (c.mediaVerified && channel.media !== true)
      throw new AppError(422, 'O adaptador instalado não declarou suporte a foto. Atualize a imagem da Evolution antes de publicar com mídia.');
    return 'Instância conectada e canal confirmado pelo WhatsApp com permissão de administrador. Consulta sem envio; suporte a foto consultado no adaptador.';
  }
  return 'Instância conectada. Nenhuma mensagem enviada. Revise manualmente o suporte e a permissão do canal nesta release antes de autorizar.';
}
export async function probeIntegration(
  db: SupabaseClient,
  config: Config,
  owner: string,
  key: (typeof diagnosticServices)[number],
  token?: string,
) {
  const start = performance.now();
  let status = 'ready';
  let detail = '';
  let context = runtimeHash(config);
  try {
    if (key === 'supabase') {
      dbCheck(await db.from('profiles').select('id').eq('id', owner).limit(1));
      detail = 'Banco respondeu à consulta autenticada. Migrations operacionais acessíveis.';
    } else if (key === 'whatsapp') detail = await checkWhatsApp(config);
    else if (key === 'telegram') {
      if (!telegramConfigured(config))
        throw new AppError(422, 'Telegram opcional não configurado.');
      const response = await fetch(
        `https://api.telegram.org/bot${config.radar!.telegramToken}/getMe`,
        { signal: AbortSignal.timeout(10000), redirect: 'error' },
      );
      const data = (await response.json()) as any;
      if (!response.ok || data.ok !== true || data.result?.is_bot !== true)
        throw new AppError(422, 'O Telegram não confirmou o bot.');
      detail =
        'Token do bot confirmado via getMe, sem envio. Acesso ao chat e entrega não foram comprovados por esta consulta.';
    } else {
      const source = dbCheck(
        await db
          .from('store_settings')
          .select('*')
          .eq('user_id', owner)
          .eq('store_slug', key)
          .maybeSingle(),
      ) as StoreSettings | null;
      context =
        (await storeContexts(db, owner)).find((s) => s.store_slug === key)?.context_hash ||
        'unconfigured';
      if (
        !source?.collection_enabled ||
        !source.collection_authorized ||
        ['disabled', 'manual'].includes(source.mode)
      )
        throw new AppError(
          422,
          'Coleta desativada ou sem autorização. Importação manual permanece disponível.',
        );
      const result = await collectStore(db, source, config, owner, {
        radarMode: true,
        enqueueRadar: false,
      });
      detail = `Fonte autorizada respondeu; ${result.collected} ofertas registradas. Estoque, variantes e afiliado continuam sujeitos à validação individual. Nenhuma publicação executada.`;
    }
  } catch (error) {
    status = error instanceof AppError && error.status < 500 ? 'blocked' : 'error';
    detail =
      error instanceof AppError
        ? error.message
        : 'Serviço não respondeu ou devolveu contrato inválido. Confira o serviço e as permissões.';
  }
  const result = {
    owner_id: owner,
    service_key: key,
    status,
    detail,
    response_ms: Math.max(0, Math.round(performance.now() - start)),
    context_hash: context,
    checked_at: new Date().toISOString(),
  };
  if (token)
    dbCheck(
      await db
        .from('integration_checks')
        .update({ ...result, run_token: null, lease_until: null })
        .eq('service_key', key)
        .eq('run_token', token),
    );
  else dbCheck(await db.from('integration_checks').upsert(result));
  return result;
}
export async function diagnosticOverview(db: SupabaseClient, config: Config, owner: string) {
  const [checks, stores, runs, contexts, activity] = await Promise.all([
    db.from('integration_checks').select('*').eq('owner_id', owner),
    db
      .from('store_settings')
      .select(
        'store_slug,mode,collection_enabled,collection_authorized,auto_publish_enabled,last_error,last_run_at',
      )
      .eq('user_id', owner),
    db.rpc('v1_latest_collections', { p_owner: owner }),
    storeContexts(db, owner),
    db.from('integration_activity').select('*').eq('owner_id', owner),
  ]);
  const activityRows = dbCheck(activity) || [];
  const checkRows = dbCheck(checks) || [];
  const sources = dbCheck(stores) || [];
  const executions = (dbCheck(runs) || []) as any[];
  const result = diagnosticServices.map((key) => {
    const saved = checkRows.find((row) => row.service_key === key);
    const source = sources.find((row) => row.store_slug === key);
    const run = executions.find((row) => row.store_slug === key);
    const current =
      key === 'telegram'
        ? runtimeHash(config)
        : contexts.find((row) => row.store_slug === key)?.context_hash || runtimeHash(config);
    const stale = Boolean(saved && saved.context_hash !== current);
    const configured =
      key === 'supabase'
        ? true
        : key === 'whatsapp'
          ? createPublisher(config).enabled
          : key === 'telegram'
            ? telegramConfigured(config)
            : Boolean(source?.collection_enabled && source.collection_authorized);
    const event = activityRows.find((row) => row.service_key === key);
    const runtimeFailed =
      run &&
      saved &&
      Date.parse(run.started_at) > Date.parse(saved.checked_at) &&
      ['blocked', 'failed'].includes(run.status);
    return {
      key: key as string,
      name:
        storeNames[key as keyof typeof storeNames] ||
        (
          { supabase: 'Supabase', whatsapp: 'WhatsApp', telegram: 'Telegram' } as Record<
            string,
            string
          >
        )[key],
      status: !configured
        ? 'not_configured'
        : runtimeFailed
          ? 'error'
          : stale
            ? 'changed'
            : saved?.status || 'not_checked',
      detail: runtimeFailed
        ? run.detail
        : stale
          ? 'Configuração alterada. Execute um novo diagnóstico.'
          : saved?.detail || 'Nenhuma verificação executada.',
      last_execution: run?.started_at || source?.last_run_at || saved?.checked_at || null,
      last_status: run?.status || saved?.status || null,
      response_ms: run?.finished_at
        ? Math.max(0, Date.parse(run.finished_at) - Date.parse(run.started_at))
        : (saved?.response_ms ?? null),
      last_error: runtimeFailed
        ? run.detail
        : source?.last_error ||
          (['blocked', 'error'].includes(saved?.status) ? saved.detail : null),
      validated_at: saved?.status === 'ready' && !stale ? saved.checked_at : null,
      mode: source?.mode || null,
      automatic: contexts.find((row) => row.store_slug === key)?.automatic || false,
    };
  });
  for (const key of ['worker_discovery', 'worker_radar']) {
    const event = activityRows.find((row) => row.service_key === key);
    const enabled =
      key === 'worker_radar' ? config.radar?.workerEnabled : Boolean(config.serviceRoleKey && config.adminEmails.length === 1);
    result.push({
      key,
      name: key === 'worker_radar' ? 'Worker Radar' : 'Worker de coleta',
      status: !enabled ? 'not_configured' : event?.status || 'not_checked',
      detail: !enabled
        ? 'Worker desativado nesta configuração.'
        : event?.detail || (key === 'worker_discovery' && !config.discovery?.workerEnabled
          ? 'Busca agendada para APIs conectadas pelo painel.' : 'Execução ainda não observada.'),
      last_execution: event?.executed_at || null,
      last_status: event?.status || null,
      response_ms: event?.response_ms ?? null,
      last_error: event?.status === 'error' ? event.detail : null,
      validated_at: null,
      mode: null,
      automatic: false,
    });
  }
  for (const row of result) {
    const event = activityRows.find((item) => item.service_key === row.key);
    if (
      event &&
      (!row.last_execution || Date.parse(event.executed_at) > Date.parse(row.last_execution))
    ) {
      row.last_execution = event.executed_at;
      row.response_ms = event.response_ms;
      row.last_status = event.status;
      if (event.status !== 'ready') {
        row.status = 'error';
        row.detail = event.detail;
        row.last_error = event.detail;
      }
    }
  }
  return result;
}
