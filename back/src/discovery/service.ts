import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import cron from 'node-cron';
import type { Config } from '../config.js';
import { AppError, canonicalUrl } from '../domain.js';
import { unseal } from '../crypto.js';
import {
  activeStoreSlugs,
  autoBlockReasons,
  candidateSchema,
  promotionalDescription,
  type Candidate,
  type StoreSettings,
  storeHosts,
} from './domain.js';
import { collectScraping } from './scraping.js';
import { collectOfficial, revalidateOfficial, type Credentials } from './official.js';
import { allowedPublicUrl, assertRobots, publicRequest } from './network.js';
import { createPublisher } from './publisher.js';
import { dbCheck } from '../db.js';
export { dbCheck } from '../db.js';
import { evaluateTrackedOffers, radarMessageFor } from '../radar/evaluate.js';
import { paymentKey } from '../radar/domain.js';
import { publicationPolicy, publicationSignal } from '../operations/guard.js';
import { recordIntegrationActivity, workerHeartbeat } from '../operations/telemetry.js';
import { destinationAllows } from '../workspace-state.js';

export const officialConnectionNote = 'Coleta iniciada ao conectar as credenciais da API oficial pelo painel.';

export function credentialsFor(
  settings: StoreSettings & { encrypted_credentials?: string },
  config: Config,
): Credentials {
  if (!settings.encrypted_credentials) return {};
  try {
    return JSON.parse(
      unseal(
        settings.encrypted_credentials,
        config.encryptionKey,
        `${settings.user_id}:discovery:${settings.store_slug}`,
      ),
    );
  } catch {
    throw new AppError(
      503,
      'Credencial da loja indisponível. Confira a chave do servidor e cadastre novamente.',
    );
  }
}
export async function ingest(
  db: SupabaseClient,
  settings: StoreSettings,
  source: string,
  candidates: Candidate[],
  owner?: string,
  options: { radarManaged?: boolean; enqueueRadar?: boolean } = {},
) {
  for (const item of candidates)
    allowedPublicUrl(item.original_url, storeHosts[settings.store_slug]);
  const items = candidates.map((item) => ({
    ...item,
    category:
      item.category === 'Ofertas variadas' && settings.categories.length === 1
        ? settings.categories[0]
        : item.category,
    canonical_url: canonicalUrl(item.original_url),
    radar_managed: Boolean(options.radarManaged),
  }));
  const rows = dbCheck(
    await db.rpc('record_discoveries', {
      p_store: settings.store_slug,
      p_source: source,
      p_items: items,
      ...(owner ? { p_owner: owner } : {}),
    }),
  ) as any[];
  const managed = await evaluateTrackedOffers(db, rows, settings.user_id, {
    enqueue: options.enqueueRadar,
  });
  for (const row of rows) if (managed.has(row.id)) row.radar_managed = true;
  return rows;
}
export async function collectStore(
  db: SupabaseClient,
  settings: StoreSettings,
  config: Config,
  owner?: string,
  options: { radarMode?: boolean; enqueueRadar?: boolean; collectionOnly?: boolean } = {},
) {
  if (!(activeStoreSlugs as readonly string[]).includes(settings.store_slug))
    throw new AppError(
      422,
      'Esta loja foi retirada das integrações ativas. O histórico permanece disponível.',
    );
  const run = dbCheck(
    await db.rpc('begin_collection', {
      p_store: settings.store_slug,
      ...(owner ? { p_owner: owner } : {}),
    }),
  );
  let status = 'completed';
  let detail = 'Coleta concluída.';
  let count = 0;
  try {
    let candidates: Candidate[];
    if (settings.mode === 'scraping') candidates = await collectScraping(settings);
    else if (settings.mode === 'official_api')
      candidates = await collectOfficial(settings, credentialsFor(settings, config));
    else if (settings.mode === 'feed') {
      const hosts = config.discovery?.feedHosts || [];
      if (!hosts.length)
        throw new AppError(
          422,
          'Configure FEED_ALLOWED_HOSTS no servidor para autorizar hosts de feeds.',
        );
      allowedPublicUrl(settings.feed_url, hosts);
      const delay = await assertRobots(settings.feed_url, hosts);
      const response = await publicRequest(settings.feed_url, hosts, false, delay);
      let raw: unknown;
      try {
        raw = JSON.parse(String(response.body));
      } catch {
        throw new AppError(422, 'O feed deve ser JSON no contrato documentado.');
      }
      if (!Array.isArray(raw)) throw new AppError(422, 'O feed deve conter uma lista de produtos.');
      candidates = raw
        .slice(0, settings.product_limit)
        .map((item) => candidateSchema.parse({ ...item, affiliate_verified: false }));
    } else throw new AppError(422, 'Selecione uma modalidade de coleta válida.');
    const offers = await ingest(db, settings, settings.mode, candidates, owner, {
      radarManaged: options.radarMode,
      enqueueRadar: options.collectionOnly ? false : options.enqueueRadar,
    });
    count = offers.length;
    if (!options.collectionOnly && !options.radarMode && settings.mode === 'official_api' && settings.auto_publish_enabled) {
      for (const offer of offers)
        if (!autoBlockReasons(offer, settings).length)
          dbCheck(
            await db.rpc('enqueue_discovered', {
              p_id: offer.id,
              p_automatic: true,
              ...(owner ? { p_owner: owner } : {}),
            }),
          );
    }
    if (!count) detail = 'Nenhum produto retornado pela fonte. Nenhum resultado foi simulado.';
    return { run_id: run, collected: count, detail };
  } catch (error) {
    status = error instanceof AppError && error.status < 500 ? 'blocked' : 'failed';
    detail =
      error instanceof AppError
        ? error.message
        : 'Coleta falhou. Confira o contrato da fonte; use importação manual.';
    throw new AppError(error instanceof AppError ? error.status : 422, detail);
  } finally {
    // A concessão evita que uma execução antiga libere a coleta de outro processo.
    dbCheck(
      await db
        .from('store_settings')
        .update({
          running_until: null,
          run_token: null,
          last_error: status === 'completed' ? null : detail,
        })
        .eq('user_id', settings.user_id)
        .eq('store_slug', settings.store_slug)
        .eq('run_token', run),
    );
    dbCheck(
      await db
        .from('collection_runs')
        .update({ status, detail, collected_count: count, finished_at: new Date().toISOString() })
        .eq('id', run),
    );
  }
}
export async function processAutomatic(db: SupabaseClient, queue: any, config: Config) {
  if (!(await publicationPolicy(db, config, queue.user_id)).live) return;
  if (!(await destinationAllows(config, queue.user_id))) return;
  const publisher = createPublisher(config);
  if (!publisher.enabled) return;
  if (
    queue.radar_match_id &&
    !dbCheck(await db.rpc('radar_publication_ready', { p_queue: queue.id, p_require_fresh: false }))
  )
    return;
  if (!dbCheck(await db.rpc('auto_window_open', { p_owner: queue.user_id }))) return;
  const offer = dbCheck(
    await db.from('offers').select('*,discovered_offers(*)').eq('id', queue.offer_id).maybeSingle(),
  );
  const discovered = offer?.discovered_offers;
  if (!discovered || !(await destinationAllows(config, queue.user_id, discovered))) return;
  if (!(await publicationPolicy(db, config, queue.user_id, discovered.store_slug)).live) return;
  const settings = dbCheck(
    await db
      .from('store_settings')
      .select('*')
      .eq('user_id', queue.user_id)
      .eq('store_slug', discovered.store_slug)
      .maybeSingle(),
  ) as StoreSettings;
  if (
    !settings ||
    autoBlockReasons(discovered, settings, Date.now(), true, Boolean(queue.radar_match_id)).length
  )
    return;
  const fresh = await revalidateOfficial(discovered, settings, credentialsFor(settings, config));
  // Não publicar silenciosamente um preço diferente daquele que entrou na fila.
  if (
    fresh.current_price !== Number(discovered.current_price) ||
    fresh.available !== true ||
    !fresh.affiliate_verified ||
    (queue.radar_match_id && paymentKey(fresh) !== paymentKey(discovered))
  ) {
    await ingest(db, settings, 'official_api', [fresh], queue.user_id);
    dbCheck(
      await db
        .from('publication_queue')
        .update({
          status: 'awaiting_approval',
          last_error: 'Preço, disponibilidade ou link mudaram. Revise a oferta na central.',
          publication_mode: 'manual',
        })
        .eq('id', queue.id)
        .neq('status', 'publishing')
        .neq('status', 'published'),
    );
    return;
  }
  const rows = await ingest(db, settings, 'official_api', [fresh], queue.user_id, {
    enqueueRadar: false,
  });
  const latest = rows.find((row) => row.id === discovered.id);
  if (
    !latest ||
    autoBlockReasons(latest, settings, Date.now(), false, Boolean(queue.radar_match_id)).length ||
    !(await destinationAllows(config, queue.user_id, latest))
  )
    return;
  const claim = dbCheck(await db.rpc('claim_auto_publication', { p_id: queue.id }));
  if (!claim) return;
  const radar = queue.radar_match_id
    ? await radarMessageFor(db, queue.radar_match_id, queue.user_id)
    : null;
  const message = radar?.message || promotionalDescription(latest);
  const sending = publicationSignal();
  const sendStarted = performance.now();
  const result = await publisher
    .send(message, settings.images_allowed ? latest.image_url : null, {
      signal: sending.signal,
      beforeSend: async () =>
        Boolean((await publicationPolicy(db, config, queue.user_id, discovered.store_slug)).live) &&
        await destinationAllows(config, queue.user_id, latest),
    })
    .finally(sending.release);
  dbCheck(
    await db.rpc('finish_auto_publication', {
      p_id: queue.id,
      p_claim: claim,
      p_message: message,
      p_provider_id: result.kind === 'accepted' ? result.messageId : null,
      p_error: result.kind === 'accepted' ? null : result.error,
      p_uncertain: result.kind === 'uncertain',
    }),
  );
  await recordIntegrationActivity(
    db,
    queue.user_id,
    'whatsapp',
    sendStarted,
    result.kind === 'accepted' ? 'ready' : result.kind === 'uncertain' ? 'uncertain' : 'error',
    result.kind === 'accepted'
      ? 'Provedor aceitou a mensagem. A entrega final não foi comprovada.'
      : result.error,
  );
}
export function startDiscoveryWorker(config: Config) {
  if (
    config.adminEmails.length !== 1 ||
    !config.serviceRoleKey ||
    !config.supabaseUrl
  )
    return null;
  const db = createClient(config.supabaseUrl, config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  async function admin(userId: string) {
    const { data, error } = await db.auth.admin.getUserById(userId);
    return !error && config.adminEmails.includes((data.user?.email || '').toLowerCase());
  }
  return cron.schedule(
    '* * * * *',
    async () => {
      const started = performance.now();
      let ok = true;
      try {
        // Envio com resultado incerto nunca volta automaticamente à tentativa.
        if (config.discovery?.workerEnabled) dbCheck(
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
            .lt('lease_until', new Date().toISOString()),
        );
        let scheduled = db
          .from('store_settings')
          .select('*')
          .eq('collection_enabled', true)
          .in('store_slug', [...activeStoreSlugs])
          .lte('next_run_at', new Date().toISOString())
          .order('next_run_at')
          .limit(4);
        if (!config.discovery?.workerEnabled)
          scheduled = scheduled.eq('mode', 'official_api').eq('authorization_note', officialConnectionNote);
        const due = dbCheck(await scheduled) || [];
        for (const settings of due) {
          if (!(await admin(settings.user_id))) continue;
          try {
            await collectStore(db, settings, config, settings.user_id, {
              collectionOnly: !config.discovery?.workerEnabled,
            });
          } catch {
            /* Detalhes seguros ficam no histórico da coleta. */
          }
        }
        if (!config.discovery?.workerEnabled || !createPublisher(config).enabled) return;
        const queued =
          dbCheck(
            await db
              .from('publication_queue')
              .select('*')
              .eq('publication_mode', 'automatic')
              .in('status', ['pending', 'failed'])
              .lt('attempts', 3)
              .order('created_at')
              .limit(10),
          ) || [];
        for (const item of queued) {
          if (config.radar?.workerEnabled && item.radar_match_id) continue;
          if (
            (item.next_attempt_at && Date.parse(item.next_attempt_at) > Date.now()) ||
            !(await admin(item.user_id))
          )
            continue;
          try {
            await processAutomatic(db, item, config);
          } catch {
            await db
              .from('publication_queue')
              .update({
                publication_mode: 'manual',
                status: 'awaiting_approval',
                last_error:
                  'Revalidação oficial indisponível. Revise manualmente antes de publicar.',
              })
              .eq('id', item.id)
              .in('status', ['pending', 'failed']);
          }
        }
      } catch {
        ok = false;
        console.info('Descoberta: verifique conexão, migrations e configuração do worker.');
      } finally {
        await workerHeartbeat(db, 'worker_discovery', started, ok);
      }
    },
    { timezone: 'America/Sao_Paulo', noOverlap: true },
  );
}
