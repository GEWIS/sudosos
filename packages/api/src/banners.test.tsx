// @vitest-environment happy-dom
import { QueryObserver, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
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
  publicBannersOptions,
  updateBanner,
  uploadBannerImage,
  useBanner,
  useBanners,
  useCreateBanner,
  useDeleteBanner,
  usePublicBanners,
  useUpdateBanner,
  useUploadBannerImage,
  type BannerRequest,
  type BannerResponse,
  type PaginatedBannerResponse,
} from './domains/banners';
import type { ApiError } from './http';
import {
  getActiveQueryKey,
  getAllBannersQueryKey,
  getAllOpenBannersQueryKey,
  getBannerQueryKey,
} from './generated/@tanstack/react-query.gen';
import { createSudososQueryClient } from './query-client';
import { SudososApiProvider } from './session';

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
    expect(url.searchParams.get('orderDirection')).toBe('ASC');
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

  it('rejects detail queries without an id and omits them from fetching', async () => {
    respond(200, {});
    const options = bannerDetailOptions(undefined);
    expect(options.enabled).toBe(false);
    expect(options.queryKey).toEqual(getBannerQueryKey({ path: { id: 0 } }));
    await expect(options.queryFn!({} as never)).rejects.toMatchObject({
      status: 0,
      message: 'Missing banner id',
    });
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

  it('invalidates banner list, active, public and detail queries only', async () => {
    const client = createSudososQueryClient();
    const listKey = getAllBannersQueryKey({ query: { active: true } });
    const otherListKey = getAllBannersQueryKey({ query: { expired: true } });
    const activeKey = getActiveQueryKey();
    const publicKey = getAllOpenBannersQueryKey();
    const detailKey = getBannerQueryKey({ path: { id: 4 } });
    const otherDetailKey = getBannerQueryKey({ path: { id: 5 } });
    const unrelatedKey = ['unrelated'];
    for (const key of [
      listKey,
      otherListKey,
      activeKey,
      publicKey,
      detailKey,
      otherDetailKey,
      unrelatedKey,
    ]) {
      client.setQueryData(key, {});
    }

    expect(bannerInvalidationKeys(4)).toHaveLength(4);
    await invalidateBannerQueries(client, 4);

    for (const key of [listKey, otherListKey, activeKey, publicKey, detailKey]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    }
    expect(client.getQueryState(otherDetailKey)?.isInvalidated).toBe(false);
    expect(client.getQueryState(unrelatedKey)?.isInvalidated).toBe(false);
  });

  it('fetches all pages of public banners without an Authorization header', async () => {
    localStorage.setItem(
      'jwt_token',
      JSON.stringify({ token: 'stored-token', expires: String(Date.now() / 1000 + 3600) }),
    );
    const seenHeaders: Array<string | null> = [];
    const seenSkips: Array<string | null> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request | string, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(input, init);
        seenHeaders.push(request.headers.get('Authorization'));
        const url = new URL(request.url);
        const skip = url.searchParams.get('skip');
        seenSkips.push(skip);
        const isFirst = skip === '0';
        const records = isFirst
          ? Array.from({ length: 500 }, (_, index) => ({
              id: index + 1,
              name: `Banner ${index + 1}`,
              duration: 5,
              active: true,
              startDate: '2026-01-01T00:00:00.000Z',
              endDate: '2027-01-01T00:00:00.000Z',
              image: `b${index + 1}.png`,
            }))
          : [
              {
                id: 501,
                name: 'Banner 501',
                duration: 5,
                active: true,
                startDate: '2026-01-01T00:00:00.000Z',
                endDate: '2027-01-01T00:00:00.000Z',
                image: 'b501.png',
              },
            ];
        return Response.json({ _pagination: { take: 500, skip: Number(skip), count: 501 }, records });
      }),
    );

    const client = createSudososQueryClient();
    const result = await client.fetchQuery(publicBannersOptions());
    expect(result).toHaveLength(501);
    expect(seenSkips).toEqual(['0', '500']);
    expect(seenHeaders).toEqual([null, null]);
    localStorage.clear();
  });

  it('builds same-origin banner image URLs', () => {
    expect(bannerImageUrl('uuid.png')).toBe('/static/banners/uuid.png');
    expect(bannerImageUrl('a b.png')).toBe('/static/banners/a%20b.png');
    expect(bannerImageUrl(undefined)).toBeNull();
    expect(bannerImageUrl('')).toBeNull();
  });
});

