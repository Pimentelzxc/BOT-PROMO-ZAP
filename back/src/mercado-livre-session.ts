import axios from 'axios';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'cheerio';
import { z } from 'zod';
import type { Config } from './config.js';
import { AppError } from './domain.js';
import { seal, unseal } from './crypto.js';
import {
  assertRobots, authorizedHtml, BoundedCache, isChallenge, networkBudget, pinnedAgent, userAgent,
} from './discovery/network.js';
import { extractProducts } from './discovery/scraping.js';
import { mlSessionEndpoints, parseMercadoLivreCapture, type MlEndpoint } from './mercado-livre-capture.js';

const origin = 'https://www.mercadolivre.com.br';
const builder = `${origin}/afiliados/linkbuilder`;
const hosts = ['www.mercadolivre.com.br'];
const maxAge = 30 * 24 * 60 * 60 * 1000;
const cookieSchema = z.object({
  name: z.string().regex(/^[!#$%&'*+\-.^_`|~\da-zA-Z]+$/).max(160),
  value: z.string().max(12000).regex(/^[\x21-\x3A\x3C-\x7E]*$/),
  domain: z.string().optional(),
  expirationDate: z.number().optional(),
});
export const sessionInputSchema = z.object({
  cookies: z.string().trim().min(3).max(48000),
  tag: z.string().trim().max(100).default(''),
  authorized: z.literal(true),
}).strict();
type Cookie = z.infer<typeof cookieSchema>;
type Session = {
  version: 1; revision: string; cookies: Cookie[]; tag: string; saved_at: string; expires_at: string;
  endpoint: MlEndpoint; csrf_token?: string; test_url?: string;
  status: 'not_checked' | 'ready' | 'expired' | 'blocked';
  checked_at: string | null; detail: string;
};
export class MercadoLivreSessionError extends AppError {
  constructor(message: string, public state: Session['status'] = 'blocked', status = 422) {
    super(status, message);
  }
}
export function parseSessionCookies(input: string): Cookie[] {
  let raw: unknown;
  try {
    if (input.trim().startsWith('[') || input.trim().startsWith('{')) {
      const json = JSON.parse(input);
      raw = Array.isArray(json) ? json : json.cookies;
    } else {
      const header = input.trim().replace(/^Cookie:\s*/i, '');
      if (/[\r\n]/.test(header)) throw new Error();
      raw = header.split(';').map((part) => {
        const index = part.indexOf('=');
        if (index < 1) throw new Error();
        return { name: part.slice(0, index).trim(), value: part.slice(index + 1).trim() };
      });
    }
    const cookies = z.array(cookieSchema).min(1).max(120).parse(raw);
    if (cookies.some((cookie) => cookie.domain &&
      !['mercadolivre.com.br', '.mercadolivre.com.br', 'www.mercadolivre.com.br'].includes(cookie.domain)))
      throw new Error();
    if (new Set(cookies.map((cookie) => cookie.name)).size !== cookies.length) throw new Error();
    if (cookies.reduce((total, cookie) => total + cookie.name.length + cookie.value.length + 3, 0) > 24000)
      throw new Error();
    if (cookies.some((cookie) => cookie.name === 'ssid' && cookie.expirationDate &&
      cookie.expirationDate > 0 && cookie.expirationDate * 1000 <= Date.now()))
      throw new MercadoLivreSessionError('A sessão exportada já venceu. Entre no Mercado Livre e copie uma nova sessão.', 'expired');
    const valid = cookies.filter((cookie) => !cookie.expirationDate || cookie.expirationDate <= 0 ||
      cookie.expirationDate * 1000 > Date.now());
    if (!valid.length) throw new Error();
    return valid;
  } catch (error) {
    if (error instanceof MercadoLivreSessionError) throw error;
    throw new AppError(422, 'Sessão inválida. Cole somente o JSON da extensão Vorka ou o cabeçalho Cookie da sua conta do Mercado Livre.');
  }
}
export function mercadoLivreProductUrl(value: string) {
  let url: URL;
  try { url = new URL(value); } catch { throw new AppError(422, 'Informe o link completo do produto no Mercado Livre.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !['www.mercadolivre.com.br', 'produto.mercadolivre.com.br'].includes(url.hostname) ||
      !/\/MLB-?\d{6,}(?:\D|$)|\/p\/MLB\d{6,}(?:\/|$)/i.test(url.pathname))
    throw new AppError(422, 'Use uma página de produto em www.mercadolivre.com.br ou produto.mercadolivre.com.br, sem link encurtado.');
  url.search = ''; url.hash = '';
  return url.toString();
}
function productId(value: string) {
  return new URL(mercadoLivreProductUrl(value)).pathname.match(/MLB-?(\d{6,})/i)![1];
}
export function validateSessionLink(data: any, url: string, tag: string) {
  try {
    const row = Array.isArray(data?.urls) && data.urls.length === 1 ? data.urls[0] : data;
    const confirmedTag = row?.tag || data?.tag || (row?.long_url ? new URL(row.long_url).searchParams.get('matt_word') : null);
    if (!row || confirmedTag !== tag) throw new Error();
    const source = row.origin_url || row.long_url || row.url;
    if (typeof source !== 'string' || productId(source) !== productId(url)) throw new Error();
    const result = new URL(row.short_url);
    if (result.protocol !== 'https:' || result.username || result.password || result.port || result.hash ||
      !(result.hostname === 'meli.la' && /^\/[a-z\d_-]+$/i.test(result.pathname) ||
        result.hostname === 'www.mercadolivre.com.br' && /^\/sec\/[a-z\d_-]+$/i.test(result.pathname)))
      throw new Error();
    return result.toString();
  } catch {
    throw new MercadoLivreSessionError('O Mercado Livre não confirmou um link válido para este produto com a sua etiqueta. Nada foi publicado.');
  }
}
type Reply = { status: number; body: string; location?: string };
type SessionDependencies = {
  robots: (url: string) => Promise<number>;
  request: (url: string, session: Session, method: 'GET' | 'POST', csrf?: string, product?: string) => Promise<Reply>;
  html: (url: string) => Promise<string>;
};
async function sessionRequest(url: string, session: Session, method: 'GET' | 'POST', csrf?: string, product?: string): Promise<Reply> {
  // A sessão só sai para estes dois caminhos fixos. Nunca segue redirects.
  if (url !== builder && !Object.values(mlSessionEndpoints).includes(url as any)) throw new AppError(422, 'Destino de sessão não permitido.');
  const agent = await pinnedAgent('www.mercadolivre.com.br');
  try {
    const response = await axios.request({
      url, method, httpsAgent: agent, proxy: false, timeout: 15000, maxRedirects: 0,
      maxContentLength: 2 * 1024 * 1024, responseType: 'text', transformResponse: [(body) => body],
      validateStatus: () => true,
      headers: {
        'User-Agent': userAgent, Accept: method === 'POST' ? 'application/json' : 'text/html',
        Cookie: session.cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; '),
        ...(method === 'POST' ? { 'Content-Type': 'application/json', 'x-csrf-token': csrf!,
          Origin: origin, Referer: builder } : {}),
      },
      ...(method === 'POST' ? { data: JSON.stringify(session.endpoint === 'create_link'
        ? { urls: [product], tag: session.tag } : { url: product, tag: session.tag }) } : {}),
    });
    return { status: response.status, body: String(response.data), location: response.headers.location };
  } catch {
    throw new MercadoLivreSessionError('Não foi possível consultar o Mercado Livre. Não houve repetição automática nem publicação.', 'blocked', 503);
  } finally { agent.destroy(); }
}
function checkReply(reply: Reply) {
  if (reply.status === 401 || ([301, 302, 303, 307, 308].includes(reply.status) && /login|auth/i.test(reply.location || '')))
    throw new MercadoLivreSessionError('O Mercado Livre pediu novo login. Entre na sua conta e substitua a sessão no Vorka.', 'expired');
  if (reply.status === 403 || isChallenge(reply.body))
    throw new MercadoLivreSessionError('O Mercado Livre recusou a sessão ou apresentou proteção de acesso. A operação foi interrompida; gere o link manualmente no portal.');
  if (reply.status === 429)
    throw new MercadoLivreSessionError('O Mercado Livre limitou as consultas. Aguarde antes de tentar novamente.', 'blocked', 429);
  if (![200, 201].includes(reply.status))
    throw new MercadoLivreSessionError(`O Mercado Livre retornou HTTP ${reply.status}. Nenhum link foi presumido ou publicado.`);
}
export function mercadoLivreSession(config: Config, overrides: Partial<SessionDependencies> = {}) {
  const directory = config.operations?.stateDirectory || fileURLToPath(new URL('../../.vorka-state/', import.meta.url));
  const dependencies: SessionDependencies = {
    robots: (url) => assertRobots(url, hosts), request: sessionRequest,
    html: (url) => authorizedHtml(url, [new URL(url).hostname]), ...overrides,
  };
  const cache = new BoundedCache<{ affiliate_url: string; original_url: string; tag: string; verified: true; source: string }>(30);
  const locks = new Map<string, Promise<void>>();
  async function serial<T>(owner: string, action: () => Promise<T>) {
    const previous = locks.get(owner) || Promise.resolve();
    let release!: () => void;
    const done = new Promise<void>((resolve) => { release = resolve; });
    const tail = previous.then(() => done);
    locks.set(owner, tail);
    await previous;
    try { return await action(); }
    finally { release(); if (locks.get(owner) === tail) locks.delete(owner); }
  }
  const path = (owner: string) => join(directory, `mercado-livre-session-${z.string().uuid().parse(owner)}.enc`);
  async function read(owner: string): Promise<Session | null> {
    let encrypted: string;
    try { encrypted = await readFile(path(owner), 'utf8'); }
    catch (error: any) { if (error.code === 'ENOENT') return null; throw new AppError(503, 'Não foi possível ler a sessão local. Confira o volume do Docker.'); }
    try {
      const result = JSON.parse(unseal(encrypted, config.encryptionKey, `${owner}:mercado-livre:session:v1`));
      if (result.version !== 1 || !Array.isArray(result.cookies) || !result.tag) throw new Error();
      return result;
    } catch { throw new AppError(503, 'Não foi possível abrir a sessão. Reconecte a conta; a chave de criptografia pode ter mudado.'); }
  }
  async function write(owner: string, session: Session) {
    const encrypted = seal(JSON.stringify(session), config.encryptionKey, `${owner}:mercado-livre:session:v1`);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = `${path(owner)}.${randomUUID()}.tmp`;
    try { await writeFile(temporary, encrypted, { mode: 0o600 }); await rename(temporary, path(owner)); }
    finally { await unlink(temporary).catch(() => {}); }
  }
  function state(session: Session | null) {
    return session ? {
      configured: true, tag: session.tag, saved_at: session.saved_at, expires_at: session.expires_at,
      test_url: session.test_url || '',
      checked_at: session.checked_at,
      status: Date.parse(session.expires_at) <= Date.now() ? 'expired' : session.status,
      detail: Date.parse(session.expires_at) <= Date.now() ? 'Reconecte a sessão do Mercado Livre.' : session.detail,
    } : { configured: false, status: 'not_configured', tag: '', checked_at: null, detail: 'Sessão não configurada.' };
  }
  async function current(owner: string) {
    const session = await read(owner);
    if (!session) throw new AppError(422, 'Conecte sua sessão em Afiliados → Mercado Livre. Não é necessário criar uma aplicação.');
    if (Date.parse(session.expires_at) <= Date.now())
      throw new MercadoLivreSessionError('A sessão venceu. Entre no Mercado Livre e conecte novamente.', 'expired');
    return session;
  }
  async function generate(owner: string, value: string) {
    const url = mercadoLivreProductUrl(value);
    const session = await current(owner);
    const fingerprint = createHash('sha256').update(JSON.stringify(session.cookies)).update(session.tag).digest('hex');
    const key = `${owner}:${session.revision}:${fingerprint}:${url}`;
    const cached = cache.get(key);
    if (cached) return { ...cached, cached: true };
    try {
      const endpoint = mlSessionEndpoints[session.endpoint || 'stripe'];
      const delay = Math.max(await dependencies.robots(builder), await dependencies.robots(endpoint));
      let csrf = session.csrf_token;
      if (!csrf) {
        const page = await networkBudget.run('www.mercadolivre.com.br', delay, () => dependencies.request(builder, session, 'GET'));
        checkReply(page);
        const $ = load(page.body);
        csrf = $('meta[name="csrf-token"]').attr('content') ||
          page.body.match(/"csrfToken"\s*:\s*"([^"\\\r\n]{1,4096})"/)?.[1] ||
          session.cookies.find((cookie) => cookie.name === '_csrf')?.value;
      }
      if (!csrf || /[\r\n]/.test(csrf) || csrf.length > 4096)
        throw new MercadoLivreSessionError('A sessão não contém a proteção CSRF necessária. Abra o gerador de links do Mercado Livre e copie uma nova sessão.');
      const response = await networkBudget.run('www.mercadolivre.com.br', delay, async () => {
        if ((await read(owner))?.revision !== session.revision)
          throw new AppError(409, 'A sessão foi removida ou substituída. Nenhum novo pedido de link foi enviado.');
        return dependencies.request(endpoint, session, 'POST', csrf, url);
      });
      checkReply(response);
      let data: unknown;
      try { data = JSON.parse(response.body); }
      catch { throw new MercadoLivreSessionError('O Mercado Livre não retornou o contrato esperado para o link de afiliado.'); }
      const affiliate_url = validateSessionLink(data, url, session.tag);
      // Uma resposta concorrente não deve restaurar sessão removida ou substituída.
      await serial(owner, async () => {
        const latest = await read(owner);
        if (!latest || latest.revision !== session.revision) throw new AppError(409, 'A sessão mudou durante a consulta. Gere o link novamente.');
        await write(owner, { ...session, status: 'ready', checked_at: new Date().toISOString(), detail: 'Link confirmado pelo Mercado Livre para a etiqueta informada. Nenhuma publicação executada.' });
      });
      const result = { affiliate_url, original_url: url, tag: session.tag, verified: true as const, source: 'authenticated_session' };
      cache.set(key, result, 300000);
      return { ...result, cached: false };
    } catch (error) {
      if (error instanceof MercadoLivreSessionError) {
        await serial(owner, async () => {
          const latest = await read(owner);
          if (latest?.revision === session.revision)
            await write(owner, { ...session, status: error.state, checked_at: new Date().toISOString(), detail: error.message });
        });
      }
      throw error;
    }
  }
  return {
    state: async (owner: string) => state(await read(owner)),
    save: (owner: string, input: unknown) => serial(owner, async () => {
      const value = sessionInputSchema.parse(input);
      const capture = /^(?:curl(?:\.exe)?)(?:\s|$)|^```/i.test(value.cookies) ? parseMercadoLivreCapture(value.cookies) : null;
      if (!capture?.tag && !value.tag)
        throw new AppError(422, 'A captura não contém uma etiqueta. Informe sua etiqueta do programa de afiliados no campo acima antes de salvar.');
      const tag = z.string().trim().min(1).max(100).regex(/^[\p{L}\p{N}_. -]+$/u).parse(capture?.tag || value.tag);
      if (capture?.tag && value.tag && value.tag !== capture.tag)
        throw new AppError(422, 'A etiqueta informada é diferente da captura. Limpe o campo ou informe a mesma etiqueta usada ao gerar o link no Mercado Livre.');
      const cookies = parseSessionCookies(capture?.cookies || value.cookies);
      let test_url: string | undefined;
      try { if (capture?.product) test_url = mercadoLivreProductUrl(capture.product); } catch { /* A sessão pode ser salva; o teste exige URL de produto válida. */ }
      const authExpiry = cookies.find((cookie) => cookie.name === 'ssid')?.expirationDate;
      const session: Session = { version: 1, revision: randomUUID(), cookies, tag,
        endpoint: capture?.endpoint || 'stripe', csrf_token: capture?.csrf, test_url, saved_at: new Date().toISOString(),
        expires_at: new Date(Math.min(Date.now() + maxAge, authExpiry && authExpiry > 0 ? authExpiry * 1000 : Infinity)).toISOString(),
        status: 'not_checked', checked_at: null, detail: 'Sessão salva. Gere um link para validar a conexão e a etiqueta.' };
      await write(owner, session);
      return state(session);
    }),
    remove: (owner: string) => serial(owner, async () => {
      try { await unlink(path(owner)); } catch (error: any) { if (error.code !== 'ENOENT') throw new AppError(503, 'Não foi possível remover a sessão local.'); }
      return state(null);
    }),
    generate,
    async importProduct(owner: string, value: string) {
      const url = mercadoLivreProductUrl(value);
      const html = await dependencies.html(url);
      const product = extractProducts(html, url).find((item) => {
        try { return productId(item.original_url) === productId(url); } catch { return false; }
      });
      if (!product) throw new AppError(422, 'A página não forneceu nome e preço estruturados deste produto. Gere somente o link e preencha a oferta manualmente.');
      const link = await generate(owner, url);
      return { title: product.title, current_price: product.current_price, original_price: null,
        image_url: product.image_url, original_url: url, affiliate_url: link.affiliate_url,
        marketplace_slug: 'mercado-livre', imported_at: new Date().toISOString(), source: 'authenticated_session' };
    },
  };
}
