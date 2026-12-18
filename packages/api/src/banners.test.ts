import { QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from './client-setup';
import {
  bannerDetailOptions,
  bannerImageUrl,
  bannerInvalidationKeys,
  bannersListOptions,
  createBanner,
  deleteBanner,
  invalidateBannerQueries,
  updateBanner,
  uploadBannerImage,
} from './domains/banners';
import {
  getActiveQueryKey,
  getAllBannersQueryKey,
  getBannerQueryKey,
} from './generated/@tanstack/react-query.gen';
import { createSudososQueryClient } from './query-client';

const calls: Array<{ url: string; method: string; body?: unknown }> = [];

function respond(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request | string, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const contentType = request.headers.get('content-type') ?? '';
      let parsedBody: unknown;
      if (request.method !== 'GET' && request.method !== 'DELETE') {
        if (contentType.includes('multipart/form-data')) {
          parsedBody = await request.clone().formData();
        } else {
          parsedBody = JSON.parse(await request.clone().text());
        }
      }
      calls.push({ url: request.url, method: request.method, body: parsedBody });
      return new Response(status === 204 ? null : JSON.stringify(body), {
        status,
        headers: status === 204 ? undefined : { 'Content-Type': 'application/json' },
      });
    }),
  );
}

beforeEach(() => {
  calls.length = 0;
  configureApiClient({ baseUrl: 'http://api.test' });
});

afterEach(() => vi.unstubAllGlobals());

describe('banners API domain', () => {
  it('requests strict list filters and omits unset values', async () => {
    respond(200, { _pagination: { take: 25, skip: 0, count: 0 }, records: [] });
    const client = createSudososQueryClient();
    const options = bannersListOptions({
      take: 25,
      skip: 25,
      active: false,
      expired: true,
      order: 'ASC',
    });
    const observer = new QueryObserver(client, options);
    await observer.fetchOptimistic(options);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/banners');
    expect(url.searchParams.get('take')).toBe('25');
    expect(url.searchParams.get('skip')).toBe('25');
    expect(url.searchParams.get('active')).toBe('false');
    expect(url.searchParams.get('expired')).toBe('true');
    expect(url.searchParams.get('order')).toBe('ASC');
  });

  it('does not send empty query parameters', async () => {
    respond(200, { _pagination: { take: 25, skip: 0, count: 0 }, records: [] });
    const client = createSudososQueryClient();
    const options = bannersListOptions();
    const observer = new QueryObserver(client, options);
    await observer.fetchOptimistic(options);
    expect(new URL(calls[0]!.url).search).toBe('');
  });

  it('requests one banner by id and exposes 404 as ApiError', async () => {
    respond(404, 'Banner not found');
    const client = createSudososQueryClient();
    const options = bannerDetailOptions(7);
    const observer = new QueryObserver(client, options);
    await expect(observer.fetchOptimistic(options)).rejects.toMatchObject({ status: 404 });
    expect(new URL(calls[0]!.url).pathname).toBe('/banners/7');
  });

  it('sends full bodies for create and update', async () => {
    const banner = {
      id: 3,
      name: 'Lunch',
      duration: 10,
      active: true,
      startDate: '2026-12-18T10:00:00.000Z',
      endDate: '2026-12-19T10:00:00.000Z',
    };
    const body = {
      name: 'Lunch',
      duration: 10,
      active: true,
      startDate: banner.startDate,
      endDate: banner.endDate,
    };
    respond(200, banner);
    await createBanner(body);
    expect(calls[0]!.method).toBe('POST');
    expect(new URL(calls[0]!.url).pathname).toBe('/banners');
    expect(calls[0]!.body).toEqual(body);

    respond(200, banner);
    await updateBanner(3, body);
    expect(calls[1]!.method).toBe('PATCH');
    expect(new URL(calls[1]!.url).pathname).toBe('/banners/3');
    expect(calls[1]!.body).toEqual(body);
  });

  it('uploads multipart image and deletes banners', async () => {
    respond(204, null);
    await uploadBannerImage(9, new File(['image'], 'banner.png', { type: 'image/png' }));
    expect(calls[0]!.method).toBe('POST');
    expect(new URL(calls[0]!.url).pathname).toBe('/banners/9/image');
    expect(calls[0]!.body).toBeInstanceOf(FormData);
    expect((calls[0]!.body as FormData).get('file')).toBeInstanceOf(File);

    respond(204, null);
    await deleteBanner(9);
    expect(calls[1]!.method).toBe('DELETE');
    expect(new URL(calls[1]!.url).pathname).toBe('/banners/9');
  });

  it('invalidates banner list, active and detail queries only', async () => {
    const client = createSudososQueryClient();
    const listKey = getAllBannersQueryKey({ query: { active: true } });
    const otherListKey = getAllBannersQueryKey({ query: { expired: true } });
    const activeKey = getActiveQueryKey();
    const detailKey = getBannerQueryKey({ path: { id: 4 } });
    const otherDetailKey = getBannerQueryKey({ path: { id: 5 } });
    const unrelatedKey = ['unrelated'];
    for (const key of [listKey, otherListKey, activeKey, detailKey, otherDetailKey, unrelatedKey]) {
      client.setQueryData(key, {});
    }

    expect(bannerInvalidationKeys(4)).toHaveLength(3);
    await invalidateBannerQueries(client, 4);

    for (const key of [listKey, otherListKey, activeKey, detailKey]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    }
    expect(client.getQueryState(otherDetailKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(unrelatedKey)?.isInvalidated).toBe(false);
  });

  it('builds same-origin banner image URLs', () => {
    expect(bannerImageUrl('uuid.png')).toBe('/static/banners/uuid.png');
    expect(bannerImageUrl('a b.png')).toBe('/static/banners/a%20b.png');
    expect(bannerImageUrl(undefined)).toBeNull();
    expect(bannerImageUrl('')).toBeNull();
  });
});
