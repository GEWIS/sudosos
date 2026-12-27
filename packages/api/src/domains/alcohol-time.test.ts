import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askInfoscherm } from './alcohol-time';

const NOW = new Date('2026-12-24T12:00:00Z');

describe('askInfoscherm', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('asks infoscherm without a token', async () => {
    const fetchSpy = vi.fn(async (_request: Request) => new Response('16:30'));
    vi.stubGlobal('fetch', fetchSpy);
    await askInfoscherm();
    const request = fetchSpy.mock.calls[0]![0];
    expect(request.url).toBe('https://infoscherm.gewis.nl/backoffice/api.php?query=alcoholtijd');
    expect(request.headers.has('Authorization')).toBe(false);
  });

  it.each([
    ['15:00', '15:00'],
    ['9:05\n', '9:05'],
  ])('uses the time in %j', async (body, time) => {
    vi.stubGlobal('fetch', async () => new Response(body));
    expect(await askInfoscherm()).toEqual({
      askedAt: NOW.getTime(),
      status: 200,
      body: time,
      error: null,
      time,
    });
  });

  it.each(['', '24:00', '16:60', '16.30', 'vanaf 16:30'])(
    'keeps the unusable text %j without a time',
    async (body) => {
      vi.stubGlobal('fetch', async () => new Response(body));
      expect(await askInfoscherm()).toMatchObject({ status: 200, body, time: null });
    },
  );

  it('does not use a time from an error answer, but keeps what it said', async () => {
    vi.stubGlobal('fetch', async () => new Response('16:00', { status: 500 }));
    expect(await askInfoscherm()).toMatchObject({ status: 500, body: '16:00', time: null });
  });

  it('keeps only the start of a long page', async () => {
    vi.stubGlobal('fetch', async () => new Response('x'.repeat(5000)));
    expect((await askInfoscherm()).body).toHaveLength(200);
  });

  it('reports why there was no answer', async () => {
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Failed to fetch')));
    expect(await askInfoscherm()).toEqual({
      askedAt: NOW.getTime(),
      status: null,
      body: null,
      error: 'Failed to fetch',
      time: null,
    });
  });
});
