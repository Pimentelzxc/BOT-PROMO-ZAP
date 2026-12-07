import { z } from 'zod';

export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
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
] as const;
export const activeMarketplaces = ['mercado-livre', 'shopee', 'amazon', 'magalu', 'aliexpress'] as const;
// Manter os identificadores antigos permite consultar e editar o histórico existente.
export const marketplaces = [
  'pichau',
  'terabyte',
  'mercado-livre',
  'shopee',
  'amazon',
  'aliexpress',
  'magalu',
  'kabum',
] as const;
export const statuses = [
  'pending',
  'awaiting_approval',
  'scheduled',
  'publishing',
  'published',
  'failed',
  'cancelled',
] as const;
export const safeUrl = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password;
    } catch {
      return false;
    }
  }, 'Use uma URL HTTPS sem usuário ou senha.');
const optionalUrl = z
  .union([safeUrl, z.literal('')])
  .optional()
  .transform((v) => v || null);
const money = z
  .number()
  .positive()
  .max(10000000)
  .refine(
    (v) => Math.abs(v * 100 - Math.round(v * 100)) < 0.00001,
    'Use no máximo duas casas decimais.',
  );
export const offerSchema = z
  .object({
    title: z.string().trim().min(3).max(240),
    original_url: safeUrl,
    affiliate_url: safeUrl,
    image_url: optionalUrl,
    original_price: money
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    current_price: money,
    coupon: z.string().trim().max(80).optional().default(''),
    description: z.string().trim().max(2000).optional().default(''),
    category: z.enum(categories),
    marketplace_slug: z.enum(marketplaces),
    scheduled_at: z
      .string()
      .datetime({ offset: true })
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    price_verified: z.literal(true, {
      error: 'Confirme que verificou o preço e a disponibilidade.',
    }),
  })
  .strict()
  .refine((v) => v.original_price === null || v.original_price >= v.current_price, {
    message: 'O preço original não pode ser menor que o preço atual.',
    path: ['original_price'],
  })
  .refine((v) => !v.scheduled_at || Date.parse(v.scheduled_at) > Date.now(), {
    message: 'O horário deve estar no futuro.',
    path: ['scheduled_at'],
  });
export type OfferInput = z.infer<typeof offerSchema>;
export const settingsSchema = z
  .object({
    channel_name: z.string().trim().min(1).max(100),
    signature: z.string().trim().max(200),
    daily_limit: z.number().int().min(1).max(100),
    interval_minutes: z.number().int().min(5).max(1440),
    retention_days: z.number().int().min(7).max(365),
    start_hour: z.number().int().min(0).max(23),
    end_hour: z.number().int().min(1).max(24),
    timezone: z.literal('America/Sao_Paulo'),
    manual_approval: z.literal(true),
  })
  .strict()
  .refine((v) => v.end_hour > v.start_hour, 'O horário final deve ser posterior ao inicial.');
export const defaultTemplate =
  '🔥 OFERTA VORKA PROMO!\n\n🛍️ {{title}}\n\n{{original_price}}\n💰 Por: {{current_price}}\n{{coupon}}\n\n🛒 Aproveite:\n{{link}}\n\n{{description}}\n\n⚠️ Preços e disponibilidade podem mudar.\n\n{{signature}}';
export const disclosure = 'Link de afiliado: podemos receber uma comissão pela compra.';
const brl = (n: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n);
export function renderMessage(
  offer: Pick<
    OfferInput,
    'title' | 'original_price' | 'current_price' | 'coupon' | 'description' | 'affiliate_url'
  >,
  template = defaultTemplate,
  signature = '💜 VORKA PROMO',
  trackedLink?: string,
) {
  const values: Record<string, string> = {
    title: offer.title,
    original_price: offer.original_price ? `❌ De: ${brl(offer.original_price)}` : '',
    current_price: brl(offer.current_price),
    coupon: offer.coupon ? `🏷️ Cupom: ${offer.coupon}` : '',
    description: offer.description || '',
    link: trackedLink || offer.affiliate_url,
    signature,
  };
  let result = template
    .replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  // O aviso não pode ser removido por um template personalizado.
  if (!result.includes(disclosure)) result += `\n\n${disclosure}`;
  return result;
}
export function canonicalUrl(value: string) {
  const url = new URL(value);
  url.hash = '';
  for (const key of [...url.searchParams.keys()])
    if (/^(utm_|gclid|fbclid)/i.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  return url.toString();
}
export function mercadoLivreId(value: string) {
  const url = new URL(value);
  if (
    !['mercadolivre.com.br', 'www.mercadolivre.com.br', 'produto.mercadolivre.com.br'].includes(
      url.hostname,
    ) ||
    url.protocol !== 'https:'
  ) {
    throw new AppError(
      422,
      'Use um link completo HTTPS do Mercado Livre. Links curtos não são seguidos.',
    );
  }
  // IDs de catálogo /p/MLB... não são IDs de anúncio: não consultar o endpoint errado.
  if (/\/p\/MLB\d+/i.test(url.pathname))
    throw new AppError(
      422,
      'Link de catálogo: informe o link do anúncio específico (MLB-...) ou preencha manualmente.',
    );
  const match = url.pathname.match(/(?:^|\/)MLB-?(\d{6,})(?:\b|_)/i);
  if (!match)
    throw new AppError(
      422,
      'Não foi encontrado um ID de anúncio MLB. Preencha os dados manualmente.',
    );
  return `MLB${match[1]}`;
}
