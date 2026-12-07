import { z } from 'zod';
import { activeMarketplaces, categories, safeUrl } from '../domain.js';

export const activeStoreSlugs = activeMarketplaces;

export const storeSlugs = [
  'mercado-livre',
  'shopee',
  'amazon',
  'pichau',
  'kabum',
  'terabyte',
  'aliexpress',
  'magalu',
] as const;
export type StoreSlug = (typeof storeSlugs)[number];
export const sourceKinds = ['official_api', 'scraping', 'feed', 'manual'] as const;
export const storeHosts: Record<StoreSlug, string[]> = {
  'mercado-livre': ['www.mercadolivre.com.br', 'produto.mercadolivre.com.br'],
  shopee: ['shopee.com.br', 'www.shopee.com.br'],
  amazon: ['www.amazon.com.br'],
  pichau: ['www.pichau.com.br'],
  kabum: ['www.kabum.com.br'],
  terabyte: ['www.terabyteshop.com.br'],
  aliexpress: ['www.aliexpress.com'],
  magalu: ['www.magazineluiza.com.br'],
};
export const storeNames: Record<StoreSlug, string> = {
  'mercado-livre': 'Mercado Livre',
  shopee: 'Shopee',
  amazon: 'Amazon',
  pichau: 'Pichau',
  kabum: 'KaBuM!',
  terabyte: 'Terabyte',
  aliexpress: 'AliExpress',
  magalu: 'Magalu',
};
export const price = z
  .number()
  .positive()
  .max(10000000)
  .refine(
    (n) => Math.abs(n * 100 - Math.round(n * 100)) < 0.000001,
    'Preço deve conter no máximo duas casas decimais.',
  )
  .transform((n) => Math.round(n * 100) / 100);
export const candidateSchema = z
  .object({
    currency: z.literal('BRL').default('BRL'),
    external_id: z.string().max(200).nullable().default(null),
    title: z.string().trim().min(3).max(240),
    original_url: safeUrl,
    image_url: safeUrl.nullable().default(null),
    current_price: price,
    cash_price: price.nullable().default(null),
    installment_total: price.nullable().default(null),
    installment_count: z.number().int().min(1).max(48).nullable().default(null),
    price_basis: z.enum(['cash', 'standard', 'installment', 'variant_minimum']).default('standard'),
    store_reference_price: price.nullable().default(null),
    rating: z.number().min(0).max(5).nullable().default(null),
    available: z.boolean().nullable().default(null),
    category: z.enum(categories).default('Ofertas variadas'),
    comparison_key: z
      .string()
      .regex(/^gtin:\d{14}$/)
      .nullable()
      .default(null),
    affiliate_url: safeUrl.nullable().default(null),
    affiliate_verified: z.boolean().default(false),
    brand: z.string().trim().max(120).nullable().default(null),
    model: z.string().trim().max(120).nullable().default(null),
    mpn: z.string().trim().max(120).nullable().default(null),
    sku: z.string().trim().max(120).nullable().default(null),
    specifications: z
      .record(z.string().max(80), z.union([z.string().max(240), z.number()]))
      .default({})
      .refine((value) => Object.keys(value).length <= 30),
    item_condition: z.enum(['new', 'used', 'unknown']).default('unknown'),
    payment_method: z.enum(['cash', 'pix', 'installment', 'unknown']).default('unknown'),
    coupon_code: z.string().trim().max(80).nullable().default(null),
    coupon_required: z.boolean().default(false),
    coupon_expires_at: z.string().datetime({ offset: true }).nullable().default(null),
    offer_expires_at: z.string().datetime({ offset: true }).nullable().default(null),
    shipping_price: z.number().min(0).max(10000000).nullable().default(null),
  })
  .superRefine((value, ctx) => {
    if (
      (value.price_basis === 'installment' && ['cash', 'pix'].includes(value.payment_method)) ||
      (value.price_basis === 'cash' && value.payment_method === 'installment')
    )
      ctx.addIssue({
        code: 'custom',
        message: 'A modalidade de pagamento contradiz a condição do preço principal.',
      });
    if (
      value.price_basis === 'cash' &&
      value.cash_price !== null &&
      value.cash_price !== value.current_price
    )
      ctx.addIssue({
        code: 'custom',
        message: 'O preço à vista deve corresponder ao preço principal nesta condição.',
      });
    if (
      value.price_basis === 'installment' &&
      value.installment_total !== null &&
      value.installment_total !== value.current_price
    )
      ctx.addIssue({
        code: 'custom',
        message: 'O total parcelado deve corresponder ao preço principal nesta condição.',
      });
    if (
      value.installment_count !== null &&
      value.installment_total === null &&
      value.price_basis !== 'installment'
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Informe o total parcelado quando houver número de parcelas.',
      });
  })
  .transform((value) => ({
    ...value,
    payment_method:
      value.payment_method !== 'unknown'
        ? value.payment_method
        : value.price_basis === 'cash'
          ? 'cash'
          : value.price_basis === 'installment'
            ? 'installment'
            : 'unknown',
    cash_price: value.price_basis === 'cash' ? value.current_price : value.cash_price,
    installment_total:
      value.price_basis === 'installment' ? value.current_price : value.installment_total,
  }));
