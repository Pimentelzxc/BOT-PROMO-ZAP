import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { Config } from './config.js';
import { AppError, categories, safeUrl } from './domain.js';

const optionalUrl = safeUrl.or(z.literal(''));
const settingsSchema = z.object({
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7).transform((days) => [...new Set(days)].sort()),
  destination: z.object({
    stores: z.array(z.enum(['mercado-livre', 'shopee', 'amazon'])).max(3),
    categories: z.array(z.enum(categories)).max(categories.length),
    min_discount: z.number().min(0).max(100),
    max_price: z.number().positive().max(10000000).nullable(),
  }).strict(),
  brand: z.object({ name: z.string().trim().min(2).max(80), logo_url: optionalUrl, accent: z.string().regex(/^#[a-f\d]{6}$/i) }).strict(),
  site: z.object({
    enabled: z.boolean(), slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/),
    description: z.string().trim().max(280), cover_url: optionalUrl, show_images: z.boolean().default(false),
    channel_url: z.string().regex(/^(?:https:\/\/whatsapp\.com\/channel\/[\da-z]+)?$/i),
  }).strict(),
}).strict();
export const workspacePatch = settingsSchema.partial().refine((data) => Object.keys(data).length === 1, 'Salve uma seção por vez.');
export const saleSchema = z.object({
  store: z.enum(['mercado-livre', 'shopee', 'amazon', 'aliexpress', 'magalu']),
  reference: z.string().trim().min(1).max(100),
  date: z.string().date(),
  product: z.string().trim().min(1).max(240),
  gross: z.number().nonnegative().max(10000000),
  commission: z.number().nonnegative().max(10000000),
  source: z.enum(['csv', 'shopee_estimated']).default('csv'),
}).strict();
export type Sale = z.infer<typeof saleSchema>;
type WorkspaceSettings = z.infer<typeof settingsSchema>;
export const workspaceDefaults: WorkspaceSettings = {
  days: [0, 1, 2, 3, 4, 5, 6],
  destination: { stores: ['mercado-livre', 'shopee', 'amazon'], categories: [], min_discount: 0, max_price: null },
  brand: { name: 'Vorka Promo', logo_url: '', accent: '#822deb' },
  site: { enabled: false, slug: 'vorkapromo', description: 'Ofertas e cupons selecionados pela Vorka.', cover_url: '', channel_url: '', show_images: false },
};
const stateSchema = z.object({ owner: z.string().uuid(), settings: settingsSchema, sales: z.array(saleSchema).max(10000) });
type WorkspaceState = z.infer<typeof stateSchema>;
const locks = new Map<string, Promise<unknown>>();

function stateFile(config: Config) {
  const directory = config.operations?.stateDirectory || fileURLToPath(new URL('../../.vorka-state/', import.meta.url));
  const identity = createHash('sha256').update(config.adminEmails[0] || '').digest('hex');
  return { directory, path: join(directory, `workspace-${identity}.json`) };
}

export async function readWorkspace(config: Config): Promise<WorkspaceState | null> {
  try {
    return stateSchema.parse(JSON.parse(await readFile(stateFile(config).path, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new AppError(503, 'Não foi possível ler as preferências do Vorka.');
  }
}

export async function updateWorkspace(config: Config, owner: string, update: (state: WorkspaceState) => WorkspaceState) {
  const { directory, path } = stateFile(config);
  const operation = (locks.get(path) ?? Promise.resolve()).catch(() => {}).then(async () => {
    const current = await readWorkspace(config);
    const state = update(current?.owner === owner ? current : { owner, settings: workspaceDefaults, sales: [] });
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temp = `${path}.${randomUUID()}.tmp`;
    await writeFile(temp, JSON.stringify(state), { mode: 0o600 });
    await rename(temp, path);
    return state;
  });
  locks.set(path, operation);
  try {
    return await operation;
  } finally {
    if (locks.get(path) === operation) locks.delete(path);
  }
}

export const localDay = (date: Date) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);

export function dayOffset(day: string, offset: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function scheduleStatus(days: number[], start: number, end: number, now = new Date()) {
  const today = localDay(now);
  const first = new Date(`${today}T00:00:00-03:00`).getTime();
  const hour = 3_600_000;
  for (let offset = 0; offset < 8; offset++) {
    const date = dayOffset(today, offset);
    if (!days.includes(new Date(`${date}T12:00:00Z`).getUTCDay())) continue;
    const from = first + (offset * 24 + start) * hour;
    const to = first + (offset * 24 + end) * hour;
    if (now.getTime() < from) return { open: false, next: new Date(from).toISOString() };
    if (now.getTime() < to) return { open: true, next: null };
  }
  return { open: false, next: null };
}

export async function destinationAllows(config: Config, owner: string, offer?: {
  store_slug: string; category: string; current_price: number; discount_pct?: number | null;
}) {
  const state = await readWorkspace(config);
  if (!state || state.owner !== owner) return true;
  const day = new Date(`${localDay(new Date())}T12:00:00Z`).getUTCDay();
  if (!state.settings.days.includes(day)) return false;
  if (!offer) return true;
  const destination = state.settings.destination;
  return destination.stores.includes(offer.store_slug as WorkspaceSettings['destination']['stores'][number]) &&
    (!destination.categories.length || destination.categories.includes(offer.category as WorkspaceSettings['destination']['categories'][number])) &&
    (!destination.min_discount || Number(offer.discount_pct) >= destination.min_discount) &&
    (destination.max_price === null || Number(offer.current_price) <= destination.max_price);
}
