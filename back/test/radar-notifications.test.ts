import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendTelegram, telegramConfigured } from '../src/radar/notifications.js';
import type { Config } from '../src/config.js';
const config = {
  radar: {
    telegramEnabled: true,
    telegramToken: '123456:TESTE_EXCLUSIVO_SEM_VALIDADE',
    telegramChatId: '-123456',
  },
} as Config;
test('Telegram é opcional, envia texto simples e não repete resultado incerto', async (t) => {
  assert.equal(
    telegramConfigured({ ...config, radar: { ...config.radar!, telegramEnabled: false } }),
    false,
  );
  let calls = 0;
  let body: any;
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    calls++;
    body = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 });
  });
  assert.equal(
    (
      await sendTelegram(
        { ...config, radar: { ...config.radar!, telegramEnabled: false } },
        'Teste',
      )
    ).status,
    'failed',
  );
  assert.equal(calls, 0);
  assert.equal((await sendTelegram(config, 'Texto exclusivo de teste')).status, 'sent');
  assert.equal(body.chat_id, '-123456');
  assert.equal(body.parse_mode, undefined);
  assert.deepEqual(body.link_preview_options, { is_disabled: true });
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    throw new Error('Timeout');
  });
  const before = calls;
  assert.equal((await sendTelegram(config, 'Teste')).status, 'uncertain');
  assert.equal(calls - before, 1);
});
