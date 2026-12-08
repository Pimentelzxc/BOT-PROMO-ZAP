import { AppError } from './domain.js';
export const mlSessionEndpoints = {
  stripe: 'https://www.mercadolivre.com.br/affiliate-program/api/v2/stripe/user/links',
  create_link: 'https://www.mercadolivre.com.br/affiliate-program/api/v2/affiliates/createLink',
} as const;
export type MlEndpoint = keyof typeof mlSessionEndpoints;
// Lexer de texto: não usa shell, eval, subprocessos nem executa substituições.
function words(source: string) {
  const input = source.replace(/\\\r?\n/g, ' ');
  const result: string[] = [];
  let word = ''; let quote = ''; let active = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quote === "'") {
      if (char === "'") quote = ''; else word += char;
    } else if (quote === '"') {
      if (char === '"') quote = '';
      else if (char === '\\' && /["\\$`]/.test(input[i + 1] || '')) word += input[++i];
      else word += char;
    } else if (/\s/.test(char)) {
      if (active) { result.push(word); word = ''; active = false; }
    } else if (char === "'" || char === '"') { quote = char; active = true; }
    else if (char === '\\') { if (!input[i + 1]) throw new Error(); word += input[++i]; active = true; }
    else if (/[;&|<>`]/.test(char) || char === '$') throw new Error();
    else { word += char; active = true; }
  }
  if (quote) throw new Error();
  if (active) result.push(word);
  return result;
}
export function parseMercadoLivreCapture(source: string) {
  try {
    const tokens = words(source);
    if (tokens.shift() !== 'curl') throw new Error();
    const headers = new Map<string, string>();
    let cookie = ''; let body = ''; let target = ''; let method = 'POST';
    function uniqueHeader(raw: string) {
      const separator = raw.indexOf(':');
      if (separator < 1) throw new Error();
      const key = raw.slice(0, separator).trim().toLowerCase();
      const value = raw.slice(separator + 1).trim();
      if (/[\r\n]/.test(raw)) throw new Error();
      if (['cookie', 'x-csrf-token'].includes(key) && headers.has(key)) throw new Error();
      headers.set(key, value);
    }
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (['-H', '--header'].includes(token)) uniqueHeader(tokens[++i] || '');
      else if (['-b', '--cookie'].includes(token)) { if (cookie) throw new Error(); cookie = tokens[++i] || ''; }
      else if (['--data-raw', '--data', '--data-binary', '-d'].includes(token)) { if (body) throw new Error(); body = tokens[++i] || ''; }
      else if (['-X', '--request'].includes(token)) method = tokens[++i] || '';
      else if (token === '--url') { if (target) throw new Error(); target = tokens[++i] || ''; }
      else if (['--compressed', '--insecure', '--http1.1', '--http2', '--silent', '-s', '--globoff'].includes(token)) { /* opções não são executadas */ }
      else if (/^https:\/\//.test(token)) { if (target) throw new Error(); target = token; }
      else throw new Error();
    }
    if (method !== 'POST' || !body || (cookie && headers.has('cookie'))) throw new Error();
    const endpoint = (Object.entries(mlSessionEndpoints) as [MlEndpoint, string][]).find(([, url]) => target === url)?.[0];
    if (!endpoint) throw new Error();
    const payload = JSON.parse(body);
    cookie ||= headers.get('cookie') || '';
    const csrf = headers.get('x-csrf-token');
    if (!cookie || cookie.length > 24000 || (csrf && (csrf.length > 4096 || /[^\x21-\x7E]/.test(csrf)))) throw new Error();
    const product = endpoint === 'create_link' ? payload.urls?.[0] : payload.url;
    if ((payload.tag != null && typeof payload.tag !== 'string') || (product != null && typeof product !== 'string')) throw new Error();
    return { cookies: cookie, tag: (payload.tag || '') as string, csrf, endpoint, product: product as string | undefined };
  } catch {
    throw new AppError(422, 'Captura inválida. No Mercado Livre, gere um link e copie a requisição createLink como cURL (bash). Cole somente essa requisição; nenhum comando será executado.');
  }
}
