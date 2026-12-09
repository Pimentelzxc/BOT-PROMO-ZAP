import { createClient, type SupabaseClient } from '@supabase/supabase-js';
export interface PublicConfig {
  configured: boolean;
  supabaseUrl: string;
  supabaseAnonKey: string;
}
export let auth: SupabaseClient | null = null;
// Vazio mantém o proxy local do Vite/nginx. Na Vercel, aponta para a API HTTPS.
const apiOrigin = (import.meta.env.VITE_API_ORIGIN || '').trim().replace(/\/$/, '');
export const apiUrl = (path: string) => `${apiOrigin}/api${path}`;

export interface OfferDraft {
  marketplace_slug: string;
  original_url: string;
  affiliate_url: string;
  title: string;
  current_price: number | null;
  image_url: string;
  notice: string;
}
export function initialize(config: PublicConfig) {
  if (config.configured && !auth) auth = createClient(config.supabaseUrl, config.supabaseAnonKey);
}
export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const { data } = auth ? await auth.auth.getSession() : { data: { session: null } };
  const response = await fetch(apiUrl(path), {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}),
      ...options.headers,
    },
  }).catch(() => {
    throw new Error('Sem conexão com o servidor. Confira sua rede e se a API está ligada.');
  });
  if (response.status === 204) return undefined as T;
  const result = await response
    .json()
    .catch(() => ({ error: 'Servidor indisponível. Confira se a API está ligada.' }));
  if (!response.ok) throw new Error(result.error || 'Não foi possível concluir a operação.');
  return result;
}
export const money = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);
export const dateTime = (v: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(v));
export const categories = [
  'Informática',
  'Hardware',
  'Games',
  'Videogames',
  'Celulares',
  'Eletrônicos',
  'Periféricos',
  'Casa e utilidades',
  'Ofertas variadas',
];
export const stores: Record<string, string> = {
  'mercado-livre': 'Mercado Livre',
  shopee: 'Shopee',
  amazon: 'Amazon',
  aliexpress: 'AliExpress',
  magalu: 'Magalu',
  kabum: 'KaBuM!',
  pichau: 'Pichau',
  terabyte: 'Terabyte',
};
export const activeStoreSlugs = ['mercado-livre', 'shopee', 'amazon', 'magalu', 'aliexpress'] as const;
export const activeStores = Object.fromEntries(activeStoreSlugs.map((slug) => [slug, stores[slug]]));
export const statusNames: Record<string, string> = {
  pending: 'Pendente',
  awaiting_approval: 'Aguardando aprovação',
  scheduled: 'Agendada · manual',
  publishing: 'Publicando',
  published: 'Publicada · confirmação manual',
  failed: 'Falhou',
  cancelled: 'Cancelada',
};
export const defaultTemplate =
  '🔥 OFERTA VORKA PROMO!\n\n🛍️ {{title}}\n\n{{original_price}}\n💰 Por: {{current_price}}\n{{coupon}}\n\n🛒 Aproveite:\n{{link}}\n\n{{description}}\n\n⚠️ Preços e disponibilidade podem mudar.\n\n{{signature}}';
export const defaultSettings = {
  channel_name: 'VORKA PROMO',
  signature: '💜 VORKA PROMO',
  daily_limit: 20,
  interval_minutes: 15,
  retention_days: 30,
  start_hour: 8,
  end_hour: 22,
  timezone: 'America/Sao_Paulo',
  manual_approval: true,
};
export interface Offer {
  id: string;
  title: string;
  image_url: string | null;
  original_price: number | null;
  current_price: number;
  original_url: string;
  affiliate_url: string;
  coupon: string;
  description: string;
  category: string;
  marketplace_slug: string;
  created_at: string;
  publication_queue?: Queue[];
}
export interface Queue {
  publication_history?: { delivery_mode: string } | { delivery_mode: string }[] | null;
  publication_mode?: 'manual' | 'automatic';
  id: string;
  status: string;
  scheduled_at: string | null;
  offers: Offer;
  last_error: string | null;
  attempts: number;
}
export function toSaoPauloISO(value: string) {
  return new Date(`${value}:00-03:00`).toISOString();
}
export function localDateInput(value: string) {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value));
  return parts.replace(' ', 'T');
}