export type Candidate = z.infer<typeof candidateSchema>;
export const storeSettingsSchema = z
  .object({
    mode: z.enum(['disabled', ...sourceKinds]),
    collection_enabled: z.boolean(),
    auto_publish_enabled: z.boolean(),
    collection_authorized: z.boolean(),
    authorization_note: z.string().trim().max(1000),
    images_allowed: z.boolean(),
    image_download_allowed: z.boolean(),
    frequency_minutes: z.number().int().min(15).max(10080),
    categories: z.array(z.enum(categories)).max(9),
    keywords: z.array(z.string().trim().min(1).max(80)).max(10),
    min_price: z.number().min(0).max(10000000),
    max_price: price.nullable(),
    min_discount: z.number().min(0).max(99),
    min_rating: z.number().min(0).max(5),
    product_limit: z.number().int().min(1).max(50),
    retention_days: z.number().int().min(7).max(90),
    page_urls: z.array(safeUrl).max(5),
    feed_url: z.union([safeUrl, z.literal('')]),
    engine: z.enum(['axios', 'playwright']),
    seller_id: z.string().regex(/^\d*$/).max(30),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.max_price !== null && value.max_price < value.min_price)
      ctx.addIssue({ code: 'custom', message: 'Preço máximo menor que o mínimo.' });
    if (
      value.collection_enabled &&
      (!value.collection_authorized ||
        value.authorization_note.length < 5 ||
        value.mode === 'disabled' ||
        value.mode === 'manual')
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Autorize e documente a coleta antes de habilitá-la.',
      });
    if (value.auto_publish_enabled && (value.mode !== 'official_api' || !value.collection_enabled))
      ctx.addIssue({
        code: 'custom',
        message: 'Envio automático exige API oficial e coleta habilitada.',
      });
    if (value.image_download_allowed && !value.images_allowed)
      ctx.addIssue({ code: 'custom', message: 'Download exige autorização de uso da imagem.' });
  });
