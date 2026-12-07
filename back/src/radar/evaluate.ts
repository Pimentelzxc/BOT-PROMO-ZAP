import type { SupabaseClient } from '@supabase/supabase-js';
import { dbCheck } from '../db.js';
import { autoBlockReasons } from '../discovery/domain.js';
import {
  defaultRadarSettings,
  matchProduct,
  scoreRadar,
  alertConditions,
  renderRadarMessage,
  type Monitor,
  monitorSchema,
} from './domain.js';

export function hydrateMonitor(row: any): Monitor {
  const byKind = (kind: string) =>
    (row.radar_keywords || [])
      .filter((word: any) => word.kind === kind)
      .map((word: any) => word.term);
  return {
    ...row,
    keywords: byKind('required'),
    negative_keywords: byKind('negative'),
    required_specs: byKind('specification'),
  };
}
export async function evaluateTrackedOffers(
  db: SupabaseClient,
  offers: any[],
  userId: string,
  options: { onlyMonitorId?: string; enqueue?: boolean } = {},
) {
  const managed = new Set<string>();
  if (!offers.length) return managed;
  let query = db
    .from('radar_monitors')
    .select('*,radar_keywords(kind,term)')
    .eq('user_id', userId)
    .eq('active', true)
    .overlaps('stores', [...new Set(offers.map((offer) => offer.store_slug))])
    .limit(100);
  if (options.onlyMonitorId) query = query.eq('id', options.onlyMonitorId);
  const monitorsResult = await query;
  if (monitorsResult.error && ['42P01', 'PGRST205'].includes(monitorsResult.error.code))
    return managed;
  const monitors = (dbCheck(monitorsResult) || [])
    .map(hydrateMonitor)
    .filter(
      (row) =>
        monitorSchema.safeParse(
          Object.fromEntries(
            Object.keys(monitorSchema.shape || {}).map((key) => [key, (row as any)[key]]),
          ),
        ).success,
    );
  if (!monitors.length) return managed;
  const [settingsResult, historyResult] = await Promise.all([
    db.from('radar_settings').select('*').eq('user_id', userId).maybeSingle(),
    db.rpc('radar_history_context', { p_ids: offers.map((offer) => offer.id), p_owner: userId }),
  ]);
  const settings = { ...defaultRadarSettings, ...(dbCheck(settingsResult) || {}) };
  const histories = dbCheck(historyResult) as any[];
  const evaluations = monitors.map((monitor) => ({
    monitor,
    rows: offers
      .filter((offer) => monitor.stores.includes(offer.store_slug))
      .map((offer) => ({ offer, verdict: matchProduct(monitor, offer) })),
  }));
  const peerQueries = evaluations.flatMap((group) =>
    group.rows
      .filter((row) => row.verdict.compatible)
      .map((row) => ({
        monitor_id: group.monitor.id,
        offer_id: row.offer.id,
        identity_key: row.verdict.identity.key,
        payment_key: row.verdict.payment_key,
        store_slug: row.offer.store_slug,
      })),
  );
  const peers = peerQueries.length
    ? (dbCheck(
        await db.rpc('radar_peer_prices', { p_queries: peerQueries, p_owner: userId }),
      ) as any[])
    : [];
  for (const { monitor, rows } of evaluations) {
    const payload = rows.map(({ offer, verdict }) => {
      if (!verdict.compatible) return { discovered_offer_id: offer.id, compatible: false };
      managed.add(offer.id);
      const history = histories.find(
        (point) =>
          point.discovered_offer_id === offer.id && point.payment_key === verdict.payment_key,
      ) || { samples: 0, history_days: 0, min_price: null, reference_price: null };
      const peer = peers.find(
        (point) => point.monitor_id === monitor.id && point.offer_id === offer.id,
      )?.peer_price;
      const scored = scoreRadar(
        {
          price: Number(offer.current_price),
          reference: history.reference_price === null ? null : Number(history.reference_price),
          peerPrice: peer == null ? null : Number(peer),
          target: monitor.target_price,
          available: offer.available,
          checkedAt: offer.last_checked_at,
          compatible: true,
          rating: offer.rating,
          historySamples: Number(history.samples),
          historyDays: Number(history.history_days),
        },
        settings.weights,
      );
      return {
        discovered_offer_id: offer.id,
        compatible: true,
        identity_key: verdict.identity.key,
        identity_method: verdict.identity.method,
        identity_confidence: verdict.identity.confidence,
        payment_key: verdict.payment_key,
        score: scored.score,
        score_details: scored.components,
        score_factors: scored.factors,
        reference_price: scored.verified_discount !== null ? history.reference_price : null,
        verified_discount: scored.verified_discount,
        history_confidence: scored.confidence,
        history_samples: history.samples,
        alert_state: {
          ...alertConditions(offer, monitor, history, scored.verified_discount, settings),
          coupon_key: offer.coupon_code || '',
          expiry_key: offer.offer_expires_at || '',
          low_price: String(offer.current_price),
        },
      };
    });
    if (!payload.length) continue;
    const saved = dbCheck(
      await db.rpc('save_radar_evaluations', {
        p_monitor: monitor.id,
        p_version: monitor.version,
        p_rows: payload,
        p_owner: userId,
      }),
    ) as any[];
    if (
      options.enqueue === false ||
      !settings.auto_publication_enabled ||
      !monitor.auto_publish_enabled
    )
      continue;
    const storesResult = await db
      .from('store_settings')
      .select('*')
      .eq('user_id', userId)
      .in('store_slug', monitor.stores);
    const stores = dbCheck(storesResult) || [];
    for (const match of saved) {
      const offer = offers.find((value) => value.id === match.discovered_offer_id);
      if (
        !offer ||
        match.score < settings.min_publication_score ||
        (monitor.min_discount > 0 &&
          (match.verified_discount === null || match.verified_discount < monitor.min_discount))
      )
        continue;
      if (
        autoBlockReasons(
          { ...offer, radar_managed: true },
          stores.find((store) => store.store_slug === offer.store_slug),
          Date.now(),
          false,
          true,
        ).length
      )
        continue;
      dbCheck(await db.rpc('enqueue_radar_match', { p_id: match.id, p_owner: userId }));
    }
  }
  return managed;
}
export async function radarMessageFor(db: SupabaseClient, matchId: string, userId: string) {
  const match = dbCheck(
    await db
      .from('radar_results')
      .select('*')
      .eq('id', matchId)
      .eq('user_id', userId)
      .maybeSingle(),
  );
  if (!match) return null;
  const settings = dbCheck(
    await db.from('radar_settings').select('template_body').eq('user_id', userId).maybeSingle(),
  );
  const template = settings?.template_body || defaultRadarSettings.template_body;
  return {
    match,
    template,
    message: renderRadarMessage(match.offer, { ...match, score: match.current_score }, template),
  };
}
