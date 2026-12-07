import { load } from 'cheerio';
import { chromium } from 'playwright';
import { AppError } from '../domain.js';
import {
  allowedPublicUrl,
  assertRobots,
  authorizedHtml,
  isChallenge,
  publicRequest,
} from './network.js';
import {
  candidateSchema,
  gtinKey,
  storeHosts,
  type Candidate,
  type StoreSettings,
} from './domain.js';

const array = (value: any): any[] => (value == null ? [] : Array.isArray(value) ? value : [value]);
export function decimalPrice(value: unknown) {
  if (typeof value === 'number')
    return Number.isFinite(value) &&
      value > 0 &&
      Math.abs(value * 100 - Math.round(value * 100)) < 0.000001
      ? value
      : null;
  if (typeof value !== 'string' || !/^[\d.,\sR$]+$/.test(value)) return null;
  let text = value.replace(/[^\d.,]/g, '');
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
  const n = Number(text);
  return Number.isFinite(n) && n > 0 && Math.abs(n * 100 - Math.round(n * 100)) < 0.000001
    ? n
    : null;
}
export function extractProducts(html: string, pageUrl: string): Candidate[] {
  const $ = load(html);
  const found: Candidate[] = [];
  function visit(node: any) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (array(node['@type']).includes('Product')) {
      // AggregateOffer/lowPrice representa o mínimo entre variantes, não um preço exato.
      const offer = array(node.offers).find(
        (o) => o && (o.price !== undefined || o.lowPrice !== undefined),
      );
      const amount = decimalPrice(offer?.price ?? offer?.lowPrice);
      if (amount && (!offer.priceCurrency || offer.priceCurrency === 'BRL')) {
        const rawUrl = offer.url || node.url || pageUrl;
        let url: string;
        try {
          url = new URL(rawUrl, pageUrl).toString();
        } catch {
          return;
        }
        const availability = String(offer.availability || '')
          .split('/')
          .at(-1);
        const image =
          typeof node.image === 'string'
            ? node.image
            : array(node.image)[0]?.url || array(node.image)[0];
        const ratingScale = Number(node.aggregateRating?.bestRating || 5);
        const ratingValue = Number(node.aggregateRating?.ratingValue);
        const record = candidateSchema.safeParse({
          brand: typeof node.brand === 'string' ? node.brand : node.brand?.name || null,
          model: typeof node.model === 'string' ? node.model : null,
          mpn: typeof node.mpn === 'string' ? node.mpn : null,
          sku: node.sku != null ? String(node.sku) : null,
          specifications: Object.fromEntries(
            array(node.additionalProperty)
              .filter(
                (p) =>
                  typeof p?.name === 'string' && ['string', 'number'].includes(typeof p?.value),
              )
              .slice(0, 30)
              .map((p) => [p.name, p.value]),
          ),
          item_condition: /(?:\/|^)(NewCondition)$/i.test(
            String(node.itemCondition || offer.itemCondition || ''),
          )
            ? 'new'
            : /(?:\/|^)(UsedCondition)$/i.test(
                  String(node.itemCondition || offer.itemCondition || ''),
                )
              ? 'used'
              : 'unknown',
          offer_expires_at:
            typeof offer.validThrough === 'string' &&
            /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(offer.validThrough)
              ? offer.validThrough
              : null,
          title: node.name,
          original_url: url,
          image_url: typeof image === 'string' ? new URL(image, pageUrl).toString() : null,
          current_price: amount,
          price_basis: offer.price === undefined ? 'variant_minimum' : 'standard',
          available:
            availability === 'InStock'
              ? true
              : ['OutOfStock', 'SoldOut', 'Discontinued'].includes(availability || '')
                ? false
                : null,
          external_id: node.sku != null ? String(node.sku) : null,
          rating: Number.isFinite(ratingValue) && ratingScale === 5 ? ratingValue : null,
          comparison_key: gtinKey(
            node.gtin13 || node.gtin14 || node.gtin12 || node.gtin8 || node.gtin,
          ),
        });
        if (record.success) found.push(record.data);
      }
    }
    for (const [key, value] of Object.entries(node)) if (key !== 'offers') visit(value);
  }
  $('script[type="application/ld+json"]').each((_index, element) => {
    try {
      visit(JSON.parse($(element).text()));
    } catch {
      /* Dados inválidos são ignorados, nunca adivinhados. */
    }
  });
  return [...new Map(found.map((item) => [item.original_url, item])).values()];
}
export function extractProductLinks(html: string, pageUrl: string, hosts: string[]) {
  const $ = load(html);
  const links = new Set<string>();
  $('a[href]').each((_index, element) => {
    try {
      const url = allowedPublicUrl(new URL($(element).attr('href')!, pageUrl).toString(), hosts);
      if (/\/produto\/|\/produtos\/|\/product\/|\/p\//.test(url.pathname))
        links.add(url.toString());
    } catch {
      /* Fora do domínio não é coletado. */
    }
  });
  return [...links].slice(0, 10);
}
async function renderedHtml(url: string, hosts: string[]) {
  // Primeiro verificar HTTP/robots. O navegador nunca tenta resolver um bloqueio.
  const first = await authorizedHtml(url, hosts, false);
  if (extractProducts(first, url).length) return first;
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const context = await browser.newContext({
      userAgent: 'VorkaPromoBot/2.0',
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    await context.routeWebSocket('**/*', (socket) => socket.close());
    let blocked = false;
    let requests = 0;
    await context.route('**/*', async (route) => {
      try {
        if (
          ++requests > 25 ||
          route.request().method() !== 'GET' ||
          ['image', 'media', 'font', 'websocket'].includes(route.request().resourceType())
        )
          return await route.abort();
        const target = route.request().url();
        allowedPublicUrl(target, hosts);
        const delay = await assertRobots(target, hosts);
        const response = await publicRequest(target, hosts, false, delay);
        if (isChallenge(String(response.body))) {
          blocked = true;
          return await route.abort();
        }
        await route.fulfill({
          status: 200,
          contentType: response.contentType,
          body: String(response.body),
        });
      } catch {
        await route.abort();
      }
    });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page
      .waitForFunction(
        () => Boolean(document.querySelector('script[type="application/ld+json"]')),
        { timeout: 5000 },
      )
      .catch(() => {});
    const html = await page.content();
    if (blocked || isChallenge(html))
      throw new AppError(422, 'Proteção de acesso detectada. O navegador não tentará contorná-la.');
    return html;
  } finally {
    await browser.close();
  }
}
export async function collectScraping(settings: StoreSettings): Promise<Candidate[]> {
  const hosts = storeHosts[settings.store_slug];
  if (
    !['pichau', 'kabum', 'terabyte'].includes(settings.store_slug) ||
    !settings.collection_authorized ||
    !settings.collection_enabled
  )
    throw new AppError(422, 'Scraping não autorizado.');
  if (!settings.page_urls.length)
    throw new AppError(422, 'Cadastre páginas públicas autorizadas para monitorar.');
  const result: Candidate[] = [];
  const visited = new Set<string>();
  for (const url of settings.page_urls) {
    const html =
      settings.engine === 'playwright'
        ? await renderedHtml(url, hosts)
        : await authorizedHtml(url, hosts, false);
    result.push(...extractProducts(html, url));
    if (!extractProducts(html, url).length) {
      for (const productUrl of extractProductLinks(html, url, hosts)) {
        if (visited.size >= 10 || result.length >= settings.product_limit) break;
        if (visited.has(productUrl)) continue;
        visited.add(productUrl);
        const productHtml =
          settings.engine === 'playwright'
            ? await renderedHtml(productUrl, hosts)
            : await authorizedHtml(productUrl, hosts, false);
        result.push(...extractProducts(productHtml, productUrl));
      }
    }
    if (result.length >= settings.product_limit) break;
  }
  const candidates = result.filter((item) => {
    try {
      allowedPublicUrl(item.original_url, hosts);
      return true;
    } catch {
      return false;
    }
  });
  if (!candidates.length)
    throw new AppError(
      422,
      'A página não expôs produtos em dados estruturados compatíveis. Importe manualmente; não foram inventados preços ou seletores.',
    );
  return [...new Map(candidates.map((item) => [item.original_url, item])).values()].slice(
    0,
    settings.product_limit,
  );
}
