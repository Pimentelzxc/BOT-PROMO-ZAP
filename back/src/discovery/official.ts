import { createHash } from 'node:crypto';
import { AppError } from '../domain.js';
import { mercadoLivre } from '../marketplaces.js';
import { BoundedCache, networkBudget } from './network.js';
import { candidateSchema, gtinKey, type Candidate, type StoreSettings } from './domain.js';

export type Credentials = {
  access_token?: string;
  app_id?: string;
  app_secret?: string;
  client_id?: string;
  client_secret?: string;
  partner_tag?: string;
};
const tokens = new BoundedCache<string>(50);
async function officialJson(url: string, init: RequestInit = {}) {
  return networkBudget.run(new URL(url).hostname, 1000, async () => {
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    }).catch(() => {
      throw new AppError(503, 'API oficial indisponível. A integração não foi simulada.');
    });
    if (!response.ok)
      throw new AppError(
        response.status === 429 ? 429 : 422,
        `API oficial recusou a solicitação (HTTP ${response.status}). Confira autorização, credenciais e limites.`,
      );
    const body = (await response.json()) as any;
    if (body.errors?.length)
      throw new AppError(
        422,
        'A API retornou erros de autorização, esquema ou produto. Confira a documentação da conta.',
      );
    return body;
  });
}
async function amazonRequest(
  operation: 'searchItems' | 'getItems',
  credentials: Credentials,
  payload: object,
) {
  if (!credentials.client_id || !credentials.client_secret || !credentials.partner_tag)
    throw new AppError(
      422,
      'Configure client_id, client_secret e partner_tag da Creators API (credenciais NA versão 3.1).',
    );
  const cacheKey = createHash('sha256')
    .update(`${credentials.client_id}:${credentials.client_secret}`)
    .digest('hex');
  let token = tokens.get(cacheKey);
  if (!token) {
    const result = await officialJson('https://api.amazon.com/auth/o2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: credentials.client_id,
        client_secret: credentials.client_secret,
        scope: 'creatorsapi::default',
      }),
    });
    if (typeof result.access_token !== 'string' || !(result.expires_in > 60))
      throw new AppError(422, 'A Amazon não retornou um token válido.');
    token = result.access_token;
    tokens.set(cacheKey, token!, Math.min(result.expires_in - 60, 3500) * 1000);
  }
  return officialJson(`https://creatorsapi.amazon/catalog/v1/${operation}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-marketplace': 'www.amazon.com.br',
    },
    body: JSON.stringify({
      marketplace: 'www.amazon.com.br',
      partnerTag: credentials.partner_tag,
      resources: [
        'itemInfo.title',
        'itemInfo.externalIds',
        'itemInfo.byLineInfo',
        'itemInfo.manufactureInfo',
        'images.primary.large',
        'offersV2.listings.price',
        'offersV2.listings.availability',
        'offersV2.listings.isBuyBoxWinner',
        'offersV2.listings.condition',
      ],
      ...payload,
    }),
  });
}
export function normalizeAmazon(item: any, partnerTag: string): Candidate | null {
  if (!/^[A-Z0-9]{10}$/.test(item.asin || '')) return null;
  const listing =
    item.offersV2?.listings?.find((entry: any) => entry.isBuyBoxWinner) ||
    item.offersV2?.listings?.[0];
  if (!listing || listing.price?.money?.currency !== 'BRL') return null;
  let affiliate: string | null = null;
  try {
    const url = new URL(item.detailPageURL);
    if (
      url.protocol === 'https:' &&
      url.hostname === 'www.amazon.com.br' &&
      url.searchParams.get('tag') === partnerTag &&
      (url.pathname.includes(`/dp/${item.asin}`) ||
        url.pathname.includes(`/gp/product/${item.asin}`))
    )
      affiliate = url.toString();
  } catch {
    /* Não criar uma URL de afiliado por conta própria. */
  }
  const availability = String(listing.availability?.type || '')
    .toUpperCase()
    .replaceAll('_', '');
  const parsed = candidateSchema.safeParse({
    external_id: item.asin,
    brand: item.itemInfo?.byLineInfo?.brand?.displayValue || null,
    model: item.itemInfo?.manufactureInfo?.model?.displayValue || null,
    mpn: item.itemInfo?.manufactureInfo?.itemPartNumber?.displayValue || null,
    item_condition:
      String(listing.condition?.value || '').toLowerCase() === 'new'
        ? 'new'
        : String(listing.condition?.value || '').toLowerCase() === 'used'
          ? 'used'
          : 'unknown',
    title: item.itemInfo?.title?.displayValue,
    original_url: `https://www.amazon.com.br/dp/${item.asin}`,
    affiliate_url: affiliate,
    affiliate_verified: Boolean(affiliate),
    image_url: item.images?.primary?.large?.url || null,
    current_price: listing.price.money.amount,
    store_reference_price: listing.price.savingBasis?.money?.amount || null,
    available: ['INSTOCK', 'INSTOCKSCARCE'].includes(availability)
      ? true
      : ['OUTOFSTOCK', 'UNAVAILABLE'].includes(availability)
        ? false
        : null,
    comparison_key: gtinKey(
      item.itemInfo?.externalIds?.eans?.displayValues?.[0] ||
        item.itemInfo?.externalIds?.upcs?.displayValues?.[0],
    ),
  });
  return parsed.success ? parsed.data : null;
}
export async function shopeeRequest(credentials: Credentials, query: string) {
  if (!/^\d+$/.test(credentials.app_id || '') || !credentials.app_secret)
    throw new AppError(422, 'Configure app_id e app_secret da Open API de afiliados Shopee.');
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const payload = JSON.stringify({ query });
  const signature = createHash('sha256')
    .update(`${credentials.app_id}${timestamp}${payload}${credentials.app_secret}`)
    .digest('hex');
  return officialJson('https://open-api.affiliate.shopee.com.br/graphql', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `SHA256 Credential=${credentials.app_id},Timestamp=${timestamp},Signature=${signature}`,
    },
    body: payload,
  });
}
const shopeeFields =
  'itemId shopId productName productLink offerLink imageUrl priceMin priceMax ratingStar';
