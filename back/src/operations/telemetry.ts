import type { SupabaseClient } from '@supabase/supabase-js';
export async function recordIntegrationActivity(
  db: SupabaseClient,
  owner: string,
  key: string,
  start: number,
  status: 'ready' | 'error' | 'uncertain',
  detail: string,
) {
  // Telemetria nunca decide elegibilidade nem converte um resultado de envio.
  try {
    await db.from('integration_activity').upsert({
      owner_id: owner,
      service_key: key,
      executed_at: new Date().toISOString(),
      response_ms: Math.max(0, Math.round(performance.now() - start)),
      status,
      detail: detail.slice(0, 1500),
    });
  } catch {
    /* Falha de diagnóstico não repete operações externas. */
  }
}
const owners = new WeakMap<SupabaseClient, string>();
export async function workerHeartbeat(
  db: SupabaseClient,
  key: 'worker_discovery' | 'worker_radar',
  start: number,
  ok: boolean,
) {
  try {
    let owner = owners.get(db);
    if (!owner) {
      const { data } = await db.from('installation_control').select('owner_id').maybeSingle();
      owner = data?.owner_id;
      if (owner) owners.set(db, owner);
    }
    if (owner)
      await recordIntegrationActivity(
        db,
        owner,
        key,
        start,
        ok ? 'ready' : 'error',
        ok
          ? 'Rodada do worker concluída; consulte as lojas para os resultados individuais.'
          : 'Rodada interrompida. Confira banco, migrations e permissões.',
      );
  } catch {
    /* Não muda o fluxo do worker. */
  }
}
