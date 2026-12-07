import { createClient } from '@supabase/supabase-js';
import cron from 'node-cron';
import { createApp } from './app.js';
import { config, configured } from './config.js';
import { startDiscoveryWorker } from './discovery/service.js';
import { startRadarWorker } from './radar/worker.js';

const discoveryWorker = startDiscoveryWorker(config);
const radarWorker = startRadarWorker(config);

const server = createApp(config).listen(config.port, '0.0.0.0', () => {
  console.info(
    `VORKA API: http://localhost:${config.port} | ${configured(config) ? 'Supabase configurado' : 'aguardando configuração do Supabase'} | WhatsApp manual`,
  );
});
// Apenas manutenção. Nenhuma mensagem é publicada por este job.
const retention =
  config.supabaseUrl && config.serviceRoleKey
    ? cron.schedule(
        '15 3 * * *',
        async () => {
          const db = createClient(config.supabaseUrl, config.serviceRoleKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });
          const { error } = await db.rpc('prune_old_records');
          const radarCleanup = await db.rpc('prune_radar_records');
          const discoveryCleanup = await db.rpc('prune_discovery_records');
          const operationsCleanup = await db.rpc('prune_v1_operations');
          console.info(
            error || discoveryCleanup.error || radarCleanup.error || operationsCleanup.error
              ? 'Retenção: falha; verifique as migrations e a chave de serviço.'
              : 'Retenção concluída.',
          );
        },
        { timezone: 'America/Sao_Paulo', noOverlap: true },
      )
    : null;
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.on(signal, () => {
    retention?.stop();
    discoveryWorker?.stop();
    radarWorker?.stop();
    server.close(() => process.exit(0));
  });
