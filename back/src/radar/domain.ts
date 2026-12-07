import { createHash } from 'node:crypto';
import { z } from 'zod';
import { categories, safeUrl } from '../domain.js';
import { gtinKey, price, storeNames } from '../discovery/domain.js';

export const radarStores = [
  'mercado-livre',
  'shopee',
  'amazon',
  'pichau',
  'kabum',
  'terabyte',
] as const;
export const intervals = [15, 30, 60, 120, 360, 1440] as const;
export const defaultWeights = {
  history: 20,
  comparison: 15,
  target: 20,
  availability: 10,
  freshness: 10,
  compatibility: 20,
  rating: 5,
};
export const weightsSchema = z
  .object(
    Object.fromEntries(
      Object.keys(defaultWeights).map((key) => [key, z.number().int().min(0).max(100)]),
    ) as Record<keyof typeof defaultWeights, z.ZodNumber>,
  )
  .strict()
  .refine(
    (weights) => Object.values(weights).reduce((a, b) => a + b, 0) === 100,
    'Os pesos devem somar 100.',
  );
const terms = z.array(z.string().trim().min(1).max(120)).max(20);
export const monitorSchema = z
  .object({
    name: z.string().trim().min(3).max(240),
    keywords: terms,
    required_specs: terms,
    negative_keywords: terms,
    brand: z.string().trim().max(100).default(''),
    model: z.string().trim().max(120).default(''),
    gtin: z
      .string()
      .regex(/^\d{8,14}$/)
      .nullable()
      .default(null)
      .refine((v) => !v || Boolean(gtinKey(v)), 'GTIN/EAN com dígito verificador inválido.'),
    mpn: z.string().trim().max(120).default(''),
    direct_url: z.union([safeUrl, z.literal('')]).default(''),
    category: z.enum(categories),
    target_price: price.nullable(),
    min_discount: z.number().min(0).max(99),
    stores: z
      .array(z.enum(radarStores))
      .min(1)
      .max(6)
      .refine((items) => new Set(items).size === items.length),
    frequency_minutes: z
      .union(
        intervals.map((n) => z.literal(n)) as [
          z.ZodLiteral<15>,
          z.ZodLiteral<30>,
          z.ZodLiteral<60>,
          z.ZodLiteral<120>,
          z.ZodLiteral<360>,
          z.ZodLiteral<1440>,
        ],
      )
      .default(30),
    condition: z.enum(['new', 'used']),
    priority: z.enum(['low', 'normal', 'high']),
    active: z.boolean(),
    auto_publish_enabled: z.boolean().default(false),
  })
  .strict();
export type MonitorInput = z.infer<typeof monitorSchema>;
export type Monitor = MonitorInput & {
  id: string;
  user_id: string;
  version: number;
  next_run_at?: string;
  last_run_at?: string;
  running_until?: string;
};
export const radarTemplate =
  '🔥 {{classification}}\n\n{{description}}\n\n{{previous_price}}\n💰 Por: {{current_price}}\n{{payment}}\n{{coupon}}\n\n🏪 Loja: {{store}}\n\n🛒 Aproveite:\n{{link}}\n\n⚠️ Preço e disponibilidade sujeitos a alterações.\n\n💜 VORKA PROMO';
export const radarSettingsSchema = z
  .object({
    weights: weightsSchema,
    min_publication_score: z.number().int().min(0).max(100),
    publication_interval_minutes: z.number().int().min(5).max(1440),
    daily_publication_limit: z.number().int().min(1).max(100),
    auto_publication_enabled: z.boolean(),
    telegram_enabled: z.boolean(),
    raw_retention_days: z.number().int().min(7).max(30),
    daily_retention_days: z.number().int().min(30).max(90),
    alert_retention_days: z.number().int().min(7).max(180),
    log_retention_days: z.number().int().min(7).max(30),
    significant_drop_pct: z.number().min(1).max(99),
    price_change_pct: z.number().min(0.1).max(10),
    template_body: z.string().min(20).max(5000),
  })
  .strict()
  .refine(
    (v) =>
      v.template_body.includes('{{link}}') &&
      v.template_body.includes('{{current_price}}') &&
      v.template_body.includes('{{description}}'),
    'Mantenha descrição, preço atual e link no template.',
  );
export const defaultRadarSettings = {
  weights: defaultWeights,
  min_publication_score: 75,
  publication_interval_minutes: 30,
  daily_publication_limit: 10,
  auto_publication_enabled: false,
  telegram_enabled: false,
  raw_retention_days: 30,
  daily_retention_days: 90,
  alert_retention_days: 30,
  log_retention_days: 14,
  significant_drop_pct: 10,
  price_change_pct: 0.5,
  template_body: radarTemplate,
};
export function normalize(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/[^a-z0-9+]+/g, ' ')
    .replace(/(\d)\s+(gb|tb|mb|mhz|ghz|hz|bit|w)\b/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}
