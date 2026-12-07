import { AppError, mercadoLivreId } from './domain.js';

export interface MarketplaceAdapter {
  slug: string;
  importProduct(url: string, token: string): Promise<Record<string, unknown>>;
}
export const mercadoLivre: MarketplaceAdapter = {
  slug: 'mercado-livre',
  async importProduct(url, token) {
    const id = mercadoLivreId(url);
    // Host fixo, sem redirects, sem buscar HTML ou URLs fornecidas pelo usuário.
    const response = await fetch(`https://api.mercadolibre.com/items/${id}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    }).catch(() => {
      throw new AppError(
        503,
        'Não foi possível consultar o Mercado Livre. Tente novamente ou preencha a oferta manualmente.',
      );
    });
    if (!response.ok) {
      if ([401, 403].includes(response.status))
        throw new AppError(
          422,
          'A API do Mercado Livre recusou a autorização. Confira o token e as permissões; o cadastro manual continua disponível.',
        );
      throw new AppError(
        422,
        response.status === 404
          ? 'Anúncio não encontrado.'
          : 'Mercado Livre indisponível. Tente novamente ou preencha manualmente.',
      );
    }
    const item = (await response.json()) as Record<string, any>;
    if (item.status !== 'active' || item.currency_id !== 'BRL' || !(item.price > 0))
      throw new AppError(422, 'O anúncio não está ativo ou não possui um preço válido em reais.');
    return {
      external_id: id,
      title: item.title,
      current_price: item.price,
      original_price: item.original_price > item.price ? item.original_price : null,
      image_url: item.pictures?.[0]?.secure_url || null,
      original_url:
        typeof item.permalink === 'string' ? item.permalink.replace(/^http:/, 'https:') : url,
      marketplace_slug: 'mercado-livre',
      free_shipping: item.shipping?.free_shipping ?? null,
      available_quantity: item.available_quantity ?? null,
      item_condition:
        item.condition === 'new' ? 'new' : item.condition === 'used' ? 'used' : 'unknown',
      brand:
        item.attributes?.find((attribute: any) => attribute.id === 'BRAND')?.value_name || null,
      model:
        item.attributes?.find((attribute: any) => attribute.id === 'MODEL')?.value_name || null,
      mpn: item.attributes?.find((attribute: any) => attribute.id === 'MPN')?.value_name || null,
      specifications: Object.fromEntries(
        (item.attributes || [])
          .filter(
            (attribute: any) =>
              typeof attribute.name === 'string' && typeof attribute.value_name === 'string',
          )
          .slice(0, 30)
          .map((attribute: any) => [attribute.name, attribute.value_name]),
      ),
      imported_at: new Date().toISOString(),
    };
  },
};
export const adapters = new Map<string, MarketplaceAdapter>([[mercadoLivre.slug, mercadoLivre]]);
