import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { mercadoLivreSession, mercadoLivreProductUrl, parseSessionCookies, validateSessionLink } from '../src/mercado-livre-session.js';
import { seal, unseal } from '../src/crypto.js';
import type { Config } from '../src/config.js';
import { parseMercadoLivreCapture } from '../src/mercado-livre-capture.js';
const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const url = 'https://produto.mercadolivre.com.br/MLB-8642097530-produto-_JM';
const cookie = 'ssid=SESSION_FIXTURE_ONLY; _csrf=CSRF_FIXTURE_ONLY';
const tag = 'vorka_fixture';
const input = { cookies: cookie, tag, authorized: true };
const page = { status: 200, body: '<html><meta name="csrf-token" content="PAGE_CSRF_FIXTURE"></html>' };
const answer = { tag, origin_url: url, short_url: 'https://meli.la/vorka_fixture', long_url: url };
const capture = `curl 'https://www.mercadolivre.com.br/affiliate-program/api/v2/affiliates/createLink' \\
  -H 'content-type: application/json' \\
  -H 'x-csrf-token: CAPTURE_CSRF_FIXTURE' \\
  -b '${cookie}' \\
  --data-raw '${JSON.stringify({ urls: [url], tag })}'`;
async function fixture(t: any) {
  const directory = await mkdtemp(join(tmpdir(), 'vorka-ml-session-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config: Config = {
    port: 3001, origin: 'http://localhost:5173', publicBaseUrl: 'https://vorka.example',
    supabaseUrl: 'https://mockproject.supabase.co', anonKey: 'sb_publishable_fixture_ml',
    adminEmails: ['admin@example.com'], serviceRoleKey: '', encryptionKey: 'bc'.repeat(32),
    trustProxy: false, operations: { stateDirectory: directory },
  };
  return { directory, config, file: join(directory, `mercado-livre-session-${owner}.enc`) };
}
test('sessão aceita somente cookies e URLs de produto do Mercado Livre, sem injeção nem destino arbitrário', () => {
  assert.equal(parseSessionCookies(cookie).length, 2);
  assert.equal(parseSessionCookies(JSON.stringify({ cookies: [{ name: 'ssid', value: 'FIXTURE', domain: '.mercadolivre.com.br' }] }))[0].name, 'ssid');
  for (const invalid of [
    'ssid=valid\r\nX-Other: yes', 'ssid=x; ssid=y',
    '[{"name":"ssid","value":"a;b"}]',
    '[{"name":"ssid","value":"abc","domain":"evil.example"}]',
    '[{"name":"ssid","value":"abc","expirationDate":1}]',
    '[{"name":"_csrf","value":"abc","expirationDate":1}]',
  ]) assert.throws(() => parseSessionCookies(invalid));
  assert.equal(mercadoLivreProductUrl(url + '?matt_word=other#test'), url);
  assert.equal(mercadoLivreProductUrl('https://www.mercadolivre.com.br/produto/p/MLB8642097530'), 'https://www.mercadolivre.com.br/produto/p/MLB8642097530');
  for (const invalid of ['https://meli.la/fixture', 'https://www.mercadolivre.com.br/social/fixture',
    'https://www.mercadolivre.com.br.evil.example/p/MLB8642097530', 'https://127.0.0.1/p/MLB8642097530',
    'https://secret@www.mercadolivre.com.br/p/MLB8642097530']) assert.throws(() => mercadoLivreProductUrl(invalid));
  assert.equal(validateSessionLink(answer, url, tag), answer.short_url);
  for (const data of [
    { ...answer, tag: 'another_account' }, { ...answer, short_url: 'https://evil.example/fixture' },
    { ...answer, origin_url: url.replace('8642097530', '8642097531') },
    { ...answer, short_url: 'https://meli.la/vorka_fixture#hidden' }, { short_url: answer.short_url },
  ]) assert.throws(() => validateSessionLink(data, url, tag));
});
test('cURL do vídeo é apenas analisado: extrai etiqueta, sessão e CSRF sem executar texto ou aceitar outro destino', async (t) => {
  const parsed = parseMercadoLivreCapture(capture);
  assert.equal(parsed.cookies, cookie); assert.equal(parsed.tag, tag);
  assert.equal(parsed.csrf, 'CAPTURE_CSRF_FIXTURE'); assert.equal(parsed.endpoint, 'create_link');
  for (const invalid of [capture.replace('www.mercadolivre.com.br', 'evil.example'),
    capture + ' ; echo command', capture.replace('curl ', 'powershell '),
    capture.replace(' -b ', ' --output '), capture + ' https://evil.example/',
    capture.replace("-b '", "-b $(")]) assert.throws(() => parseMercadoLivreCapture(invalid));
  // Dentro de aspas simples isto é só valor de cookie, nunca substituição de shell.
  assert.ok(parseMercadoLivreCapture(capture.replace("-b '", "-b '$(")).cookies.startsWith('$('));
  const f = await fixture(t);
  let calls = 0;
  const service = mercadoLivreSession(f.config, { robots: async () => 0, request: async (target, session, method, csrf) => {
    calls++; assert.equal(target, 'https://www.mercadolivre.com.br/affiliate-program/api/v2/affiliates/createLink');
    assert.equal(method, 'POST'); assert.equal(session.tag, tag); assert.equal(csrf, 'CAPTURE_CSRF_FIXTURE');
    return { status: 200, body: JSON.stringify({ urls: [answer] }) };
  } });
  const state = await service.save(owner, { cookies: capture, authorized: true });
  assert.equal(state.tag, tag); assert.equal(state.test_url, url);
  assert.equal((await service.generate(owner, url)).affiliate_url, answer.short_url);
  assert.equal(calls, 1);
  await assert.rejects(service.save(owner, { cookies: capture, tag: 'wrong_account', authorized: true }), /etiqueta informada é diferente/);
  const defaultLabelCapture = capture.replace(JSON.stringify({ urls: [url], tag }), JSON.stringify({ urls: [url], tag: null }));
  assert.equal(parseMercadoLivreCapture(defaultLabelCapture).tag, '');
  await assert.rejects(service.save(owner, { cookies: defaultLabelCapture, authorized: true }), /não contém uma etiqueta/);
  assert.equal((await service.save(owner, { cookies: defaultLabelCapture, tag, authorized: true })).tag, tag);
});
test('sessão persistida é criptografada, vinculada ao dono e só fica validada após resposta compatível', async (t) => {
  const f = await fixture(t);
  const calls: string[] = [];
  const service = mercadoLivreSession(f.config, { robots: async () => 0, request: async (target, session, method, csrf, product) => {
    calls.push(method + ' ' + target);
    assert.equal(session.tag, tag);
    if (method === 'GET') return page;
    assert.equal(target, 'https://www.mercadolivre.com.br/affiliate-program/api/v2/stripe/user/links');
    assert.equal(csrf, 'PAGE_CSRF_FIXTURE'); assert.equal(product, url);
    return { status: 200, body: JSON.stringify(answer) };
  } });
  assert.equal((await service.save(owner, input)).status, 'not_checked');
  const encrypted = await readFile(f.file, 'utf8');
  assert.ok(!encrypted.includes('SESSION_FIXTURE_ONLY'));
  assert.ok(!JSON.stringify(await service.state(owner)).includes('CSRF_FIXTURE_ONLY'));
  const result = await service.generate(owner, url);
  assert.equal(result.affiliate_url, answer.short_url); assert.equal(result.verified, true);
  assert.equal((await service.state(owner)).status, 'ready');
  assert.equal((await service.generate(owner, url)).cached, true); assert.equal(calls.length, 2);
  await copyFile(f.file, join(f.directory, `mercado-livre-session-${other}.enc`));
  await assert.rejects(service.state(other), /Não foi possível abrir/);
  assert.equal((await mercadoLivreSession(f.config).state(owner)).status, 'ready');
  await service.remove(owner);
  assert.equal((await service.state(owner)).configured, false);
  await assert.rejects(service.generate(owner, url), /Conecte sua sessão/);
});

test('captura linkbuilder usa sua própria rota na validação da sessão', async (t) => {
  const f = await fixture(t);
  const source = capture.replace('/affiliates/createLink', '/affiliates/linkbuilder/createLink');
  let count = 0;
  const service = mercadoLivreSession(f.config, { robots: async () => 0,
    request: async (target, session, method, csrf, product) => {
      count++;
      assert.equal(target, 'https://www.mercadolivre.com.br/affiliate-program/api/v2/affiliates/linkbuilder/createLink');
      assert.equal(session.endpoint, 'linkbuilder');
      assert.equal(method, 'POST'); assert.equal(csrf, 'CAPTURE_CSRF_FIXTURE');
      assert.equal(product, url);
      return { status: 200, body: JSON.stringify({ urls: [answer] }) };
    },
  });
  await service.save(owner, { cookies: source, authorized: true });
  assert.equal((await service.generate(owner, url)).affiliate_url, answer.short_url);
  assert.equal(count, 1);
  assert.equal((await service.state(owner)).status, 'ready');
});
test('recusas e limite interrompem sem repetição, vazamento de resposta ou validação fictícia', async (t) => {
  const f = await fixture(t);
  for (const reply of [
    { status: 403, body: 'SESSION_FIXTURE_ONLY' },
    { status: 401, body: '' }, { status: 302, location: '/login', body: '' },
    { status: 429, body: '' }, { status: 200, body: 'Just a moment cf-chl-' },
  ]) {
    let requests = 0;
    const service = mercadoLivreSession(f.config, { robots: async () => 0, request: async () => { requests++; return reply; } });
    await service.save(owner, input);
    await assert.rejects(service.generate(owner, url), (e: any) => !e.message.includes('SESSION_FIXTURE_ONLY'));
    assert.equal(requests, 1);
    assert.notEqual((await service.state(owner)).status, 'ready');
  }
  const service = mercadoLivreSession(f.config, { robots: async () => { throw new Error('Robots bloqueou'); }, request: async () => { throw new Error('Não deve consultar'); } });
  await service.save(owner, input);
  await assert.rejects(service.generate(owner, url), /Robots bloqueou/);
  const persisted = JSON.parse(unseal(await readFile(f.file, 'utf8'), f.config.encryptionKey, `${owner}:mercado-livre:session:v1`));
  persisted.expires_at = new Date(0).toISOString();
  await writeFile(f.file, seal(JSON.stringify(persisted), f.config.encryptionKey, `${owner}:mercado-livre:session:v1`));
  assert.equal((await service.state(owner)).status, 'expired');
  await assert.rejects(service.generate(owner, url), /sessão venceu/);
});
test('desconectar durante consulta impede POST pendente e não restaura a sessão removida', async (t) => {
  const f = await fixture(t);
  for (const phase of ['GET', 'POST']) {
    let started!: () => void; let proceed!: () => void;
    const ready = new Promise<void>((resolve) => { started = resolve; });
    const pending = new Promise<void>((resolve) => { proceed = resolve; });
    let posts = 0;
    const service = mercadoLivreSession(f.config, { robots: async () => 0, request: async (_target, _session, method) => {
      if (method === 'POST') posts++;
      if (method === phase) { started(); await pending; }
      return method === 'GET' ? page : { status: 200, body: JSON.stringify(answer) };
    } });
    await service.save(owner, input);
    const generation = service.generate(owner, url);
    const assertion = assert.rejects(generation, /sessão.*(removida|mudou)/i);
    await ready; await service.remove(owner); proceed(); await assertion;
    assert.equal((await service.state(owner)).configured, false);
    assert.equal(posts, phase === 'GET' ? 0 : 1);
  }
});
test('importação por sessão usa preço estruturado e link confirmado sem inventar desconto', async (t) => {
  const f = await fixture(t);
  const service = mercadoLivreSession(f.config, { robots: async () => 0,
    html: async () => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Produto exclusivo de teste', url, offers: { price: 199.9, priceCurrency: 'BRL', url } })}</script>`,
    request: async (_target, _session, method) => method === 'GET' ? page : { status: 200, body: JSON.stringify(answer) },
  });
  await service.save(owner, input);
  const result = await service.importProduct(owner, url);
  assert.equal(result.current_price, 199.9); assert.equal(result.original_price, null);
  assert.equal(result.affiliate_url, answer.short_url); assert.equal(result.source, 'authenticated_session');
});
test('rotas de sessão exigem login e nunca devolvem cookies; desconexão persiste sem SQL adicional', async (t) => {
  const f = await fixture(t);
  t.mock.method(globalThis, 'fetch', async (input: any) => {
    assert.match(String(input), /\/auth\/v1\/user$/);
    return Response.json({ id: owner, email: 'admin@example.com' });
  });
  const app = createApp(f.config);
  await request(app).get('/api/mercado-livre/session').expect(401);
  await request(app).put('/api/mercado-livre/session').set('Authorization', 'Bearer fixture').send({ ...input, authorized: false }).expect(422);
  const saved = await request(app).put('/api/mercado-livre/session').set('Authorization', 'Bearer fixture').send(input).expect(200);
  assert.equal(saved.body.status, 'not_checked');
  const state = await request(app).get('/api/mercado-livre/session').set('Authorization', 'Bearer fixture').expect(200);
  assert.equal(state.headers['cache-control'], 'no-store');
  assert.ok(!JSON.stringify(state.body).includes('SESSION_FIXTURE_ONLY'));
  assert.ok(!('cookies' in state.body));
  const ansiCapture = capture.replace("--data-raw '", () => "--data-raw $'");
  const modern = await request(app).put('/api/mercado-livre/session').set('Authorization', 'Bearer fixture')
    .send({ cookies: ansiCapture, authorized: true }).expect(200);
  assert.equal(modern.body.tag, tag);
  assert.ok(!JSON.stringify(modern.body).includes('SESSION_FIXTURE_ONLY'));
  const beforeInvalid = await readFile(f.file, 'utf8');
  const invalid = await request(app).put('/api/mercado-livre/session').set('Authorization', 'Bearer fixture')
    .send({ cookies: capture.replace('www.mercadolivre.com.br', 'PRIVATE_HOST_FIXTURE.example'), authorized: true }).expect(422);
  assert.match(invalid.body.error, /ML_CAPTURE_ENDPOINT/);
  assert.ok(!/PRIVATE_|SESSION_FIXTURE_ONLY/.test(invalid.body.error));
  assert.equal(await readFile(f.file, 'utf8'), beforeInvalid);
  await request(app).post('/api/mercado-livre/affiliate-link').set('Authorization', 'Bearer fixture').send({ url: 'https://127.0.0.1/' }).expect(422);
  await request(app).delete('/api/mercado-livre/session').set('Authorization', 'Bearer fixture').expect(200);
  assert.equal((await mercadoLivreSession(f.config).state(owner)).configured, false);
});
