// @vitest-environment happy-dom
import { MutationObserver, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import {
  getPointOfSaleAssociatesQueryKey,
  getSinglePointOfSaleQueryKey,
  getTransactionsQueryKey,
} from '../generated/@tanstack/react-query.gen';
import type {
  ContainerResponse,
  PointOfSaleWithContainersResponse,
  TransactionResponse,
} from '../generated/types.gen';
import { createSudososQueryClient } from '../query-client';
import { SudososApiProvider } from '../session';
import {
  createPointOfSaleOptions,
  deletePointOfSaleOptions,
  mergeAttachableContainers,
  pointOfSaleAssociatesOptions,
  pointOfSaleDetailOptions,
  pointOfSaleTransactionOptions,
  pointOfSaleTransactionsOptions,
  pointsOfSaleListOptions,
  POS_LIST_PAGE_SIZE,
  POS_TRANSACTIONS_PAGE_SIZE,
  unpairPointOfSaleOptions,
  updatePointOfSaleOptions,
  useAttachableContainers,
  useCreatePointOfSale,
  useDeletePointOfSale,
  usePointOfSale,
  usePointOfSaleAssociates,
  usePointOfSaleTransactions,
  usePointsOfSaleList,
  useReloadPointOfSale,
  useUnpairPointOfSale,
  useUpdatePointOfSale,
} from './points-of-sale';
import { cashierPointsOfSaleKey } from './rbac';

function recordRequests() {
  const urls: URL[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request | string) => {
      urls.push(new URL(input instanceof Request ? input.url : input));
      return Response.json({ _pagination: { take: 20, skip: 0, count: 0 }, records: [] });
    }),
  );
  return urls;
}

async function requestFor(options: object): Promise<URL> {
  const urls = recordRequests();
  const client = createSudososQueryClient();
  await new QueryObserver(client, options as never).fetchOptimistic(options as never);
  return urls[0]!;
}

describe('points of sale queries', () => {
  beforeEach(() => configureApiClient({ baseUrl: 'http://api.test' }));

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('never serves cached till data as fresh and never retries', () => {
    for (const options of [
      pointsOfSaleListOptions({ page: 1 }),
      pointOfSaleDetailOptions(4),
      pointOfSaleAssociatesOptions(4),
      pointOfSaleTransactionsOptions(4, 1),
      pointOfSaleTransactionOptions(90, 4),
    ]) {
      expect(options.staleTime).toBe(0);
      expect(options.retry).toBe(false);
    }
  });

  it('sends every directory filter to the server', async () => {
    const url = await requestFor(
      pointsOfSaleListOptions({
        page: 3,
        pageSize: 50,
        name: 'Borrel',
        ownerId: 7,
        useAuthentication: false,
      }),
    );
    expect(url.pathname).toBe('/points-of-sale');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      take: '50',
      skip: '100',
      name: 'Borrel',
      ownerId: '7',
      useAuthentication: 'false',
    });
  });

  it('leaves out filters that are not set', async () => {
    const url = await requestFor(pointsOfSaleListOptions({ page: 1, name: '' }));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      take: String(POS_LIST_PAGE_SIZE),
      skip: '0',
    });
  });

  it('pages through the transactions of one till', async () => {
    const url = await requestFor(pointOfSaleTransactionsOptions(4, 2));
    expect(url.pathname).toBe('/points-of-sale/4/transactions');
    expect(url.searchParams.get('skip')).toBe(String(POS_TRANSACTIONS_PAGE_SIZE));
  });

  it('only shows a transaction on the till that made it', () => {
    const transaction = { pointOfSale: { id: 4 } } as TransactionResponse;
    expect(pointOfSaleTransactionOptions(90, 4).select(transaction)).toBe(transaction);
    expect(pointOfSaleTransactionOptions(90, 5).select(transaction)).toBe('notFound');
    expect(pointOfSaleTransactionOptions(90, 4).select('notFound')).toBe('notFound');
  });
});

describe('points of sale mutations', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('unpairs one till with a single request that is never retried or parked offline', async () => {
    configureApiClient({ baseUrl: 'http://api.test' });
    const requests: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        requests.push(`${input.method} ${input.url}`);
        return new Response(null, { status: 204 });
      }),
    );
    const options = unpairPointOfSaleOptions();
    await new MutationObserver(createSudososQueryClient(), options).mutate({ path: { id: 4 } });
    expect(requests).toEqual(['POST http://api.test/points-of-sale/4/unpair']);
    expect(options).toMatchObject({ retry: false, networkMode: 'always' });
  });

  const list = [{ _id: 'getAllPointsOfSale' }];
  const cashierTills = cashierPointsOfSaleKey();

  it('refreshes every list of tills after a create', async () => {
    const client = createSudososQueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
    await createPointOfSaleOptions(client).onSuccess();
    expect(invalidate.mock.calls).toEqual([[{ queryKey: list }], [{ queryKey: cashierTills }]]);
  });

  it('refreshes the till, its associates and every list of tills after an update', async () => {
    const client = createSudososQueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
    const saved = { id: 4, name: 'Bar' } as PointOfSaleWithContainersResponse;
    await updatePointOfSaleOptions(client, 4).onSuccess(saved);
    expect(client.getQueryData(getSinglePointOfSaleQueryKey({ path: { id: 4 } }))).toBe(saved);
    expect(invalidate.mock.calls.map(([filters]) => filters)).toEqual([
      { queryKey: getSinglePointOfSaleQueryKey({ path: { id: 4 } }) },
      { queryKey: getPointOfSaleAssociatesQueryKey({ path: { id: 4 } }) },
      { queryKey: list },
      { queryKey: cashierTills },
    ]);
  });

  it('marks a deleted till stale without asking the server for it again', async () => {
    const client = createSudososQueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
    await deletePointOfSaleOptions(client, 4).onSuccess();
    expect(invalidate.mock.calls.map(([filters]) => filters)).toEqual([
      { queryKey: getSinglePointOfSaleQueryKey({ path: { id: 4 } }), refetchType: 'none' },
      { queryKey: getPointOfSaleAssociatesQueryKey({ path: { id: 4 } }), refetchType: 'none' },
      { queryKey: getTransactionsQueryKey({ path: { id: 4 } }), refetchType: 'none' },
      { queryKey: list },
      { queryKey: cashierTills },
    ]);
  });
});

