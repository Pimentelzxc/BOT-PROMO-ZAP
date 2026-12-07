import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPublisher } from '../src/discovery/publisher.js';
import { checkWhatsApp } from '../src/operations/diagnostics.js';
import {
  currentStopEpoch,
  locallyStopped,
  publicationSignal,
  releaseLocalStop,
  runtimeHash,
  stopLocally,
} from '../src/operations/guard.js';
import type { Config } from '../src/config.js';
const config = {
  adminEmails: ['admin@example.com'],
  supabaseUrl: 'https://teste.supabase.co',
  anonKey: 'public-test',
  serviceRoleKey: 'service-test',
  discovery: {
    evolutionUrl: 'https://provider.example',
    evolutionKey: 'SECRET_TEST_ONLY',
    evolutionInstance: 'instance',
    channelJid: '123@newsletter',
    channelVerified: true,
    mediaVerified: false,
  },
} as Config;
test('V1: emergência durante a verificação de conexão não envia e exige revisão', async (t) => {
  const calls: string[] = [];
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async (input: unknown, init: RequestInit) => {
    calls.push(String(input));
    return new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new Error('Interrompido')), {
        once: true,
      });
      queueMicrotask(() => controller.abort());
    });
  });
  const result = await createPublisher(config).send('Teste interrompido', null, {
    signal: controller.signal,
    beforeSend: async () => true,
  });
  assert.equal(result.kind, 'uncertain');
  assert.equal(calls.length, 1);
  assert.equal(
    calls.some((url) => url.includes('/message/')),
    false,
  );
});
test('V1: sem permissão, dry run e parada antes do POST nunca enviam WhatsApp', async (t) => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: unknown) => {
    calls.push(String(input));
    return new Response(JSON.stringify({ instance: { state: 'open' } }));
  });
  assert.equal((await createPublisher(config).send('Teste sem autorização')).kind, 'rejected');
  assert.equal(calls.length, 0);
  await checkWhatsApp(config);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes('connectionState'));
  const result = await createPublisher(config).send('Teste bloqueado', null, {
    beforeSend: async () => false,
  });
  assert.equal(result.kind, 'uncertain');
  assert.equal(
    calls.some((url) => url.includes('/message/')),
    false,
  );
});
test('V1: parada aborta requisições, persiste localmente e impede autorização concorrente', async () => {
  const path = await mkdtemp(join(tmpdir(), 'vorka-control-'));
  const scoped = { ...config, operations: { stateDirectory: path } };
  try {
    const before = currentStopEpoch();
    const sending = publicationSignal();
    assert.equal(stopLocally(scoped), true);
    assert.equal(sending.signal.aborted, true);
    assert.equal(locallyStopped(scoped), true);
    assert.throws(() => releaseLocalStop(scoped, before), /emergência/);
    releaseLocalStop(scoped);
    assert.equal(locallyStopped(scoped), false);
    sending.release();
    assert.notEqual(
      runtimeHash(scoped),
      runtimeHash({ ...scoped, discovery: { ...scoped.discovery!, channelJid: '456@newsletter' } }),
    );
    assert.ok(!runtimeHash(scoped).includes('SECRET_TEST_ONLY'));
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});
