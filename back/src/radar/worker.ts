import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import cron from 'node-cron';
import type { Config } from '../config.js';
import { AppError, canonicalUrl } from '../domain.js';
import { dbCheck } from '../db.js';
import { collectStore, processAutomatic } from '../discovery/service.js';
import { allowedPublicUrl } from '../discovery/network.js';
import { activeStoreSlugs, storeHosts, type StoreSettings } from '../discovery/domain.js';
import { hydrateMonitor, evaluateTrackedOffers } from './evaluate.js';
import { matchProduct, type Monitor } from './domain.js';
import { deliverRadarAlerts } from './notifications.js';
import { workerHeartbeat } from '../operations/telemetry.js';

export async function runRadarMonitor(
  db: SupabaseClient,
  monitor: Monitor,
  config: Config,
  options: { claimToken?: string; dryRun?: boolean } = {},
) {
  const token =
    options.claimToken ||
    dbCheck(await db.rpc('claim_radar_monitor', { p_id: monitor.id, p_owner: monitor.user_id }));
  if (!token) throw new AppError(409, 'Monitor pausado, em execução ou em intervalo de segurança.');
  let total = 0;
  let retrySoon = false;
  let effectiveInterval: number = Infinity;
  try {
    const sources =
      dbCheck(
        await db
          .from('store_settings')
          .select('*')
          .eq('user_id', monitor.user_id)
          .in('store_slug', monitor.stores),
      ) || [];
    const windows = dbCheck(
      await db.rpc('radar_source_windows', { p_monitor: monitor.id, p_owner: monitor.user_id }),
    ) as any[];
    for (const slug of monitor.stores) {
      if (!(activeStoreSlugs as readonly string[]).includes(slug)) continue;
      const current = dbCheck(
        await db.from('radar_monitors').select('active,version').eq('id', monitor.id).maybeSingle(),
      );
      if (!current?.active || current.version !== monitor.version) break;
      const source = sources.find((row) => row.store_slug === slug) as StoreSettings | undefined;
      let status = 'reused';
      let detail = 'Resultados existentes consultados sem alterar a data de verificação.';
      let count = 0;
      try {
        const authorized = !(
          !source?.collection_enabled ||
          !source.collection_authorized ||
          ['disabled', 'manual'].includes(source.mode)
        );
        if (!authorized) {
          status = 'blocked';
          detail = `${slug}: coleta desativada ou sem autorização. Somente dados já importados serão avaliados.`;
        } else {
          const interval = Math.max(monitor.frequency_minutes, source.frequency_minutes);
          effectiveInterval = Math.min(effectiveInterval, interval);
          const window = windows.find((row) => row.store_slug === slug);
          const busy =
            Boolean(source.running_until && Date.parse(source.running_until) > Date.now()) ||
            Boolean(source.last_run_at && Date.parse(source.last_run_at) > Date.now() - 60000);
          const due =
            !window?.last_collected_at ||
            Date.parse(window.last_collected_at) + interval * 60000 <= Date.now();
          if (due && !busy) {
            const phrase = [
              monitor.brand,
              monitor.model || monitor.keywords.join(' ') || monitor.name,
              ...monitor.required_specs,
            ]
              .filter(Boolean)
              .join(' ')
              .slice(0, 240);
            const prepared = { ...source, keywords: [phrase] };
            if (monitor.direct_url) {
              try {
                allowedPublicUrl(monitor.direct_url, storeHosts[slug]);
                if (source.mode === 'scraping') prepared.page_urls = [monitor.direct_url];
                if (source.mode === 'official_api')
                  prepared.direct_product_url = monitor.direct_url;
              } catch {
                /* O link pertence a outra loja selecionada: a busca continua pela fonte configurada. */
              }
            }
            await collectStore(db, prepared, config, monitor.user_id, {
              radarMode: true,
              enqueueRadar: options.dryRun ? false : undefined,
            });
            status = 'collected';
            detail = 'Fonte autorizada consultada; preço e data preservados pelo coletor.';
          } else if (due && busy) {
            retrySoon = true;
            detail = 'Coletor compartilhado em execução ou cooldown. Nova tentativa em um minuto.';
          }
        }
        const offers =
          dbCheck(
            await db
              .from('discovered_offers')
              .select('*')
              .eq('user_id', monitor.user_id)
              .eq('store_slug', slug)
              .eq('discarded', false)
              .order('last_checked_at', { ascending: false })
              .limit(250),
          ) || [];
        await evaluateTrackedOffers(db, offers, monitor.user_id, {
          onlyMonitorId: monitor.id,
          enqueue: options.dryRun ? false : undefined,
        });
        count = offers.filter((offer) => matchProduct(monitor, offer).compatible).length;
        total += count;
        detail += ` ${count} produtos compatíveis no lote local (máximo de 250 por loja).`;
      } catch (error) {
        status = error instanceof AppError && error.status < 500 ? 'blocked' : 'failed';
        detail =
          error instanceof AppError
            ? error.message
            : 'Falha no monitoramento. Confira a fonte, o contrato e as permissões.';
      }
      dbCheck(
        await db.rpc('log_radar_collection', {
          p_monitor: monitor.id,
          p_store: slug,
          p_status: status,
          p_detail: detail,
          p_count: count,
          p_owner: monitor.user_id,
        }),
      );
    }
    return {
      compatible_count: total,
      next_check_minutes: retrySoon
        ? 1
        : Number.isFinite(effectiveInterval)
          ? effectiveInterval
          : monitor.frequency_minutes,
    };
  } finally {
    dbCheck(
      await db
        .from('radar_monitors')
        .update({
          run_token: null,
          running_until: null,
          next_run_at: new Date(
            Date.now() +
              (retrySoon
                ? 1
                : Number.isFinite(effectiveInterval)
                  ? effectiveInterval
                  : monitor.frequency_minutes) *
                60000,
          ).toISOString(),
        })
        .eq('id', monitor.id)
        .eq('run_token', token),
    );
  }
}
export function startRadarWorker(config: Config) {
  if (
    config.adminEmails.length !== 1 ||
    !config.radar?.workerEnabled ||
    !config.serviceRoleKey ||
    !config.supabaseUrl
  )
    return null;
  const db = createClient(config.supabaseUrl, config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const isAdmin = async (id: string) => {
    const { data, error } = await db.auth.admin.getUserById(id);
    return !error && config.adminEmails.includes((data.user?.email || '').toLowerCase());
  };
  return cron.schedule(
    '* * * * *',
    async () => {
      const started = performance.now();
      let ok = true;
      try {
        dbCheck(
          await db
            .from('publication_queue')
            .update({
              status: 'awaiting_approval',
              publication_mode: 'manual',
              claim_token: null,
              lease_until: null,
              last_error: 'Execução interrompida. Confira o canal antes de republicar.',
            })
            .eq('publication_mode', 'automatic')
            .eq('status', 'publishing')
            .not('radar_match_id', 'is', null)
            .lt('lease_until', new Date().toISOString()),
        );
        dbCheck(
          await db
            .from('radar_alerts')
            .update({
              delivery_status: 'uncertain',
              delivery_token: null,
              delivery_lease_until: null,
              delivery_error: 'Execução interrompida. Não será repetida automaticamente.',
            })
            .eq('delivery_status', 'sending')
            .lt('delivery_lease_until', new Date().toISOString()),
        );
        const due =
          dbCheck(
            await db
              .from('radar_due_monitors')
              .select('*')
              .eq('active', true)
              .lte('next_run_at', new Date().toISOString())
              .order('next_run_at')
              .order('priority_order')
              .limit(config.radar?.batchSize || 2),
          ) || [];
        for (const row of due) {
          if (!(await isAdmin(row.user_id))) continue;
          const full = dbCheck(
            await db
              .from('radar_monitors')
              .select('*,radar_keywords(kind,term)')
              .eq('id', row.id)
              .maybeSingle(),
          );
          if (!full) continue;
          try {
            await runRadarMonitor(db, hydrateMonitor(full), config);
          } catch {
            /* Falhas ficam nos registros seguros; concessões expiram. */
          }
        }
        const queued =
          dbCheck(
            await db
              .from('publication_queue')
              .select('*')
              .eq('publication_mode', 'automatic')
              .not('radar_match_id', 'is', null)
              .in('status', ['pending', 'failed'])
              .lt('attempts', 3)
              .order('created_at')
              .limit(10),
          ) || [];
        for (const queue of queued) {
          if (
            (queue.next_attempt_at && Date.parse(queue.next_attempt_at) > Date.now()) ||
            !(await isAdmin(queue.user_id))
          )
            continue;
          try {
            await processAutomatic(db, queue, config);
          } catch {
            await db
              .from('publication_queue')
              .update({
                status: 'awaiting_approval',
                publication_mode: 'manual',
                last_error: 'Radar não conseguiu revalidar os dados. Confira a oferta manualmente.',
              })
              .eq('id', queue.id)
              .in('status', ['pending', 'failed']);
          }
        }
        await deliverRadarAlerts(db, config, isAdmin);
      } catch {
        ok = false;
        console.info('Radar: verifique migrations, conexão e configuração do worker.');
      } finally {
        await workerHeartbeat(db, 'worker_radar', started, ok);
      }
    },
    { timezone: 'America/Sao_Paulo', noOverlap: true },
  );
}
