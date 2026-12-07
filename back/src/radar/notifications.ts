import type { SupabaseClient } from '@supabase/supabase-js';
import type { Config } from '../config.js';
import { dbCheck } from '../db.js';
import { randomUUID } from 'node:crypto';
import { recordIntegrationActivity } from '../operations/telemetry.js';
export const alertNames: Record<string, string> = {
  target_hit: 'Preço-alvo atingido',
  historical_low: 'Novo menor preço histórico',
  significant_drop: 'Queda significativa de preço',
  back_in_stock: 'Produto novamente disponível',
  coupon_found: 'Cupom encontrado',
  expiring: 'Oferta com prazo próximo',
  collection_failure: 'Falha no monitoramento',
};
export function telegramConfigured(config: Config) {
  return Boolean(
    config.radar?.telegramEnabled &&
    /^\d+:[A-Za-z0-9_-]{15,}$/.test(config.radar.telegramToken) &&
    /^(?:-?\d+|@[A-Za-z0-9_]+)$/.test(config.radar.telegramChatId),
  );
}
export async function sendTelegram(
  config: Config,
  text: string,
): Promise<{ status: 'sent' | 'failed' | 'uncertain'; error?: string }> {
  if (!telegramConfigured(config))
    return { status: 'failed', error: 'Telegram não habilitado no servidor.' };
  try {
    const response = await fetch(
      `https://api.telegram.org/bot${config.radar!.telegramToken}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: config.radar!.telegramChatId,
          text: text.slice(0, 4096),
          link_preview_options: { is_disabled: true },
        }),
        signal: AbortSignal.timeout(15000),
        redirect: 'error',
      },
    );
    if (!response.ok)
      return {
        status: response.status >= 500 || response.status === 429 ? 'uncertain' : 'failed',
        error: `Telegram retornou HTTP ${response.status}.`,
      };
    const data = (await response.json()) as any;
    return data.ok === true && Number.isInteger(data.result?.message_id)
      ? { status: 'sent' }
      : { status: 'uncertain', error: 'Resultado da notificação não comprovado.' };
  } catch {
    return {
      status: 'uncertain',
      error: 'Resultado desconhecido. Não haverá repetição automática.',
    };
  }
}
export async function deliverRadarAlerts(
  db: SupabaseClient,
  config: Config,
  isAdmin: (userId: string) => Promise<boolean>,
) {
  if (!telegramConfigured(config)) return;
  const candidates =
    dbCheck(
      await db
        .from('radar_alerts')
        .select('id,user_id,kind,title,detail,discovered_offer_id,created_at')
        .eq('delivery_status', 'pending')
        .gte('created_at', new Date(Date.now() - 86400000).toISOString())
        .order('created_at')
        .limit(20),
    ) || [];
  for (const alert of candidates) {
    if (!(await isAdmin(alert.user_id))) continue;
    const settings = dbCheck(
      await db
        .from('radar_settings')
        .select('telegram_enabled')
        .eq('user_id', alert.user_id)
        .maybeSingle(),
    );
    if (!settings?.telegram_enabled) continue;
    const token = randomUUID();
    const claim = dbCheck(
      await db
        .from('radar_alerts')
        .update({
          delivery_status: 'sending',
          delivery_token: token,
          delivery_lease_until: new Date(Date.now() + 60000).toISOString(),
          delivery_attempts: 1,
        })
        .eq('id', alert.id)
        .eq('delivery_status', 'pending')
        .select('id'),
    );
    if (!claim?.length) continue;
    const text = `VORKA RADAR · ${alertNames[alert.kind] || alert.kind}\n\n${alert.title}\n${alert.detail}\n\n${config.publicBaseUrl.replace(/\/$/, '')}/#alerts`;
    const started = performance.now();
    const result = await sendTelegram(config, text);
    dbCheck(
      await db
        .from('radar_alerts')
        .update({
          delivery_status: result.status,
          delivery_error: result.error || null,
          delivery_token: null,
          delivery_lease_until: null,
        })
        .eq('id', alert.id)
        .eq('delivery_token', token),
    );
    await recordIntegrationActivity(
      db,
      alert.user_id,
      'telegram',
      started,
      result.status === 'sent' ? 'ready' : result.status === 'uncertain' ? 'uncertain' : 'error',
      result.error || 'Telegram confirmou o recebimento da mensagem pelo serviço.',
    );
  }
}