describe('points of sale hooks', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    configureApiClient({ baseUrl: 'http://api.test' });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('sends no request while disabled', () => {
    const urls = recordRequests();
    function Probe() {
      usePointsOfSaleList({ page: 1 }, false);
      usePointOfSale(1, false);
      usePointOfSaleAssociates(1, false);
      usePointOfSaleTransactions(1, 1, false);
      useAttachableContainers(1, '', false);
      useAttachableContainers(undefined, '');
      useCreatePointOfSale();
      useUpdatePointOfSale(1);
      useDeletePointOfSale(1);
      useUnpairPointOfSale();
      return <div>ok</div>;
    }
    act(() =>
      root.render(
        <SudososApiProvider>
          <Probe />
        </SudososApiProvider>,
      ),
    );
    expect(container.textContent).toBe('ok');
    expect(urls.filter((url) => /points-of-sale|roles|containers/.test(url.pathname))).toEqual([]);
  });

  it('offers the containers of the owner and public ones once, sorted by name', async () => {
    const owner = { id: 7, firstName: 'BAC', lastName: '' };
    const own = { id: 1, name: 'Snacks', public: true, owner, revision: 1 };
    const secret = { id: 2, name: 'Drinks', public: false, owner, revision: 1 };
    const shared = { ...own, id: 3, name: 'Merch', owner: { ...owner, id: 8 } };
    const urls: URL[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        const url = new URL(input.url);
        urls.push(url);
        const records = url.searchParams.has('ownerId') ? [own, secret] : [own, shared];
        return Response.json({ _pagination: { take: 50, skip: 0, count: 60 }, records });
      }),
    );
    function Probe() {
      const { containers, isSuccess, hasMore } = useAttachableContainers(7, ' a ');
      if (!isSuccess) return <div>loading</div>;
      return <div>{`${containers.map(({ name }) => name).join()} ${String(hasMore)}`}</div>;
    }
    await act(async () => {
      root.render(
        <SudososApiProvider>
          <Probe />
        </SudososApiProvider>,
      );
    });
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(container.textContent).toBe('Drinks,Merch,Snacks true');
    });
    const lookups = urls.filter((url) => url.pathname.endsWith('/containers'));
    expect(lookups.map((url) => Object.fromEntries(url.searchParams))).toEqual([
      { take: '50', skip: '0', containerName: 'a', ownerId: '7' },
      { take: '50', skip: '0', containerName: 'a', public: 'true' },
    ]);
  });

  it('keeps equal names in a stable order', () => {
    const named = (id: number) => ({ id, name: 'Bar' }) as ContainerResponse;
    expect(mergeAttachableContainers([named(9)], [named(3)]).map(({ id }) => id)).toEqual([3, 9]);
  });
});

describe('useReloadPointOfSale', () => {
  let root: Root;
  let reload: () => Promise<PointOfSaleWithContainersResponse | null>;
  const answers: Array<() => Response | Promise<Response>> = [];
  const client = createSudososQueryClient();
  const cached = () => client.getQueryData(getSinglePointOfSaleQueryKey({ path: { id: 4 } }));

  beforeEach(() => {
    configureApiClient({ baseUrl: 'http://api.test' });
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', vi.fn(async () => answers.shift()!()));
    client.clear();
    answers.length = 0;
    function Probe() {
      reload = useReloadPointOfSale(4);
      return null;
    }
    root = createRoot(document.createElement('div'));
    act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });

  it('gives what the server has now, and not the answer to an older request', async () => {
    let answerOld!: (response: Response) => void;
    answers.push(
      () => new Promise<Response>((resolve) => { answerOld = resolve; }),
      () => Response.json({ id: 4, revision: 2 }),
    );
    const old = client.fetchQuery(pointOfSaleDetailOptions(4)).catch(() => undefined);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const fresh = reload();
    await expect(fresh).resolves.toEqual({ id: 4, revision: 2 });
    answerOld(Response.json({ id: 4, revision: 1 }));
    await old;
    expect(cached()).toEqual({ id: 4, revision: 2 });
  });

  it('gives nothing when loading fails', async () => {
    answers.push(() => new Response(null, { status: 404 }));
    await expect(reload()).resolves.toBeNull();
  });
});