describe('banners React hooks', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    configureApiClient({ baseUrl: 'http://api.test' });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('fetches banner list and detail through the hooks', async () => {
    respond(200, { _pagination: { take: 25, skip: 0, count: 1 }, records: [] });
    let listState!: UseQueryResult<PaginatedBannerResponse, ApiError>;
    let detailState!: UseQueryResult<BannerResponse, ApiError>;

    function Probe() {
      listState = useBanners({ active: true });
      detailState = useBanner(7);
      return null;
    }

    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={createSudososQueryClient()}>
          <Probe />
        </SudososApiProvider>,
      );
    });

    await vi.waitFor(() => {
      expect(listState.data?.records).toEqual([]);
      expect(detailState.isSuccess || detailState.isError).toBe(true);
    });
    expect(calls.some((call) => new URL(call.url).pathname === '/banners')).toBe(true);
    expect(calls.some((call) => new URL(call.url).pathname === '/banners/7')).toBe(true);
  });

  it('skips fetching public banners when disabled and fetches when enabled', async () => {
    respond(200, { _pagination: { take: 500, skip: 0, count: 0 }, records: [] });
    let publicState!: UseQueryResult<BannerResponse[], ApiError>;

    function Probe({ enabled }: { enabled: boolean }) {
      publicState = usePublicBanners(enabled);
      return null;
    }

    const client = createSudososQueryClient();
    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={client}>
          <Probe enabled={false} />
        </SudososApiProvider>,
      );
    });
    expect(calls).toHaveLength(0);

    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={client}>
          <Probe enabled />
        </SudososApiProvider>,
      );
    });
    await vi.waitFor(() => {
      expect(publicState.data).toEqual([]);
    });
    expect(calls.some((call) => new URL(call.url).pathname === '/public/banners')).toBe(true);
  });

  it('runs every mutation hook against its endpoint and invalidates banner queries', async () => {
    respond(200, {
      id: 3,
      name: 'Lunch',
      duration: 10,
      active: true,
      startDate: '2026-12-18T10:00:00.000Z',
      endDate: '2026-12-19T10:00:00.000Z',
    });
    const client = createSudososQueryClient();
    let hooks!: {
      createBanner: UseMutationResult<BannerResponse, ApiError, BannerRequest>;
      updateBanner: UseMutationResult<BannerResponse, ApiError, { id: number; body: BannerRequest }>;
      deleteBanner: UseMutationResult<void, ApiError, number>;
      uploadImage: UseMutationResult<void, ApiError, { id: number; file: Blob | File }>;
    };

    function Probe() {
      hooks = {
        createBanner: useCreateBanner(),
        updateBanner: useUpdateBanner(),
        deleteBanner: useDeleteBanner(),
        uploadImage: useUploadBannerImage(),
      };
      return null;
    }

    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={client}>
          <Probe />
        </SudososApiProvider>,
      );
    });

    const listKey = getAllBannersQueryKey();
    const activeKey = getActiveQueryKey();
    const detailKey = getBannerQueryKey({ path: { id: 3 } });
    const resetCache = () => {
      for (const key of [listKey, activeKey, detailKey]) client.setQueryData(key, {});
    };
    const body = {
      name: 'Lunch',
      duration: 10,
      active: true,
      startDate: '2026-12-18T10:00:00.000Z',
      endDate: '2026-12-19T10:00:00.000Z',
    };

    resetCache();
    await act(async () => {
      await hooks.createBanner.mutateAsync(body);
    });
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(activeKey)?.isInvalidated).toBe(true);

    resetCache();
    await act(async () => {
      await hooks.updateBanner.mutateAsync({ id: 3, body });
    });
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);

    resetCache();
    await act(async () => {
      await hooks.uploadImage.mutateAsync({
        id: 3,
        file: new File(['image'], 'banner.png', { type: 'image/png' }),
      });
    });
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);

    resetCache();
    await act(async () => {
      await hooks.deleteBanner.mutateAsync(3);
    });
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);

    expect(calls.map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual([
      'POST /banners',
      'PATCH /banners/3',
      'POST /banners/3/image',
      'DELETE /banners/3',
    ]);
  });
});