export function normalizeShopee(item: any): Candidate | null {
  const minimum = Number(item.priceMin);
  const maximum = Number(item.priceMax);
  let affiliate: string | null = null;
  try {
    const url = new URL(item.offerLink);
    if (
      url.protocol === 'https:' &&
      ['s.shopee.com.br', 'shope.ee', 'shopee.com.br', 'www.shopee.com.br'].includes(url.hostname)
    )
      affiliate = url.toString();
  } catch {
    /* Sem link válido. */
  }
  const parsed = candidateSchema.safeParse({
    external_id: `${item.shopId}:${item.itemId}`,
    title: item.productName,
    original_url: item.productLink,
    image_url: item.imageUrl || null,
    current_price: minimum,
    price_basis: minimum === maximum ? 'standard' : 'variant_minimum',
    affiliate_url: affiliate,
    affiliate_verified: Boolean(affiliate),
    rating: item.ratingStar ? Number(item.ratingStar) : null,
    available: null,
  });
  return parsed.success ? parsed.data : null;
}
export async function collectOfficial(
  settings: StoreSettings,
  credentials: Credentials,
): Promise<Candidate[]> {
  if (settings.direct_product_url)
    return [await lookupOfficialProduct(settings, credentials, settings.direct_product_url)];
  const results: Candidate[] = [];
  if (settings.store_slug === 'amazon') {
    if (!settings.keywords.length)
      throw new AppError(422, 'Cadastre ao menos uma palavra-chave para buscar na Amazon.');
    for (const keyword of settings.keywords.slice(0, 5)) {
      const body = await amazonRequest('searchItems', credentials, {
        keywords: keyword,
        itemCount: Math.min(10, settings.product_limit),
        availability: 'Available',
        currencyOfPreference: 'BRL',
      });
      results.push(
        ...(body.searchResult?.items || [])
          .map((item: any) => normalizeAmazon(item, credentials.partner_tag!))
          .filter(Boolean),
      );
      if (results.length >= settings.product_limit) break;
    }
  } else if (settings.store_slug === 'shopee') {
    if (!settings.keywords.length)
      throw new AppError(422, 'Cadastre palavras-chave para buscar na Shopee.');
    for (const keyword of settings.keywords.slice(0, 5)) {
      const body = await shopeeRequest(
        credentials,
        `{productOfferV2(keyword:${JSON.stringify(keyword)},page:1,limit:${Math.min(50, settings.product_limit)}){nodes{${shopeeFields}}}}`,
      );
      results.push(
        ...(body.data?.productOfferV2?.nodes || []).map(normalizeShopee).filter(Boolean),
      );
      if (results.length >= settings.product_limit) break;
    }
  } else if (settings.store_slug === 'mercado-livre') {
    if (!credentials.access_token || !/^\d+$/.test(settings.seller_id))
      throw new AppError(
        422,
        'Configure o token e o ID de um vendedor cuja consulta foi autorizada. Busca irrestrita e geração de links de afiliado não são presumidas.',
      );
    const body = await officialJson(
      `https://api.mercadolibre.com/users/${settings.seller_id}/items/search?limit=${settings.product_limit}`,
      { headers: { Authorization: `Bearer ${credentials.access_token}` } },
    );
    for (const id of (body.results || []).slice(0, settings.product_limit)) {
      if (!/^MLB\d+$/.test(id)) continue;
      const raw = await networkBudget.run('api.mercadolibre.com', 1000, () =>
        mercadoLivre.importProduct(
          `https://produto.mercadolivre.com.br/MLB-${id.slice(3)}`,
          credentials.access_token!,
        ),
      );
      results.push(
        candidateSchema.parse({
          ...raw,
          available: typeof raw.available_quantity === 'number' ? raw.available_quantity > 0 : null,
          affiliate_verified: false,
        }),
      );
    }
  } else
    throw new AppError(
      422,
      'API oficial não implementada para esta loja. Use feed ou cadastro manual.',
    );
  return [...new Map(results.map((item) => [item.original_url, item])).values()].slice(
    0,
    settings.product_limit,
  );
}
export async function lookupOfficialProduct(
  settings: StoreSettings,
  credentials: Credentials,
  url: string,
): Promise<Candidate> {
  const parsed = new URL(url);
  if (settings.store_slug === 'amazon') {
    const asin = parsed.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/)?.[1];
    if (parsed.hostname !== 'www.amazon.com.br' || !asin)
      throw new AppError(422, 'Use um link Amazon com ASIN específico.');
    return revalidateOfficial(
      { source_kind: 'official_api', store_slug: 'amazon', external_id: asin },
      settings,
      credentials,
    );
  }
  if (settings.store_slug === 'mercado-livre') {
    if (!credentials.access_token)
      throw new AppError(422, 'Cadastre o token autorizado do Mercado Livre.');
    const raw = await networkBudget.run('api.mercadolibre.com', 1000, () =>
      mercadoLivre.importProduct(url, credentials.access_token!),
    );
    return candidateSchema.parse({
      ...raw,
      available: typeof raw.available_quantity === 'number' ? raw.available_quantity > 0 : null,
    });
  }
  if (settings.store_slug === 'shopee') {
    const ids =
      parsed.pathname.match(/\/product\/(\d+)\/(\d+)/) || parsed.pathname.match(/-i\.(\d+)\.(\d+)/);
    if (!['shopee.com.br', 'www.shopee.com.br'].includes(parsed.hostname) || !ids)
      throw new AppError(422, 'Use um link Shopee com IDs de loja e produto.');
    const body = await shopeeRequest(
      credentials,
      `{productOfferV2(shopId:${ids[1]},itemId:${ids[2]},page:1,limit:1){nodes{${shopeeFields}}}}`,
    );
    const candidate = normalizeShopee(body.data?.productOfferV2?.nodes?.[0] || {});
    if (candidate) return candidate;
  }
  throw new AppError(422, 'Produto não disponível por uma consulta oficial compatível.');
}
export async function revalidateOfficial(
  offer: any,
  settings: StoreSettings,
  credentials: Credentials,
): Promise<Candidate> {
  if (offer.source_kind !== 'official_api' || offer.store_slug !== settings.store_slug)
    throw new AppError(422, 'Origem inválida para revalidação automática.');
  if (settings.store_slug === 'amazon') {
    if (!/^[A-Z0-9]{10}$/.test(offer.external_id || '')) throw new AppError(422, 'ASIN inválido.');
    const body = await amazonRequest('getItems', credentials, {
      itemIds: [offer.external_id],
      itemIdType: 'ASIN',
      currencyOfPreference: 'BRL',
    });
    const raw = (body.itemsResult?.items || body.itemResults?.items || []).find(
      (item: any) => item.asin === offer.external_id,
    );
    const candidate = raw && normalizeAmazon(raw, credentials.partner_tag!);
    if (candidate) return candidate;
  }
  // A consulta Shopee utilizada não comprova estoque. ML não gera o link de afiliado.
  throw new AppError(
    422,
    'Esta integração não fornece todos os dados necessários para envio automático. Revise manualmente.',
  );
}
