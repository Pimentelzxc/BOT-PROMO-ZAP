import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// O cache guarda somente arquivos públicos da interface. APIs, redirecionamentos
// e respostas de serviços externos nunca são interceptados.
const assets = (await readdir(new URL('../dist/assets/', import.meta.url))).map(
  (name) => `/assets/${name}`,
);
const shell = [
  '/index.html',
  '/favicon.svg',
  '/logo.png',
  '/icon-192.png',
  '/icon-512.png',
  '/manifest.webmanifest',
  ...assets,
];
const hash = createHash('sha256');
for (const path of shell) hash.update(await readFile(new URL(`../dist${path}`, import.meta.url)));
const cacheName = `vorka-shell-${hash.digest('hex').slice(0, 16)}`;
const worker = `
const CACHE = ${JSON.stringify(cacheName)};
const SHELL = ${JSON.stringify(shell)};
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('vorka-shell-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api') || url.pathname.startsWith('/r/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.open(CACHE).then(cache => cache.match('/index.html', { ignoreVary: true }))));
    return;
  }
  if (SHELL.includes(url.pathname)) event.respondWith(caches.open(CACHE).then(cache => cache.match(event.request, { ignoreVary: true })).then(cached => cached || fetch(event.request)));
});
`;
await writeFile(new URL('../dist/sw.js', import.meta.url), worker);
console.info(
  `PWA: ${shell.length} arquivos públicos; cache ${cacheName}. APIs não são armazenadas.`,
);
