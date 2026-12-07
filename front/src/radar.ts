import type { DiscoveredOffer } from './discovery';
import { money, stores } from './lib';
export const radarStores = ['mercado-livre', 'shopee', 'amazon', 'pichau', 'kabum', 'terabyte'];
export const intervalLabels: Record<number, string> = {
  15: '15 minutos',
  30: '30 minutos',
  60: '1 hora',
  120: '2 horas',
  360: '6 horas',
  1440: '24 horas',
};
export const weightLabels: Record<string, string> = {
  history: 'Histórico',
  comparison: 'Comparação entre lojas',
  target: 'Preço-alvo',
  availability: 'Disponibilidade',
  freshness: 'Atualidade',
  compatibility: 'Compatibilidade',
  rating: 'Avaliação',
};
export const defaultMonitor = {
  name: '',
  keywords: [] as string[],
  brand: '',
  model: '',
  gtin: null as string | null,
  mpn: '',
  required_specs: [] as string[],
  negative_keywords: [] as string[],
  direct_url: '',
  category: 'Hardware',
  target_price: null as number | null,
  min_discount: 0,
  stores: [...radarStores],
  frequency_minutes: 30,
  condition: 'new',
  priority: 'normal',
  active: true,
  auto_publish_enabled: false,
};
export interface RadarMonitor extends Omit<typeof defaultMonitor, 'condition' | 'priority'> {
  id: string;
  condition: string;
  priority: string;
  last_run_at: string | null;
  next_run_at: string;
  running_until: string | null;
  version: number;
  failures: Record<string, string>;
}
export interface RadarResult {
  id: string;
  monitor_id: string;
  discovered_offer_id: string;
  monitor_name: string;
  target_price: number | null;
  min_discount: number;
  current_score: number;
  score_details: Record<string, number>;
  history_confidence: string;
  history_samples: number;
  reference_price: number | null;
  verified_discount: number | null;
  previous_comparable_price: number | null;
  identity_key: string;
  identity_method: string;
  identity_confidence: string;
  payment_key: string;
  history_key: string;
  offer: DiscoveredOffer & {
    brand?: string;
    model?: string;
    item_condition?: string;
    payment_method?: string;
    coupon_code?: string;
    coupon_required?: boolean;
    shipping_price?: number | null;
  };
  current_match: boolean;
  monitor_active: boolean;
  comparable_min_price?: number | null;
  cross_store_comparable?: boolean;
  can_download_image: boolean;
  last_checked_at: string;
}
export const defaultRadarSettings = {
  weights: {
    history: 20,
    comparison: 15,
    target: 20,
    availability: 10,
    freshness: 10,
    compatibility: 20,
    rating: 5,
  },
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
  template_body:
    '🔥 {{classification}}\n\n{{description}}\n\n{{previous_price}}\n💰 Por: {{current_price}}\n{{payment}}\n{{coupon}}\n\n🏪 Loja: {{store}}\n\n🛒 Aproveite:\n{{link}}\n\n⚠️ Preço e disponibilidade sujeitos a alterações.\n\n💜 VORKA PROMO',
};
export const alertNames: Record<string, string> = {
  target_hit: 'Preço-alvo atingido',
  historical_low: 'Novo menor preço histórico',
  significant_drop: 'Queda significativa de preço',
  back_in_stock: 'Produto novamente disponível',
  coupon_found: 'Cupom encontrado',
  expiring: 'Oferta com prazo próximo',
  collection_failure: 'Falha no monitoramento',
};
export function classification(score: number) {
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
export function paymentLabel(value: any) {
  const method = value.payment_method || value.offer?.payment_method;
  return method === 'pix'
    ? 'PIX'
    : method === 'cash'
      ? 'À vista'
      : method === 'installment'
        ? `Parcelado${value.installment_count ? ` · ${value.installment_count}x` : ''}`
        : 'Pagamento não informado';
}
export function navigateRadar(
  page: 'radar' | 'comparator' | 'history' | 'alerts',
  params: Record<string, string> = {},
) {
  location.hash = `${page}${Object.keys(params).length ? '?' + new URLSearchParams(params) : ''}`;
}
export function radarParams() {
  return new URLSearchParams(location.hash.split('?')[1] || '');
}
export function renderRadarPreview(
  offer: any,
  match: RadarResult,
  template = defaultRadarSettings.template_body,
) {
  const values: Record<string, string> = {
    classification: classification(match.current_score).toUpperCase(),
    description: offer.promotional_description || `🛍️ ${offer.title}`,
    title: offer.title,
    current_price: money(offer.current_price),
    previous_price:
      (match.verified_discount || 0) > 0 && match.reference_price
        ? `❌ Referência observada: ${money(match.reference_price)}`
        : '',
    payment:
      offer.payment_method === 'pix'
        ? 'Pagamento via PIX.'
        : offer.payment_method === 'cash' || offer.price_basis === 'cash'
          ? 'Preço à vista.'
          : offer.price_basis === 'installment'
            ? `Total parcelado${offer.installment_count ? ` em ${offer.installment_count}x` : ''}; confira juros e condições.`
            : '',
    coupon: offer.coupon_code
      ? `🏷️ Cupom: ${offer.coupon_code}${offer.coupon_required ? ' (necessário para este preço)' : ''}`
      : '',
    store: stores[offer.store_slug],
    link: offer.affiliate_url || offer.original_url,
  };
  let text = template
    .replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] || '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (
    offer.affiliate_url &&
    !text.includes('Link de afiliado: podemos receber uma comissão pela compra.')
  )
    text += '\n\nLink de afiliado: podemos receber uma comissão pela compra.';
  if (!text.includes(values.link)) text += `\n\n${values.link}`;
  return text;
}
