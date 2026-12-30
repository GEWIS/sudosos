const PAGE_ANSWER_LIMIT_MS = 3_000;
const CACHE_PREFIX = 'sudosos-pos-page-';
const cacheName = `${CACHE_PREFIX}${VERSION}`;
const pageUrl = self.registration.scope;
const fileUrls = new Set(FILES.map((file) => new URL(file, pageUrl).href));

async function store() {
  const cache = await caches.open(cacheName);
  await cache.addAll([pageUrl, ...fileUrls].map((url) => new Request(url, { cache: 'reload' })));
  await self.skipWaiting();
}

async function dropOldVersions() {
  const names = await caches.keys();
  const old = names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== cacheName);
  await Promise.all(old.map((name) => caches.delete(name)));
  await self.clients.claim();
}

async function stored(url) {
  const cache = await caches.open(cacheName);
  return cache.match(url);
}

async function pageFromNetwork(request) {
  const response = await fetch(request, { signal: AbortSignal.timeout(PAGE_ANSWER_LIMIT_MS) });
  if (response.type === 'opaqueredirect') return response;
  if (response.status >= 500) throw new Error(`The page answered ${response.status}`);
  const { status, statusText, headers } = response;
  return new Response(await response.blob(), { status, statusText, headers });
}

async function page(request) {
  try {
    return await pageFromNetwork(request);
  } catch {
    return (await stored(pageUrl)) ?? fetch(request);
  }
}

async function file(request) {
  return (await stored(request.url)) ?? fetch(request);
}

self.addEventListener('install', (event) => event.waitUntil(store()));
self.addEventListener('activate', (event) => event.waitUntil(dropOldVersions()));
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate') event.respondWith(page(request));
  else if (fileUrls.has(request.url)) event.respondWith(file(request));
});
