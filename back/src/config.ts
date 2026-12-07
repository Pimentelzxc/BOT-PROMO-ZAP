import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
export interface Config {
  port: number;
  origin: string;
  publicBaseUrl: string;
  supabaseUrl: string;
  anonKey: string;
  adminEmails: string[];
  encryptionKey: string;
  serviceRoleKey: string;
  trustProxy: boolean;
  operations?: { stateDirectory: string };
  discovery?: {
    workerEnabled: boolean;
    feedHosts: string[];
    evolutionUrl: string;
    evolutionKey: string;
    evolutionInstance: string;
    channelJid: string;
    channelVerified: boolean;
    mediaVerified: boolean;
    channelAdapter?: 'evolution' | 'vorka-v1';
  };
  radar?: {
    workerEnabled: boolean;
    batchSize: number;
    telegramEnabled: boolean;
    telegramToken: string;
    telegramChatId: string;
  };
}
export const config: Config = {
  port: Number(process.env.PORT || 3001),
  origin: process.env.APP_ORIGIN || 'http://localhost:5173',
  publicBaseUrl: process.env.PUBLIC_BASE_URL || 'http://localhost:5173',
  supabaseUrl: process.env.SUPABASE_URL || '',
  anonKey: process.env.SUPABASE_ANON_KEY || '',
  adminEmails: (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean),
  encryptionKey: process.env.CREDENTIALS_ENCRYPTION_KEY || '',
  serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  trustProxy: process.env.TRUST_PROXY === 'true',
  operations: { stateDirectory: process.env.VORKA_STATE_DIR || '' },
  discovery: {
    workerEnabled: process.env.DISCOVERY_WORKER_ENABLED === 'true',
    feedHosts: (process.env.FEED_ALLOWED_HOSTS || '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
    evolutionUrl: process.env.EVOLUTION_API_URL || '',
    evolutionKey: process.env.EVOLUTION_API_KEY || '',
    evolutionInstance: process.env.EVOLUTION_INSTANCE || '',
    channelJid: process.env.WHATSAPP_CHANNEL_JID || '',
    channelVerified: process.env.WHATSAPP_CHANNEL_VERIFIED === 'true',
    mediaVerified: process.env.WHATSAPP_CHANNEL_MEDIA_VERIFIED === 'true',
    channelAdapter: process.env.EVOLUTION_CHANNEL_ADAPTER === 'vorka-v1' ? 'vorka-v1' : 'evolution',
  },
  radar: {
    workerEnabled: process.env.RADAR_WORKER_ENABLED === 'true',
    batchSize: Math.min(4, Math.max(1, Number(process.env.RADAR_BATCH_SIZE) || 2)),
    telegramEnabled: process.env.TELEGRAM_NOTIFICATIONS_ENABLED === 'true',
    telegramToken: process.env.TELEGRAM_BOT_TOKEN || '',
    telegramChatId: process.env.TELEGRAM_CHAT_ID || '',
  },
};
export const configured = (c: Config) =>
  Boolean(c.supabaseUrl && c.anonKey && c.adminEmails.length === 1);
