import { AppError } from './domain.js';
export const mlSessionEndpoints = {
  stripe: 'https://www.mercadolivre.com.br/affiliate-program/api/v2/stripe/user/links',
  create_link: 'https://www.mercadolivre.com.br/affiliate-program/api/v2/affiliates/createLink',
  linkbuilder: 'https://www.mercadolivre.com.br/affiliate-program/api/v2/affiliates/linkbuilder/createLink',
} as const;
export type MlEndpoint = keyof typeof mlSessionEndpoints;
const captureMessages = {
  FORMAT: 'Cole uma única requisição copiada como cURL (bash).',
  QUOTING: 'As aspas ou os escapes da captura estão incompletos. Copie novamente como cURL (bash).',
  CMD: 'A captura usa escapes do Windows. No navegador, selecione Copiar como cURL (bash).',
  OPTION: 'A captura contém uma opção não reconhecida. Copie somente a requisição createLink como cURL (bash).',
  ENDPOINT: 'A requisição copiada não é um dos geradores de links reconhecidos do Mercado Livre. Selecione a linha createLink.',
  BODY: 'O corpo JSON do pedido de link está ausente ou incompleto. Gere o link antes de copiar a requisição.',
  COOKIE: 'A captura não contém os cookies da sessão. Entre na conta de afiliado e copie novamente a requisição createLink.',
  CSRF: 'O token CSRF da captura tem formato inválido. Copie uma nova requisição createLink.',
} as const;
export class MercadoLivreCaptureError extends AppError {
  constructor(public code: keyof typeof captureMessages) {
    // Somente mensagens fixas: nunca interpolar trechos, opções, URLs ou valores da captura.
    super(422, `[ML_CAPTURE_${code}] ${captureMessages[code]} Nenhum comando foi executado.`);
  }
}
function fail(code: keyof typeof captureMessages): never { throw new MercadoLivreCaptureError(code); }
function ansiEscape(input: string, offset: number): { value: string; end: number } {
  const char = input[offset];
  const simple: Record<string, string> = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f',
    n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' };
  if (char in simple) return { value: simple[char], end: offset };
  if (/[0-7]/.test(char || '')) {
    const digits = input.slice(offset).match(/^[0-7]{1,3}/)![0];
    return { value: String.fromCharCode(parseInt(digits, 8) & 255), end: offset + digits.length - 1 };
  }
  if (['x', 'u', 'U'].includes(char)) {
    const max = char === 'x' ? 2 : char === 'u' ? 4 : 8;
    const digits = input.slice(offset + 1).match(new RegExp(`^[a-f\\d]{1,${max}}`, 'i'))?.[0];
    if (!digits) fail('QUOTING');
    const point = parseInt(digits, 16);
    if (point > 0x10ffff) fail('QUOTING');
    return { value: String.fromCodePoint(point), end: offset + digits.length };
  }
  if (!char) fail('QUOTING');
  return { value: '\\' + char, end: offset };
}
// Lexer de texto: não usa shell, eval, subprocessos nem executa substituições.
function words(source: string) {
  let input = source.trim();
  if (input.startsWith('```')) {
    const fenced = input.match(/^```(?:bash|sh|shell)?\s*\r?\n([\s\S]*?)\r?\n```$/);
    if (!fenced) fail('FORMAT');
    input = fenced[1];
  }
  if (input.length > 48000) fail('FORMAT');
  const result: string[] = [];
  let word = ''; let quote = ''; let active = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quote === 'ansi') {
      if (char === "'") quote = '';
      else if (char === '\\') { const escape = ansiEscape(input, i + 1); word += escape.value; i = escape.end; }
      else word += char;
    } else if (quote === "'") {
      if (char === "'") quote = ''; else word += char;
    } else if (quote === '"') {
      if (char === '"') quote = '';
      else if (char === '\\' && input[i + 1] === '\n') i++;
      else if (char === '\\' && input.slice(i + 1, i + 3) === '\r\n') i += 2;
      else if (char === '\\' && input[i + 1] && /["\\$`]/.test(input[i + 1])) word += input[++i];
      else word += char;
    } else if (/\s/.test(char)) {
      if (active) { result.push(word); word = ''; active = false; }
    } else if (char === "'" || char === '"') { quote = char; active = true; }
    else if (char === '$' && input[i + 1] === "'") { quote = 'ansi'; active = true; i++; }
    else if (char === '\\') {
      if (!input[i + 1]) fail('QUOTING');
      if (input[i + 1] === '\n') i++;
      else if (input.slice(i + 1, i + 3) === '\r\n') i += 2;
      else { word += input[++i]; active = true; }
    }
    else if (char === '^') fail('CMD');
    else if (/[;&|<>`]/.test(char) || char === '$') fail('FORMAT');
    else { word += char; active = true; }
  }
  if (quote) fail('QUOTING');
  if (active) result.push(word);
  return result;
}
export function parseMercadoLivreCapture(source: string) {
  try {
    const tokens = words(source);
    if (!/^curl(?:\.exe)?$/i.test(tokens.shift() || '')) fail('FORMAT');
    const headers = new Map<string, string>();
    let cookie = ''; let body = ''; let target = ''; let method = 'POST';
    function uniqueHeader(raw: string) {
      const separator = raw.indexOf(':');
      if (separator < 1) fail('OPTION');
      const key = raw.slice(0, separator).trim().toLowerCase();
      const value = raw.slice(separator + 1).trim();
      if (/[\r\n\0]/.test(raw)) fail(key === 'cookie' ? 'COOKIE' : key === 'x-csrf-token' ? 'CSRF' : 'OPTION');
      if (['cookie', 'x-csrf-token'].includes(key) && headers.has(key)) fail(key === 'cookie' ? 'COOKIE' : 'CSRF');
      headers.set(key, value);
    }
    for (let i = 0; i < tokens.length; i++) {
      const full = tokens[i];
      const separator = full.startsWith('--') ? full.indexOf('=') : -1;
      const token = separator < 0 ? full : full.slice(0, separator);
      const argument = () => separator < 0 ? tokens[++i] || '' : full.slice(separator + 1);
      if (['-H', '--header'].includes(token)) uniqueHeader(argument());
      else if (['-b', '--cookie'].includes(token)) { if (cookie) fail('COOKIE'); cookie = argument(); }
      else if (['--data-raw', '--data', '--data-binary', '--json', '-d'].includes(token)) { if (body) fail('BODY'); body = argument(); }
      else if (['-X', '--request'].includes(token)) method = argument();
      else if (token === '--url') { if (target) fail('ENDPOINT'); target = argument(); }
      else if (separator < 0 && ['--compressed', '--insecure', '--http1.1', '--http2', '--silent', '-s', '--show-error', '--no-progress-meter', '--globoff', '--location', '-L'].includes(token)) { /* opções não são executadas */ }
      else if (/^https:\/\//.test(token)) { if (target) fail('ENDPOINT'); target = full; }
      else fail('OPTION');
    }
    if (method !== 'POST' || !body) fail('BODY');
    if (cookie && headers.has('cookie')) fail('COOKIE');
    let targetUrl: URL;
    try { targetUrl = new URL(target); } catch { fail('ENDPOINT'); }
    if (targetUrl.username || targetUrl.password || targetUrl.hash || targetUrl.search || targetUrl.port) fail('ENDPOINT');
    const normalized = targetUrl.toString().replace(/\/$/, '');
    const endpoint = (Object.entries(mlSessionEndpoints) as [MlEndpoint, string][]).find(([, url]) => normalized === url)?.[0];
    if (!endpoint) fail('ENDPOINT');
    let payload: any;
    try { payload = JSON.parse(body); } catch { fail('BODY'); }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) fail('BODY');
    cookie ||= headers.get('cookie') || '';
    const csrf = headers.get('x-csrf-token');
    if (!cookie || cookie.length > 24000 || /[\r\n\0]/.test(cookie)) fail('COOKIE');
    if (csrf && (csrf.length > 4096 || /[^\x21-\x7E]/.test(csrf))) fail('CSRF');
    const product = endpoint === 'stripe' ? payload.url : payload.urls?.[0];
    if ((payload.tag != null && typeof payload.tag !== 'string') || (product != null && typeof product !== 'string')) fail('BODY');
    return { cookies: cookie, tag: (payload.tag || '') as string, csrf, endpoint, product: product as string | undefined };
  } catch (error) {
    if (error instanceof MercadoLivreCaptureError) throw error;
    fail('FORMAT');
  }
}
