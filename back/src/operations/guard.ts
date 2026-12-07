import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Config } from '../config.js';
import { dbCheck } from '../db.js';

export function runtimeHash(config: Config) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        admin: config.adminEmails,
        supabase: config.supabaseUrl,
        key: config.anonKey,
        service: config.serviceRoleKey,
        discovery: config.discovery,
        encryption: config.encryptionKey,
      }),
    )
    .digest('hex');
}
const controllers = new Set<AbortController>();
const stopped = new Set<string>();
let stopEpoch = 0;
export const currentStopEpoch = () => stopEpoch;
export function abortPublications() {
  for (const controller of controllers) controller.abort();
}
const stateDirectory = (config: Config) =>
  config.operations?.stateDirectory ||
  fileURLToPath(new URL('../../../.vorka-state/', import.meta.url));
const marker = (config: Config) => join(stateDirectory(config), 'emergency-stop');
export function locallyStopped(config: Config) {
  return stopped.has(stateDirectory(config)) || existsSync(marker(config));
}
export function stopLocally(config: Config) {
  stopEpoch++;
  stopped.add(stateDirectory(config));
  abortPublications();
  try {
    mkdirSync(stateDirectory(config), { recursive: true });
    writeFileSync(
      marker(config),
      'Publicacoes interrompidas. Reativacao exige autorizacao no painel.\n',
      { mode: 0o600 },
    );
    return true;
  } catch {
    return false;
  }
}
export function releaseLocalStop(config: Config, epoch = stopEpoch) {
  if (epoch !== stopEpoch) throw new Error('Parada de emergência ocorreu durante a ativação.');
  if (existsSync(marker(config))) unlinkSync(marker(config));
  stopped.delete(stateDirectory(config));
}
export function publicationSignal() {
  const controller = new AbortController();
  controllers.add(controller);
  return { signal: controller.signal, release: () => controllers.delete(controller) };
}
export async function publicationPolicy(
  db: SupabaseClient,
  config: Config,
  owner: string,
  store?: string,
) {
  if (config.adminEmails.length !== 1 || locallyStopped(config))
    return { live: false, test_mode: true, emergency_stopped: locallyStopped(config), revision: 0 };
  return dbCheck(
    await db.rpc('v1_policy', {
      p_owner: owner,
      p_runtime_hash: runtimeHash(config),
      p_store: store || null,
    }),
  ) as { live: boolean; test_mode: boolean; emergency_stopped: boolean; revision: number };
}
