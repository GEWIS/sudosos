import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { serviceWorkerSource } from './plugin.js';

const SCOPE = 'https://till.test/pos/';
const APP = `${SCOPE}assets/app.js`;
const files = (app = 'app') => [
  { name: 'index.html', content: '<html></html>' },
  { name: 'assets/app.js', content: app },
  { name: 'sounds/sale.wav', content: 'sound' },
];

let stores;
let network;
let listeners;

function start(source) {
  listeners = {};
  const open = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return Promise.resolve({
      addAll: async (requests) => {
        for (const { url } of requests) store.set(url, `stored ${url}`);
      },
      match: async (url) => (store.has(url) ? new Response(store.get(url)) : undefined),
    });
  };
  runInNewContext(source, {
    self: {
      registration: { scope: SCOPE },
      addEventListener: (type, listener) => (listeners[type] = listener),
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn() },
    },
    caches: {
      open,
      keys: async () => [...stores.keys()],
      delete: async (name) => stores.delete(name),
    },
    fetch: network,
    AbortSignal,
    Request,
    Response,
    URL,
  });
}

async function run(type) {
  let done;
  listeners[type]({ waitUntil: (promise) => (done = promise) });
  await done;
}

async function ask(request) {
  let answer;
  listeners.fetch({ request, respondWith: (response) => (answer = response) });
  return answer === undefined ? 'left alone' : (await answer).text();
}

const visit = (url = SCOPE) => ask({ method: 'GET', mode: 'navigate', url });
const load = (url, method = 'GET') => ask({ method, mode: 'cors', url });

beforeEach(async () => {
  stores = new Map([['another-app', new Map()]]);
  network = vi.fn(async () => new Response('from the network'));
  start(serviceWorkerSource(files()));
  await run('install');
  await run('activate');
});

describe('the stored page of the till', () => {
  it('comes from the network while there is one', async () => {
    expect(await visit()).toBe('from the network');
  });

  it.each([
    ['fails', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['answers 502', () => Promise.resolve(new Response('Bad gateway', { status: 502 }))],
  ])('is used when the network %s, on every address of the till', async (_how, answer) => {
    network.mockImplementation(answer);
    expect(await visit()).toBe(`stored ${SCOPE}`);
    expect(await visit(`${SCOPE}anything`)).toBe(`stored ${SCOPE}`);
  });

  it('is used within a few seconds when the network never answers', async () => {
    network.mockImplementation(
      (_request, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    const startedAt = performance.now();
    expect(await visit()).toBe(`stored ${SCOPE}`);
    expect(performance.now() - startedAt).toBeLessThan(4_500);
  });

  it('brings its own files and leaves everything else alone', async () => {
    expect(await load(APP)).toBe(`stored ${APP}`);
    for (const url of [
      'https://till.test/api/v1/users',
      'https://till.test/static/products/1.png',
      `${SCOPE}sounds/sale.wav`,
    ]) {
      expect(await load(url)).toBe('left alone');
    }
    expect(await load(APP, 'POST')).toBe('left alone');
    expect(network).not.toHaveBeenCalled();
  });

  it('replaces only its own older version', async () => {
    const before = [...stores.keys()];
    start(serviceWorkerSource(files('new app')));
    await run('install');
    await run('activate');
    const after = [...stores.keys()];
    expect(after).toHaveLength(2);
    expect(after).toContain('another-app');
    expect(after).not.toEqual(before);
  });
});
