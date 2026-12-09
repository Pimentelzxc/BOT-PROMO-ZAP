import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MercadoLivreCaptureError, parseMercadoLivreCapture } from '../src/mercado-livre-capture.js';
const endpoint = 'https://www.mercadolivre.com.br/affiliate-program/api/v2/affiliates/createLink';
const product = 'https://produto.mercadolivre.com.br/MLB-8642097530-produto-_JM';
const cookies = 'ssid=SESSION_CAPTURE_FIXTURE; _csrf=CSRF_CAPTURE_FIXTURE';
const body = JSON.stringify({ urls: [product], tag: 'vorka_fixture' });
const ordinary = `curl '${endpoint}' -b '${cookies}' --data-raw '${body}'`;

test('rota linkbuilder capturada no portal é reconhecida sem aceitar caminhos ou hosts arbitrários', () => {
  const linkbuilder = ordinary.replace('/affiliates/createLink', '/affiliates/linkbuilder/createLink');
  const result = parseMercadoLivreCapture(linkbuilder);
  assert.equal(result.endpoint, 'linkbuilder');
  assert.equal(result.product, product);
  assert.equal(result.cookies, cookies);
  assert.equal(result.tag, 'vorka_fixture');
  for (const value of [linkbuilder.replace('/linkbuilder/', '/unknown/'),
    linkbuilder.replace('www.mercadolivre.com.br', 'api.mercadolivre.com.br'),
    linkbuilder.replace('/createLink', '/createLink?destination=PRIVATE_FIXTURE')])
    assert.throws(() => parseMercadoLivreCapture(value), (error: any) => error.code === 'ENDPOINT');
});

test('cURL Bash com aspas ANSI-C, escapes de Unicode e cabeçalhos do navegador preserva sessão e JSON', () => {
  const capture = String.raw`curl '${endpoint}' \
    -H $'Cookie: ${cookies}' \
    -H $'x-csrf-token: HEADER_CSRF_FIXTURE' \
    -H $'sec-ch-ua: "Browser";v="1", "Brand\'s";v="2"' \
    --data-raw $'{\n"urls":["${product}"],\n"tag":"vorka_\u0066ixture"\n}'`;
  const result = parseMercadoLivreCapture(capture);
  assert.equal(result.cookies, cookies);
  assert.equal(result.tag, 'vorka_fixture');
  assert.equal(result.csrf, 'HEADER_CSRF_FIXTURE');
  assert.equal(result.product, product);
  assert.equal(result.endpoint, 'create_link');
});

test('continuações CRLF e opções com igual são lidas sem aplicar opções de rede do cURL', () => {
  const capture = `curl.exe --url='${endpoint}/' \\\r\n` +
    ` --request=POST --cookie='${cookies}' \\\r\n` +
    ` --header='content-type: application/json' --data-raw='${body}' --location --compressed --insecure`;
  const result = parseMercadoLivreCapture(capture);
  assert.equal(result.cookies, cookies);
  assert.equal(result.tag, 'vorka_fixture');
  assert.equal(result.endpoint, 'create_link');
});

test('bloco Bash completo é aceito sem aceitar comandos depois do bloco', () => {
  assert.equal(parseMercadoLivreCapture('```bash\n' + ordinary + '\n```').cookies, cookies);
  assert.throws(() => parseMercadoLivreCapture('```bash\n' + ordinary + '\n```\necho x'), MercadoLivreCaptureError);
});

test('erros de captura informam uma etapa fixa sem revelar valores ou flexibilizar destinos', () => {
  const cases: [string, string][] = [
    ['FORMAT', ordinary + ' ; echo PRIVATE_COMMAND_FIXTURE'],
    ['QUOTING', ordinary + " $'incomplete"],
    ['CMD', ordinary + ' ^\r\n'],
    ['OPTION', ordinary + ' --output PRIVATE_PATH_FIXTURE'],
    ['ENDPOINT', ordinary.replace('www.mercadolivre.com.br', 'PRIVATE_HOST_FIXTURE.example')],
    ['ENDPOINT', ordinary.replace(endpoint, endpoint + '?secret=PRIVATE_QUERY_FIXTURE')],
    ['BODY', ordinary.replace(body, 'PRIVATE_BODY_FIXTURE')],
    ['BODY', ordinary.replace(body, 'null')],
    ['COOKIE', `curl '${endpoint}' --data-raw '${body}'`],
    ['COOKIE', ordinary + " -H $'Cookie: sid=PRIVATE_COOKIE_FIXTURE\\nInjected: yes'"],
    ['CSRF', ordinary + " -H 'x-csrf-token: '".replace("token: '", "token: \u00e1'")],
  ];
  for (const [code, capture] of cases) {
    assert.throws(() => parseMercadoLivreCapture(capture), (error: any) => {
      assert.ok(error instanceof MercadoLivreCaptureError);
      assert.equal(error.code, code);
      assert.match(error.message, new RegExp(`\\[ML_CAPTURE_${code}\\]`));
      assert.ok(!/PRIVATE_|SESSION_CAPTURE_FIXTURE|CSRF_CAPTURE_FIXTURE/.test(error.message));
      return true;
    });
  }
});

test('substituições de shell não são executadas nem tratadas como URLs extras', () => {
  for (const suffix of [' $(echo PRIVATE_FIXTURE)', ' `echo PRIVATE_FIXTURE`', ' | echo PRIVATE_FIXTURE',
    ' https://evil.example/']) assert.throws(() => parseMercadoLivreCapture(ordinary + suffix));
  const literal = ordinary.replace(cookies, cookies + '; harmless=$(literal)');
  assert.ok(parseMercadoLivreCapture(literal).cookies.includes('$(literal)'));
});
