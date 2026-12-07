import axios from 'axios';
import { lookup } from 'node:dns/promises';
import { Agent } from 'node:https';
import ipaddr from 'ipaddr.js';
import robotsParser from 'robots-parser';
import { AppError } from '../domain.js';

export const userAgent = 'VorkaPromoBot/2.0';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export class BoundedCache<T> {
  private values = new Map<string, { expires: number; value: T }>();
  constructor(private max = 100) {}
  get(key: string) {
    const entry = this.values.get(key);
    if (!entry || entry.expires < Date.now()) {
      this.values.delete(key);
      return undefined;
    }
    return entry.value;
  }
  set(key: string, value: T, ttl: number) {
    this.values.delete(key);
    if (this.values.size >= this.max) this.values.delete(this.values.keys().next().value!);
    this.values.set(key, { value, expires: Date.now() + ttl });
  }
}
export function allowedPublicUrl(value: string, allowedHosts: string[]) {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    !allowedHosts.includes(url.hostname)
  )
    throw new AppError(422, 'URL fora dos hosts HTTPS autorizados.');
  return url;
}
export function isPublicAddress(address: string) {
  try {
    const parsed = ipaddr.process(address);
    return parsed.range() === 'unicast';
  } catch {
    return false;
  }
}
export async function pinnedAgent(hostname: string) {
  const addresses = await lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((value) => !isPublicAddress(value.address)))
    throw new AppError(422, 'Destino de rede privado ou reservado bloqueado.');
  // Usar o IP já validado impede troca de DNS entre validação e conexão.
  return new Agent({
    lookup: ((_host: string, options: any, callback: any) => {
      if (options?.all) callback(null, [addresses[0]]);
      else callback(null, addresses[0].address, addresses[0].family);
    }) as any,
  });
}
export class NetworkBudget {
  private active = 0;
  private waiting: Array<() => void> = [];
  private hosts = new Map<string, Promise<void>>();
  private lastRequest = new Map<string, number>();
  constructor(private concurrency = 2) {}
  async run<T>(host: string, delay: number, work: () => Promise<T>): Promise<T> {
    const previous = this.hosts.get(host) || Promise.resolve();
    let releaseHost!: () => void;
    const done = new Promise<void>((resolve) => {
      releaseHost = resolve;
    });
    const tail = previous.then(() => done);
    this.hosts.set(host, tail);
    await previous;
    try {
      const timeout = (this.lastRequest.get(host) || 0) + delay - Date.now();
      if (timeout > 0) await wait(timeout);
      if (this.active >= this.concurrency)
        await new Promise<void>((resolve) => this.waiting.push(resolve));
      else this.active++;
      try {
        this.lastRequest.set(host, Date.now());
        return await work();
      } finally {
        const next = this.waiting.shift();
        if (next) next();
        else this.active--;
      }
    } finally {
      releaseHost();
      if (this.hosts.get(host) === tail) this.hosts.delete(host);
    }
  }
}
export const networkBudget = new NetworkBudget(2);
const robotsCache = new BoundedCache<{ text: string; delay: number }>(30);
const pageCache = new BoundedCache<string>(100);
export async function publicRequest(
  value: string,
  hosts: string[],
  binary = false,
  delayMs = 3000,
) {
  const url = allowedPublicUrl(value, hosts);
  return networkBudget.run(url.hostname, delayMs, async () => {
    const agent = await pinnedAgent(url.hostname);
    try {
      const response = await axios.get(url.toString(), {
        headers: {
          'User-Agent': userAgent,
          Accept: binary ? 'image/*' : 'text/html,text/plain,application/json',
        },
        timeout: 15000,
        maxRedirects: 0,
        maxContentLength: binary ? 5 * 1024 * 1024 : 2 * 1024 * 1024,
        responseType: binary ? 'arraybuffer' : 'text',
        transformResponse: [(data) => data],
        httpsAgent: agent,
        proxy: false,
        validateStatus: () => true,
      });
      if (response.status === 429)
        throw new AppError(
          429,
          'A loja limitou o acesso. A coleta foi interrompida; aguarde o próximo ciclo.',
        );
      if (
        [401, 403].includes(response.status) ||
        [301, 302, 303, 307, 308].includes(response.status)
      )
        throw new AppError(
          422,
          'Acesso bloqueado ou redirecionado pela loja. Use importação manual.',
        );
      if (response.status !== 200)
        throw new AppError(422, `A loja retornou HTTP ${response.status}. Coleta interrompida.`);
      return {
        body: binary ? Buffer.from(response.data) : String(response.data),
        contentType: String(response.headers['content-type'] || '').split(';')[0],
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        503,
        'Falha ao consultar a fonte autorizada. Nenhuma proteção foi contornada.',
      );
    } finally {
      agent.destroy();
    }
  });
}
export async function assertRobots(value: string, hosts: string[]) {
  const url = allowedPublicUrl(value, hosts);
  let entry = robotsCache.get(url.origin);
  if (!entry) {
    const response = await publicRequest(`${url.origin}/robots.txt`, hosts);
    const text = String(response.body);
    if (isChallenge(text) || /<html/i.test(text) || !/user-agent\s*:/i.test(text))
      throw new AppError(
        422,
        'robots.txt indisponível ou não interpretável. Coleta bloqueada; use cadastro manual.',
      );
    const parser = robotsParser(`${url.origin}/robots.txt`, text);
    const delay = Math.max(parser.getCrawlDelay(userAgent) || parser.getCrawlDelay('*') || 0, 3);
    if (delay > 60)
      throw new AppError(
        422,
        'O intervalo exigido pelo robots.txt excede o orçamento deste coletor. Use importação manual.',
      );
    entry = { text, delay: delay * 1000 };
    robotsCache.set(url.origin, entry, 3600000);
  }
  if (
    robotsParser(`${url.origin}/robots.txt`, entry.text).isAllowed(url.toString(), userAgent) !==
    true
  )
    throw new AppError(422, 'URL bloqueada pelo robots.txt da loja. Use importação manual.');
  return entry.delay;
}
export function isChallenge(html: string) {
  return /just a moment|cf-chl-|captcha|verify you are human|access denied|acesso negado/i.test(
    html.slice(0, 100000),
  );
}
export async function authorizedHtml(value: string, hosts: string[], cache = true) {
  const delay = await assertRobots(value, hosts);
  const cached = cache ? pageCache.get(value) : undefined;
  if (cached) return cached;
  const response = await publicRequest(value, hosts, false, delay);
  const html = String(response.body);
  if (isChallenge(html))
    throw new AppError(
      422,
      'A loja apresentou uma proteção de acesso. Coleta interrompida; importação manual disponível.',
    );
  if (cache) pageCache.set(value, html, 300000);
  return html;
}