const phrase = (text: string, term: string) => ` ${text} `.includes(` ${normalize(term)} `);
function gpuVariant(text: string) {
  const match = normalize(text).match(
    /\b(rtx|gtx|rx)\s+(\d{3,4})(?:\s+(ti|super|xtx|xt))?(?:\s+(super))?\b/,
  );
  return match ? `${match[1]} ${match[2]} ${match[3] || ''} ${match[4] || ''}`.trim() : null;
}
export function paymentKey(offer: any) {
  const method =
    offer.payment_method && offer.payment_method !== 'unknown'
      ? offer.payment_method
      : offer.price_basis === 'cash'
        ? 'cash'
        : offer.price_basis === 'installment'
          ? 'installment'
          : 'unknown';
  return [
    method,
    method === 'installment' ? offer.installment_count || 'unknown' : '-',
    offer.coupon_required
      ? `coupon:${Buffer.from(offer.coupon_code || 'unknown', 'utf8').toString('hex')}`
      : 'no-coupon',
    offer.item_condition || 'unknown',
    'BRL',
  ].join('|');
}
export function equivalentIdentity(offer: any, monitor: MonitorInput) {
  if (offer.comparison_key?.startsWith('gtin:') && gtinKey(offer.comparison_key.slice(5)))
    return { key: offer.comparison_key, method: 'gtin', confidence: 'high' };
  if (offer.brand && offer.mpn)
    return {
      key: `mpn:${normalize(offer.brand)}:${normalize(offer.mpn)}`,
      method: 'brand_mpn',
      confidence: 'high',
    };
  if (offer.brand && offer.model && monitor.required_specs.length) {
    const specs = Object.entries(offer.specifications || {})
      .map(([k, v]) => `${normalize(k)}:${normalize(String(v))}`)
      .sort()
      .join('|');
    if (!specs || !monitor.required_specs.every((term) => phrase(normalize(specs), term)))
      return {
        key: `store:${offer.store_slug}:${offer.sku || offer.external_id || offer.canonical_url || offer.original_url}`,
        method: 'store_listing',
        confidence: 'limited',
      };
    return {
      key: `model:${normalize(offer.brand)}:${normalize(offer.model)}:${createHash('sha256').update(specs).digest('hex').slice(0, 16)}`,
      method: 'brand_model_specs',
      confidence: 'limited',
    };
  }
  return {
    key: `store:${offer.store_slug}:${offer.sku || offer.external_id || offer.canonical_url || offer.original_url}`,
    method: offer.sku ? 'store_sku' : 'store_listing',
    confidence: 'limited',
  };
}
export function matchProduct(monitor: MonitorInput, offer: any) {
  const text = normalize(
    [
      offer.title,
      offer.brand,
      offer.model,
      offer.mpn,
      ...Object.entries(offer.specifications || {}).map(([k, v]) => `${k} ${v}`),
    ]
      .filter(Boolean)
      .join(' '),
  );
  const reasons: string[] = [];
  if (offer.offer_expires_at && Date.parse(offer.offer_expires_at) <= Date.now())
    reasons.push('Prazo confirmado da oferta encerrado.');
  if (
    offer.coupon_required &&
    offer.coupon_expires_at &&
    Date.parse(offer.coupon_expires_at) <= Date.now()
  )
    reasons.push('Cupom obrigatório expirado.');
  if (offer.coupon_required && !offer.coupon_code)
    reasons.push('Cupom necessário para o preço não informado.');
  for (const word of monitor.negative_keywords)
    if (phrase(text, word)) reasons.push(`Termo negativo: ${word}`);
  for (const word of [
    ...(monitor.keywords.length
      ? monitor.keywords
      : monitor.model || monitor.gtin || monitor.mpn
        ? []
        : [monitor.name]),
    ...monitor.required_specs,
  ])
    if (!phrase(text, word)) reasons.push(`Especificação ou termo ausente: ${word}`);
  if (monitor.brand && !phrase(text, monitor.brand)) reasons.push('Marca não comprovada.');
  if (monitor.model && !phrase(text, monitor.model)) reasons.push('Modelo não comprovado.');
  if (monitor.mpn && normalize(offer.mpn || '') !== normalize(monitor.mpn))
    reasons.push('MPN diferente ou desconhecido.');
  if (monitor.gtin && offer.comparison_key !== gtinKey(monitor.gtin))
    reasons.push('GTIN/EAN diferente ou desconhecido.');
  if (offer.item_condition !== monitor.condition)
    reasons.push('Condição do produto diferente ou não informada.');
  const expectedGpu = gpuVariant([monitor.model, ...monitor.keywords, monitor.name].join(' '));
  const actualGpu = gpuVariant(offer.model || offer.title || '');
  if (expectedGpu && actualGpu && expectedGpu !== actualGpu)
    reasons.push('Variante de GPU diferente.');
  const requiredUnits = new Set(
    normalize(monitor.required_specs.join(' ')).match(/\b\d+(?:gb|tb|mb)\b/g) || [],
  );
  const foundUnits = normalize(offer.title || '').match(/\b\d+(?:gb|tb|mb)\b/g) || [];
  if (requiredUnits.size && foundUnits.some((value) => !requiredUnits.has(value)))
    reasons.push('Capacidade adicional ou conflitante; revisão necessária.');
  if (offer.price_basis === 'variant_minimum')
    reasons.push('Preço mínimo entre variantes não identifica um produto exato.');
  return {
    compatible: reasons.length === 0,
    reasons,
    identity: equivalentIdentity(offer, monitor),
    payment_key: paymentKey(offer),
  };
}
export function classify(score: number) {
  return score >= 90
    ? 'Oferta imperdível'
    : score >= 75
      ? 'Excelente oferta'
      : score >= 60
        ? 'Boa oferta'
        : score >= 40
          ? 'Oferta regular'
          : 'Pouco relevante';
}
export function scoreRadar(
  input: {
    price: number;
    reference: number | null;
    peerPrice: number | null;
    target: number | null;
    available: boolean | null;
    checkedAt: string;
    compatible: boolean;
    rating: number | null;
    historySamples: number;
    historyDays: number;
  },
  weights = defaultWeights,
  now = Date.now(),
) {
  const reliable = input.historySamples >= 2 && input.historyDays >= 1;
  const drop =
    reliable && input.reference && input.reference > input.price
      ? (1 - input.price / input.reference) * 100
      : null;
  const values = {
    history: drop === null ? 0 : Math.min(drop / 30, 1),
    comparison: input.peerPrice
      ? Math.min(Math.max(1 - input.price / input.peerPrice, 0) / 0.2, 1)
      : 0,
    target: input.target ? Math.min(input.target / input.price, 1) : 0,
    availability: input.available === true ? 1 : 0,
    freshness: Math.max(0, 1 - Math.max(now - Date.parse(input.checkedAt), 0) / 86400000),
    compatibility: input.compatible ? 1 : 0,
    rating: input.rating === null ? 0 : Math.min(Math.max(input.rating / 5, 0), 1),
  };
  const components = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      Math.round(value * weights[key as keyof typeof weights] * 100) / 100,
    ]),
  );
  const score = Math.min(
    100,
    Math.max(0, Math.round(Object.values(components).reduce((a, b) => a + b, 0))),
  );
  return {
    score,
    classification: classify(score),
    components,
    factors: values,
    verified_discount: drop === null ? null : Math.floor(drop),
    confidence: reliable ? 'observed_history' : 'limited_history',
  };
}
export function alertConditions(
  offer: any,
  monitor: MonitorInput,
  stats: any,
  drop: number | null,
  settings = defaultRadarSettings,
  now = Date.now(),
) {
  const fresh =
    Number.isFinite(Date.parse(offer.last_checked_at)) &&
    now - Date.parse(offer.last_checked_at) <=
      Math.min(86400000, monitor.frequency_minutes * 120000);
  const validDeadline =
    (!offer.offer_expires_at || Date.parse(offer.offer_expires_at) > now) &&
    (!offer.coupon_required ||
      !offer.coupon_expires_at ||
      Date.parse(offer.coupon_expires_at) > now);
  const available = fresh && validDeadline && offer.available === true;
  return {
    target_hit:
      available && monitor.target_price !== null && offer.current_price <= monitor.target_price,
    historical_low: available && stats.samples > 0 && offer.current_price < Number(stats.min_price),
    significant_drop:
      available &&
      drop !== null &&
      drop >= Math.max(monitor.min_discount, settings.significant_drop_pct),
    back_in_stock: available,
    coupon_found:
      fresh &&
      Boolean(offer.coupon_code) &&
      (!offer.coupon_expires_at || Date.parse(offer.coupon_expires_at) > now),
    expiring:
      available &&
      Boolean(offer.offer_expires_at) &&
      Date.parse(offer.offer_expires_at) > now &&
      Date.parse(offer.offer_expires_at) <= now + 3600000,
  };
}
export function renderRadarMessage(offer: any, match: any, template = radarTemplate) {
  const money = (n: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n);
  const payment =
    offer.payment_method === 'pix'
      ? 'Pagamento via PIX.'
      : offer.payment_method === 'cash' || offer.price_basis === 'cash'
        ? 'Preço à vista.'
        : offer.price_basis === 'installment'
          ? `Total parcelado${offer.installment_count ? ` em ${offer.installment_count}x` : ''}; confira juros e condições.`
          : '';
  const values: Record<string, string> = {
    classification: classify(match.score || 0).toUpperCase(),
    description: offer.promotional_description || `🛍️ ${offer.title}`,
    title: offer.title,
    current_price: money(offer.current_price),
    previous_price:
      match.verified_discount > 0 && match.reference_price
        ? `❌ Referência observada: ${money(match.reference_price)}`
        : '',
    payment,
    coupon: offer.coupon_code
      ? `🏷️ Cupom: ${offer.coupon_code}${offer.coupon_required ? ' (necessário para este preço)' : ''}`
      : '',
    store: storeNames[offer.store_slug as keyof typeof storeNames] || offer.store_slug,
    link: offer.affiliate_url || offer.original_url,
  };
  let result = template
    .replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] || '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (
    offer.affiliate_url &&
    !result.includes('Link de afiliado: podemos receber uma comissão pela compra.')
  )
    result += '\n\nLink de afiliado: podemos receber uma comissão pela compra.';
  if (!result.includes(values.link)) result += `\n\n${values.link}`;
  return result;
}
