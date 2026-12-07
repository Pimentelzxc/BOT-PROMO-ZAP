import { activeStoreSlugs, api, apiUrl, auth, money, stores } from './lib';
export const sourceLabels: Record<string, string> = {
  official_api: 'API oficial',
  scraping: 'Scraping · manual',
  feed: 'Feed · manual',
  manual: 'Cadastro manual',
  disabled: 'Desativada',
};
export interface DiscoveredOffer {
  can_download_image?: boolean;
  id: string;
  store_slug: string;
  source_kind: string;
  title: string;
  original_url: string;
  image_url: string | null;
  current_price: number;
  previous_price: number | null;
  cash_price: number | null;
  installment_total: number | null;
  installment_count: number | null;
  price_basis: string;
  item_condition?: string;
  payment_method?: string;
  coupon_code?: string | null;
  coupon_required?: boolean;
  store_reference_price: number | null;
  reference_price: number | null;
  discount_pct: number | null;
  historical_low: number | null;
  historical_low_now: boolean;
  history_count: number;
  rating: number | null;
  available: boolean | null;
  category: string;
  comparison_key: string | null;
  comparison_price: number | null;
  relevance_score: number;
  score_details: Record<string, number>;
  affiliate_url: string | null;
  affiliate_verified: boolean;
  promotional_description: string | null;
  favorite: boolean;
  discarded: boolean;
  published_at: string | null;
  publication_method: string | null;
  discovered_at: string;
  last_checked_at: string;
}
export const defaultStoreForm = {
  mode: 'disabled',
  collection_enabled: false,
  auto_publish_enabled: false,
  collection_authorized: false,
  authorization_note: '',
  images_allowed: false,
  image_download_allowed: false,
  frequency_minutes: 60,
  categories: [] as string[],
  keywords: [] as string[],
  min_price: 0,
  max_price: null as number | null,
  min_discount: 0,
  min_rating: 0,
  product_limit: 20,
  retention_days: 30,
  page_urls: [] as string[],
  feed_url: '',
  engine: 'axios',
  seller_id: '',
};
export interface StoreConfig extends Omit<typeof defaultStoreForm, 'mode' | 'engine'> {
  mode: string;
  engine: string;
  store_slug: string;
  name: string;
  has_credentials: boolean;
  last_error?: string;
  last_run_at?: string;
  next_run_at?: string;
  running_until?: string;
  capabilities: {
    official_api: boolean;
    scraping: boolean;
    automatic_complete: boolean;
    image_download: boolean;
  };
  limitations: string;
}
export function publicStoreDefaults(): StoreConfig[] {
  return activeStoreSlugs.map((slug) => ({
    ...defaultStoreForm,
    store_slug: slug,
    name: stores[slug],
    has_credentials: false,
    capabilities: {
      official_api: ['mercado-livre', 'shopee', 'amazon'].includes(slug),
      scraping: false,
      automatic_complete: slug === 'amazon',
      image_download: slug !== 'amazon',
    },
    limitations: slug === 'magalu'
      ? 'Influenciador Magalu: use links oficiais cadastrados manualmente ou feed autorizado. Sem API de coleta integrada.'
      : 'Ative somente fontes autorizadas. As permissões de coleta e publicação são independentes.',
  }));
}
export function draftDiscovery(offer: DiscoveredOffer, introduction?: string) {
  return [
    introduction || offer.promotional_description || `🛍️ ${offer.title}`,
    offer.payment_method === 'pix' ? 'Pagamento via PIX.' : '',
    offer.coupon_code
      ? `🏷️ Cupom: ${offer.coupon_code}${offer.coupon_required ? ' (necessário para este preço)' : ''}`
      : '',
    `💰 ${money(offer.current_price)}${offer.price_basis === 'cash' ? ' à vista' : offer.price_basis === 'variant_minimum' ? ' · a partir de (confira a variante)' : ''}`,
    (offer.discount_pct || 0) > 0
      ? `📉 ${offer.discount_pct}% abaixo da referência observada no histórico.`
      : '',
    offer.installment_total && offer.installment_count
      ? `💳 ${offer.installment_count}x · total ${money(offer.installment_total)} (confira as condições na loja).`
      : '',
    `🏬 ${stores[offer.store_slug]}`,
    offer.available === false ? '⚠️ Indisponível na última verificação.' : '',
    `🛒 ${offer.affiliate_url || offer.original_url}`,
    '⚠️ Preços e disponibilidade podem mudar.',
    '💜 VORKA PROMO',
    offer.affiliate_url ? 'Link de afiliado: podemos receber uma comissão pela compra.' : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}
export async function downloadDiscoveryImage(id: string) {
  const session = await auth?.auth.getSession();
  const response = await fetch(apiUrl(`/discovery/offers/${id}/image`), {
    headers: { Authorization: `Bearer ${session?.data.session?.access_token || ''}` },
  });
  if (!response.ok) throw new Error((await response.json()).error || 'Download indisponível.');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `vorka-${id}.${blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1] || 'png'}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export async function copyText(text: string) {
  await navigator.clipboard.writeText(text);
}