export type StoreSettings = z.infer<typeof storeSettingsSchema> & {
  user_id: string;
  store_slug: StoreSlug;
  next_run_at?: string;
  last_run_at?: string;
  last_error?: string;
  running_until?: string;
  id?: string;
  direct_product_url?: string;
};
export const defaultStoreSettings = {
  mode: 'disabled',
  collection_enabled: false,
  auto_publish_enabled: false,
  collection_authorized: false,
  authorization_note: '',
  images_allowed: false,
  image_download_allowed: false,
  frequency_minutes: 60,
  categories: [],
  keywords: [],
  min_price: 0,
  max_price: null,
  min_discount: 0,
  min_rating: 0,
  product_limit: 20,
  retention_days: 30,
  page_urls: [],
  feed_url: '',
  engine: 'axios',
  seller_id: '',
};
export function gtinKey(value: unknown): string | null {
  if (
    typeof value !== 'string' ||
    !/^\d{8,14}$/.test(value) ||
    ![8, 12, 13, 14].includes(value.length)
  )
    return null;
  let sum = 0;
  for (let index = value.length - 2, weight = 3; index >= 0; index--, weight = weight === 3 ? 1 : 3)
    sum += Number(value[index]) * weight;
  return (10 - (sum % 10)) % 10 === Number(value.at(-1)) ? `gtin:${value.padStart(14, '0')}` : null;
}
export function relevanceScore(
  input: {
    discount: number | null;
    price: number;
    comparisonPrice: number | null;
    rating: number | null;
    available: boolean | null;
    categoryRelevant: boolean;
    checkedAt: string;
  },
  now = Date.now(),
) {
  const components = {
    history: input.discount === null ? 0 : Math.min(Math.max(input.discount, 0) / 40, 1) * 35,
    comparison: input.comparisonPrice
      ? Math.min(
          Math.max((input.comparisonPrice - input.price) / input.comparisonPrice, 0) / 0.2,
          1,
        ) * 20
      : 0,
    rating: input.rating === null ? 0 : (input.rating / 5) * 10,
    availability: input.available === true ? 15 : 0,
    category: input.categoryRelevant ? 10 : 0,
    freshness:
      Math.max(0, 1 - Math.max(now - Date.parse(input.checkedAt), 0) / (48 * 3600000)) * 10,
  };
  return {
    score: Math.round(Object.values(components).reduce((sum, value) => sum + value, 0)),
    components,
  };
}
export function autoBlockReasons(
  offer: any,
  settings: any,
  now = Date.now(),
  allowStale = false,
  radarApproved = false,
): string[] {
  const reasons: string[] = [];
  if (offer.radar_managed && !radarApproved)
    reasons.push('Oferta gerenciada pelo Radar: exige compatibilidade e pontuação validadas.');
  if (
    offer.source_kind !== 'official_api' ||
    !['amazon', 'shopee', 'mercado-livre'].includes(offer.store_slug)
  )
    reasons.push('Origem restrita à divulgação manual.');
  if (
    !settings?.collection_enabled ||
    !settings?.collection_authorized ||
    !settings?.auto_publish_enabled ||
    settings?.mode !== 'official_api'
  )
    reasons.push('Permissão de coleta/publicação automática ausente.');
  if (!(offer.current_price > 0) || offer.price_basis === 'variant_minimum')
    reasons.push('Preço exato da variante não validado.');
  if (offer.available !== true) reasons.push('Disponibilidade não confirmada.');
  if (!offer.affiliate_url || !offer.affiliate_verified)
    reasons.push('Link de afiliado não validado pela API oficial.');
  if (
    offer.coupon_required &&
    (!offer.coupon_code || (offer.coupon_expires_at && Date.parse(offer.coupon_expires_at) <= now))
  )
    reasons.push('Cupom necessário ausente ou expirado.');
  if (offer.offer_expires_at && Date.parse(offer.offer_expires_at) <= now)
    reasons.push('Oferta com prazo expirado.');
  if (
    !allowStale &&
    (!offer.last_checked_at ||
      now - Date.parse(offer.last_checked_at) > 10 * 60000 ||
      Date.parse(offer.last_checked_at) > now + 60000)
  )
    reasons.push('Verificação de preço expirada.');
  if (offer.published_at || offer.discarded) reasons.push('Oferta já publicada ou descartada.');
  if (
    !safeUrl.safeParse(offer.original_url).success ||
    (offer.affiliate_url && !safeUrl.safeParse(offer.affiliate_url).success)
  )
    reasons.push('URLs da oferta não validadas.');
  if (!matchesFilters(offer, settings)) reasons.push('Fora dos filtros da loja.');
  return reasons;
}
export function matchesFilters(offer: any, settings: any) {
  if (!settings) return false;
  return (
    offer.current_price >= settings.min_price &&
    (settings.max_price === null || offer.current_price <= settings.max_price) &&
    (!settings.min_discount ||
      (offer.discount_pct !== null && offer.discount_pct >= settings.min_discount)) &&
    (!settings.min_rating || (offer.rating !== null && offer.rating >= settings.min_rating)) &&
    (!settings.categories?.length || settings.categories.includes(offer.category)) &&
    (!settings.keywords?.length ||
      settings.keywords.some((word: string) =>
        offer.title.toLocaleLowerCase('pt-BR').includes(word.toLocaleLowerCase('pt-BR')),
      ))
  );
}
export function promotionalDescription(offer: any, description?: string) {
  const brl = (value: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
  return [
    description || `🛍️ ${offer.title}`,
    offer.payment_method === 'pix' ? 'Pagamento via PIX.' : '',
    offer.coupon_code
      ? `🏷️ Cupom: ${offer.coupon_code}${offer.coupon_required ? ' (necessário para este preço)' : ''}`
      : '',
    `💰 ${brl(offer.current_price)}${offer.price_basis === 'cash' ? ' à vista' : offer.price_basis === 'variant_minimum' ? ' · a partir de (confira a variante)' : ''}`,
    offer.discount_pct > 0
      ? `📉 ${offer.discount_pct}% abaixo da referência observada no histórico.`
      : '',
    offer.installment_total && offer.installment_count
      ? `💳 ${offer.installment_count}x · total ${brl(offer.installment_total)} (confira as condições na loja).`
      : '',
    `🏬 ${storeNames[offer.store_slug as StoreSlug] || offer.store_slug}`,
    offer.available === false ? '⚠️ Indisponível na última verificação.' : '',
    `🛒 ${offer.affiliate_url || offer.original_url}`,
    '⚠️ Preços e disponibilidade podem mudar.',
    '💜 VORKA PROMO',
    offer.affiliate_url ? 'Link de afiliado: podemos receber uma comissão pela compra.' : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}
