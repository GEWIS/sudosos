// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configureApiClient,
  createSudososQueryClient,
  LiveProvider,
  mayChargeOthers,
  tillUserKey,
  useBuyerSales,
  useBuyerSearch,
  useCashiers,
  usePosSales,
  useSelfServiceBuyerSearch,
  useTillBuyer,
  type PosSale,
  type TillPerson,
} from '../index';
import type { TransactionResponse } from '../generated/types.gen';
import { fakeSockets } from '../live/fake-socket';
import { posSaleOf } from './pos-sales.pure';

const POS_SALES = '/points-of-sale/5/transactions';
const ELIAS = { id: 1, firstName: 'Elias', lastName: 'de Wit' };
const MILA = { id: 2, firstName: 'Mila', lastName: 'Bos' };
const ALICE = { id: 7, firstName: 'Alice', lastName: 'Kok' };
const mila = { token: 'mila-token', user: { id: MILA.id } } as TillPerson;

const euros = (amount: number) => ({ amount, precision: 2, currency: 'EUR' });

function transaction(id: number, { version = 1, from = ELIAS, amount = 3 } = {}) {
  return {
    id,
    version,
    createdAt: `2026-12-24T20:00:${String(id).padStart(2, '0')}.000Z`,
    from,
    createdBy: ALICE,
    pointOfSale: { id: 5 },
    subTransactions: [{ subTransactionRows: [{ product: { name: 'Cola Zero' }, amount }] }],
    value: euros(110 * amount),
    totalPriceInclVat: euros(110 * amount),
  };
}

const page = (records: object[]) => Response.json({ _pagination: { count: records.length }, records });

function found(user: typeof ELIAS, latest?: ReturnType<typeof transaction>) {
  return {
    ...user,
    ofAge: true,
    acceptedToS: 'ACCEPTED',
    ...(latest && {
      latestTransaction: {
        id: latest.id,
        createdAt: latest.createdAt,
        createdBy: ALICE,
        products: [{ name: 'Cola Zero', amount: 3 }],
        totalPriceInclVat: latest.value,
      },
    }),
  };
}

interface Call {
  path: string;
  query: Record<string, string>;
  authorization: string | null;
  signal: AbortSignal;
}

describe('the sales of a till', () => {
  let root: Root;
  let client: QueryClient;
  let fakes: ReturnType<typeof fakeSockets>;
  let calls: Call[];
  let replies: Record<string, (call: Call) => Response | Promise<Response>>;

  async function advance(milliseconds = 0) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(milliseconds);
    });
  }

  function mount<P, T>(useHook: (props: P) => T, initial: NoInfer<P>) {
    const hook = {} as { current: T; rerender: (props: P, token?: string) => Promise<void> };
    function Probe({ input }: { input: P }) {
      hook.current = useHook(input);
      return null;
    }
    hook.rerender = async (input, token = 'till-token') => {
      act(() => {
        root.render(
          <QueryClientProvider client={client}>
            <LiveProvider token={token} createSocket={fakes.createSocket}>
              <Probe input={input} />
            </LiveProvider>
          </QueryClientProvider>,
        );
      });
      await advance();
    };
    return hook.rerender(initial).then(() => hook);
  }

  async function receive(event: string, payload?: unknown) {
    act(() => fakes.latest().receive(event, payload));
    await advance();
  }

  async function join() {
    act(() => {
      fakes.latest().receive('connect');
      fakes.latest().answer();
    });
    await advance();
  }

  function slowly(path: string) {
    const answers: ((response: Response) => void)[] = [];
    replies[path] = () => new Promise((resolve) => answers.push(resolve));
    return async (index: number, response: Response) => {
      answers[index]!(response);
      await advance();
    };
  }

  const ids = (sales: PosSale[] | undefined) => sales?.map(({ id }) => id);
  const requests = (path: string) => calls.filter((call) => call.path === path);

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ now: new Date('2026-12-24T21:00:00Z') });
    configureApiClient({ baseUrl: 'http://api.test', tokenKey: 'pos_jwt_token' });
    fakes = fakeSockets();
    client = createSudososQueryClient();
    root = createRoot(document.createElement('div'));
    calls = [];
    replies = { [POS_SALES]: () => page([transaction(2), transaction(1)]) };
    vi.stubGlobal('fetch', async (request: Request) => {
      const url = new URL(request.url);
      const call = {
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        authorization: request.headers.get('Authorization'),
        signal: request.signal,
      };
      calls.push(call);
      return replies[call.path]?.(call) ?? Response.json({}, { status: 404 });
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    client.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('usePosSales', () => {
    it('loads after joining and after every reconnect', async () => {
      const hook = await mount(usePosSales, 5);
      await advance(4_000);
      expect(calls).toEqual([]);
      expect(hook.current).toMatchObject({ sales: undefined, failed: false, live: false });

      await join();
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ path: POS_SALES, query: { take: '50', includeProducts: 'true' } });
      expect(ids(hook.current.sales)).toEqual([2, 1]);
      expect(hook.current).toMatchObject({ live: true, failed: false, updatedAt: Date.now() });

      await hook.rerender(5, 'renewed-token');
      expect(hook.current.live).toBe(false);
      await advance(9_999);
      expect(calls).toHaveLength(1);
      await join();
      expect(calls).toHaveLength(2);
      expect(hook.current.live).toBe(true);

      await advance(60_000);
      expect(calls).toHaveLength(2);
    });

    it('loads at once and every 10 seconds while not live', async () => {
      const hook = await mount(usePosSales, 5);
      await receive('connect_error');
      expect(calls).toHaveLength(1);
      expect(ids(hook.current.sales)).toEqual([2, 1]);
      expect(hook.current.live).toBe(false);

      await advance(9_999);
      expect(calls).toHaveLength(1);
      await advance(1);
      expect(calls).toHaveLength(2);
      await advance(10_000);
      expect(calls).toHaveLength(3);

      await join();
      expect(calls).toHaveLength(4);
      await advance(60_000);
      expect(calls).toHaveLength(4);
    });

    it('loads every 10 seconds while it joins again', async () => {
      const hook = await mount(usePosSales, 5);
      await join();
      await hook.rerender(5, 'renewed-token');
      replies[POS_SALES] = () => page([transaction(3)]);
      await advance(10_001);
      expect(calls).toHaveLength(2);
      expect(ids(hook.current.sales)).toEqual([3]);
      expect(hook.current.live).toBe(false);
      await advance(10_000);
      expect(calls).toHaveLength(3);
    });

    it('does not count its own sale as an update from the server', async () => {
      const hook = await mount(usePosSales, 5);
      await join();
      const loadedAt = hook.current.updatedAt;
      replies[POS_SALES] = () => Response.json({}, { status: 500 });
      await receive('disconnect');
      await advance(15_000);
      expect(hook.current).toMatchObject({ failed: true, updatedAt: loadedAt });

      act(() => hook.current.add({ ...hook.current.sales![0]!, id: 3 }));
      await advance();
      expect(ids(hook.current.sales)).toContain(3);
      expect(hook.current).toMatchObject({ failed: true, updatedAt: loadedAt });

      replies[POS_SALES] = () => page([transaction(3)]);
      await advance(10_000);
      expect(hook.current.failed).toBe(false);
      expect(hook.current.updatedAt).toBeGreaterThan(loadedAt);
    });

    it('counts a live event as an update, but not before a load after joining succeeded', async () => {
      const hook = await mount(usePosSales, 5);
      await join();
      await advance(5_000);
      await receive('transaction:created', transaction(3));
      const updatedAt = Date.now();
      expect(hook.current.updatedAt).toBe(updatedAt);

      await advance(1_000);
      replies[POS_SALES] = () => Response.json({}, { status: 500 });
      await receive('disconnect');
      await join();
      await advance(5_000);
      await receive('transaction:created', transaction(4));
      expect(ids(hook.current.sales)).toEqual([4, 3, 2, 1]);
      expect(hook.current).toMatchObject({ live: false, failed: true, updatedAt });
    });

    it('keeps trying until a load after joining succeeds, and is not live before that', async () => {
      replies[POS_SALES] = () => Response.json({}, { status: 500 });
      const hook = await mount(usePosSales, 5);
      await join();
      expect(hook.current).toMatchObject({ sales: undefined, failed: true, live: false });

      replies[POS_SALES] = () => page([transaction(1)]);
      await advance(10_001);
      expect(ids(hook.current.sales)).toEqual([1]);
      expect(hook.current).toMatchObject({ failed: false, live: true });
    });

    it('drops a request from before the join, because it can miss a sale', async () => {
      const answer = slowly(POS_SALES);
      const hook = await mount(usePosSales, 5);
      await receive('connect_error');
      await join();
      expect(calls).toHaveLength(2);
      expect(calls[0]!.signal.aborted).toBe(true);

      await answer(0, page([]));
      expect(hook.current.sales).toBeUndefined();
      await answer(1, page([transaction(1)]));
      expect(ids(hook.current.sales)).toEqual([1]);
      expect(hook.current.live).toBe(true);
    });

    it('follows new, corrected and deleted sales', async () => {
      const hook = await mount(usePosSales, 5);
      await join();
      await receive('transaction:created', transaction(3));
      expect(ids(hook.current.sales)).toEqual([3, 2, 1]);

      await receive('transaction:updated', transaction(2, { version: 2, amount: 2 }));
      expect(hook.current.sales![1]).toMatchObject({ version: 2, totalCents: 220 });

      await receive('transaction:deleted', { id: 1, version: 2, pointOfSale: { id: 5 }, from: ELIAS });
      expect(ids(hook.current.sales)).toEqual([3, 2]);
      expect(calls).toHaveLength(1);
    });

    it('keeps what arrived during a request, also when the answer does not know it', async () => {
      const answer = slowly(POS_SALES);
      const hook = await mount(usePosSales, 5);
      await join();
      await receive('transaction:created', transaction(3));
      await receive('transaction:updated', transaction(1, { version: 3, amount: 1 }));
      await receive('transaction:deleted', { id: 2, version: 2, pointOfSale: { id: 5 }, from: ELIAS });
      await answer(0, page([transaction(4), transaction(2), transaction(1, { version: 2 })]));

      expect(ids(hook.current.sales)).toEqual([4, 3, 1]);
      expect(hook.current.sales![2]!.version).toBe(3);
    });

    it('removes sales the server no longer has, also the newest one', async () => {
      const hook = await mount(usePosSales, 5);
      replies[POS_SALES] = () => page([transaction(3), transaction(2), transaction(1)]);
      await join();
      replies[POS_SALES] = () => page([transaction(1)]);
      await receive('disconnect');
      expect(ids(hook.current.sales)).toEqual([1]);
    });

    it('shows its own sale at once, and only once', async () => {
      const hook = await mount(usePosSales, 5);
      await join();
      const own: PosSale = {
        id: 3,
        version: 1,
        createdAt: transaction(3).createdAt,
        buyer: { id: 1, name: 'Elias de Wit' },
        cashier: { ...ALICE, name: 'Alice Kok' },
        totalCents: 330,
        products: [{ name: 'Cola Zero', amount: 3 }],
      };
      act(() => hook.current.add(own));
      await advance();
      expect(ids(hook.current.sales)).toEqual([3, 2, 1]);
      await receive('transaction:created', transaction(3));
      expect(hook.current.sales![0]).toEqual(own);
      expect(ids(hook.current.sales)).toEqual([3, 2, 1]);
    });
  });

  describe('useBuyerSales', () => {
    type Input = Parameters<typeof useBuyerSales>[0];
    const staffed: Input = { posId: 5, buyerId: ELIAS.id, person: null };
    const own: Input = { posId: 5, buyerId: MILA.id, person: mila };

    it("asks a member's own history with their token, and forgets it with them", async () => {
      replies['/users/2/transactions'] = () => page([transaction(9, { from: MILA })]);
      const hook = await mount(useBuyerSales, own);
      await join();
      expect(ids(hook.current.sales)).toEqual([9]);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({
        path: '/users/2/transactions',
        query: { fromId: '2', includeProducts: 'true', take: '50' },
        authorization: 'Bearer mila-token',
      });
      const cached = client.getQueryCache().getAll();
      expect(cached.map(({ queryKey }) => queryKey.slice(0, 2))).toEqual([tillUserKey(MILA.id)]);
      expect(JSON.stringify(cached[0]!.queryKey)).not.toContain('mila-token');
    });

    it("asks a staffed buyer's history at this point of sale with the till token", async () => {
      const hook = await mount(useBuyerSales, staffed);
      await join();
      expect(ids(hook.current.sales)).toEqual([2, 1]);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({
        path: POS_SALES,
        query: { fromId: '1', includeProducts: 'true', take: '50' },
        authorization: null,
      });
    });

    it.each<[string, Input]>([
      ['without a buyer', { ...staffed, buyerId: null }],
      ['when a member charges someone else', { ...own, buyerId: ELIAS.id }],
    ])('asks nothing %s', async (_, input) => {
      const hook = await mount(useBuyerSales, input);
      expect(fakes.sockets).toEqual([]);
      await advance(20_000);
      expect(calls).toEqual([]);
      expect(hook.current).toEqual({ sales: undefined, failed: false });
    });

    it('follows only the sales of this buyer, and drops one that moves to someone else', async () => {
      const hook = await mount(useBuyerSales, staffed);
      await join();
      await receive('transaction:created', transaction(3, { from: MILA }));
      await receive('transaction:created', transaction(4));
      expect(ids(hook.current.sales)).toEqual([4, 2, 1]);

      await receive('transaction:updated', transaction(2, { version: 2, from: MILA }));
      expect(ids(hook.current.sales)).toEqual([4, 1]);
      await receive('transaction:updated', transaction(3, { version: 2 }));
      expect(ids(hook.current.sales)).toEqual([4, 3, 1]);
    });

    it('shows a sale this till just made while it is not live', async () => {
      const hook = await mount(
        (input: Input) => ({ all: usePosSales(5), buyer: useBuyerSales(input) }),
        staffed,
      );
      await receive('connect_error');
      const { sales } = hook.current.all;
      act(() => hook.current.all.add({ ...sales![0]!, id: 8, createdAt: transaction(8).createdAt }));
      await advance();
      expect(ids(hook.current.buyer.sales)).toEqual([8, 2, 1]);
    });

    it('never shows the previous buyer, or an old list when a buyer returns', async () => {
      const hook = await mount(useBuyerSales, staffed);
      await join();
      const answer = slowly(POS_SALES);
      await hook.rerender({ ...staffed, buyerId: MILA.id });
      expect(hook.current.sales).toBeUndefined();
      await answer(0, page([]));
      expect(hook.current.sales).toEqual([]);
      await hook.rerender(staffed);
      expect(hook.current.sales).toBeUndefined();
      await answer(1, page([transaction(6)]));
      expect(ids(hook.current.sales)).toEqual([6]);
    });
  });

  describe('useBuyerSearch', () => {
    const SEARCH = '/users/search';
    const typed = async () => {
      await advance(200);
      await advance();
    };
    const useSearch = (search: string) => useBuyerSearch(5, search);
    const useTill = (search: string) => {
      const { add } = usePosSales(5);
      return { add, ...useBuyerSearch(5, search) };
    };

    it('lists the latest buyers here before typing', async () => {
      replies[SEARCH] = () => page([found(ELIAS), found(MILA)]);
      const hook = await mount(useSearch, '  ');
      expect(calls.map(({ query }) => query)).toEqual([{ pointOfSaleId: '5' }]);
      expect(hook.current.buyers?.map(({ id }) => id)).toEqual([1, 2]);
      expect(hook.current.searched).toBe('');
      await hook.rerender(' eli ');
      await typed();
      expect(calls[1]!.query).toEqual({ pointOfSaleId: '5', search: 'eli' });
      expect(hook.current.searched).toBe('eli');
    });

    it('gives up on a search without an answer and can try again', async () => {
      replies[SEARCH] = ({ signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        });
      const hook = await mount(useSearch, '');
      await advance(17_000);
      expect(hook.current.failed).toBe(false);
      await advance(2_000);
      expect(hook.current.failed).toBe(true);
      expect(calls).toHaveLength(3);
      replies[SEARCH] = () => page([found(ELIAS)]);
      hook.current.reload();
      await advance();
      expect(hook.current.failed).toBe(false);
      expect(hook.current.buyers?.map(({ id }) => id)).toEqual([1]);
    });

    describe('a card held against the reader', () => {
      const CODE = '04a1b2c3';
      const evenly = (gap: number) => () => gap;

      it.each([
        ['in one go', '', 'nfc', evenly(20)],
        ['with one long gap', '', 'nfc', (index: number) => (index === 6 ? 400 : 20)],
        ['slower than a second', '', 'nfc', evenly(200)],
        ['after some search text', 'eli', 'nfc', evenly(200)],
        ['with capitals', '', 'NFC', evenly(200)],
      ])('never reaches the server: %s', async (_how, before, prefix, gapAfter) => {
        replies[SEARCH] = () => page([found(ELIAS)]);
        const hook = await mount(useSearch, before);
        const keys = [...prefix, ...CODE];
        for (const index of keys.keys()) {
          await hook.rerender(before + keys.slice(0, index + 1).join(''));
          await advance(gapAfter(index));
        }
        await advance(5_000);
        const sent = calls.map(({ query }) => query.search ?? '');
        expect(sent.filter((search) => /nfc|[0-9]/i.test(search))).toEqual([]);
        expect(JSON.stringify(client.getQueryCache().getAll().map(({ queryKey }) => queryKey))).not.toMatch(
          /nfc/i,
        );
        expect(hook.current).toMatchObject({ buyers: [], searched: `${before}${prefix}${CODE}`, failed: false });

        await hook.rerender(before);
        await typed();
        expect(hook.current).toMatchObject({ searched: before });
        expect(hook.current.buyers).toHaveLength(1);
      });
    });

    it('never replaces a newer answer by one to an older search', async () => {
      replies[SEARCH] = () => page([found(MILA)]);
      const hook = await mount(useSearch, '');
      const answer = slowly(SEARCH);
      await hook.rerender('eli');
      await typed();
      expect(hook.current.buyers?.map(({ id }) => id)).toEqual([MILA.id]);
      expect(hook.current.searched).toBe('');
      await hook.rerender('elis');
      await typed();
      expect(calls[1]!.signal.aborted).toBe(true);
      await answer(1, page([found(ELIAS)]));
      await answer(0, page([found(MILA), found(ELIAS)]));
      expect(hook.current.buyers?.map(({ id }) => id)).toEqual([ELIAS.id]);
      expect(hook.current.searched).toBe('elis');
    });

    it('says when a search failed, and searches again on request', async () => {
      replies[SEARCH] = () => Response.json({}, { status: 400 });
      const hook = await mount(useSearch, 'eli');
      expect(hook.current).toMatchObject({ buyers: undefined, searched: undefined, failed: true });
      replies[SEARCH] = () => page([found(ELIAS)]);
      act(() => hook.current.reload());
      await advance();
      expect(hook.current).toMatchObject({ searched: 'eli', failed: false });
      expect(hook.current.buyers?.map(({ id }) => id)).toEqual([ELIAS.id]);
    });

    it('updates the latest sale in a row and never moves the rows', async () => {
      replies[SEARCH] = () => page([found(MILA), found(ELIAS, transaction(2))]);
      const hook = await mount(useTill, '');
      await join();
      const rows = () => hook.current.buyers?.map((row) => [row.id, row.latestTransaction?.id]);
      expect(rows()).toEqual([
        [MILA.id, undefined],
        [ELIAS.id, 2],
      ]);

      await receive('transaction:created', transaction(4));
      expect(rows()).toEqual([
        [MILA.id, undefined],
        [ELIAS.id, 4],
      ]);
      expect(hook.current.buyers![1]!.latestTransaction).toMatchObject({
        createdBy: ALICE,
        products: [{ name: 'Cola Zero', amount: 3 }],
        totalPriceInclVat: euros(330),
      });

      await receive('transaction:deleted', { id: 4, version: 2, pointOfSale: { id: 5 }, from: ELIAS });
      expect(rows()).toEqual([
        [MILA.id, undefined],
        [ELIAS.id, 2],
      ]);
      expect(requests(SEARCH)).toHaveLength(1);
    });

    it("shows this till's own sale by a cashier it did not know, before and after the event", async () => {
      const BOB = { id: 8, firstName: 'Bob', lastName: 'Smit' };
      replies[SEARCH] = () => page([found(ELIAS, transaction(2))]);
      const hook = await mount(useTill, '');
      await join();
      const own = { ...transaction(4), createdBy: BOB };
      const latest = () => hook.current.buyers![0]!.latestTransaction;

      act(() => hook.current.add(posSaleOf(own as unknown as TransactionResponse)));
      await advance();
      expect(latest()).toMatchObject({ id: 4, createdBy: BOB });

      await receive('transaction:created', own);
      expect(latest()).toMatchObject({ id: 4, createdBy: BOB });
    });

    it('knows a sale that was made while the search was running', async () => {
      const answer = slowly(SEARCH);
      const hook = await mount(useTill, 'eli');
      await join();
      await receive('transaction:created', transaction(4));
      await answer(0, page([found(ELIAS, transaction(2))]));
      expect(hook.current.buyers![0]!.latestTransaction?.id).toBe(4);
    });
  });

  describe('mayChargeOthers', () => {
    const withPermissions = (permissions: TillPerson['permissions']) =>
      ({ ...mila, permissions }) as TillPerson;

    it('allows a person with create:all:Transaction', () => {
      const allowed = withPermissions([
        { action: 'create', relation: 'all', resource: 'Transaction', attributes: ['*'] },
      ]);
      expect(mayChargeOthers(allowed)).toBe(true);
    });

    it('refuses a person with only create:own:Transaction', () => {
      const ownOnly = withPermissions([
        { action: 'create', relation: 'own', resource: 'Transaction', attributes: ['*'] },
      ]);
      expect(mayChargeOthers(ownOnly)).toBe(false);
    });

    it('refuses a person with no transaction creation permission', () => {
      expect(mayChargeOthers(withPermissions([]))).toBe(false);
    });
  });

  describe('useSelfServiceBuyerSearch', () => {
    const RECENT = '/users/recently-charged';
    const SEARCH = '/users/search';
    const typed = async () => {
      await advance(200);
      await advance();
    };
    const useSearch = ({ person, search }: { person: TillPerson | null; search: string }) =>
      useSelfServiceBuyerSearch(person, search);
    const useTill = (search: string) => {
      const { add } = usePosSales(5);
      return { add, ...useSelfServiceBuyerSearch(mila, search) };
    };

    it('asks for recently charged members with the signed-in member token before typing', async () => {
      replies[RECENT] = () => page([found(ELIAS)]);
      const hook = await mount(useSearch, { person: mila, search: '  ' });
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({
        path: RECENT,
        query: {},
        authorization: 'Bearer mila-token',
      });
      expect(hook.current.buyers?.map(({ id }) => id)).toEqual([ELIAS.id]);
      expect(hook.current.searched).toBe('');
      expect(hook.current.failed).toBe(false);
      const cached = client.getQueryCache().getAll();
      expect(cached.map(({ queryKey }) => queryKey)).toEqual([[...tillUserKey(MILA.id), 'recently-charged']]);
      expect(JSON.stringify(cached[0]!.queryKey)).not.toContain('mila-token');
    });

    it('asks nothing without a signed-in person', async () => {
      replies[RECENT] = () => page([found(ELIAS)]);
      replies[SEARCH] = () => page([found(ELIAS)]);
      const hook = await mount(useSearch, { person: null, search: '' });
      expect(calls).toEqual([]);
      expect(hook.current).toMatchObject({ buyers: undefined, searched: undefined, failed: false });
      await hook.rerender({ person: null, search: 'eli' });
      await typed();
      expect(calls).toEqual([]);
      expect(hook.current).toMatchObject({ buyers: undefined, searched: undefined, failed: false });
    });

    it('searches with the till token and without pointOfSaleId when typing', async () => {
      replies[RECENT] = () => page([found(ELIAS)]);
      replies[SEARCH] = () => page([found(ELIAS)]);
      const hook = await mount(useSearch, { person: mila, search: '' });
      await hook.rerender({ person: mila, search: ' eli ' });
      await typed();
      expect(calls).toHaveLength(2);
      expect(calls[1]).toMatchObject({
        path: SEARCH,
        query: { search: 'eli' },
        authorization: null,
      });
      expect(calls[1]!.query).not.toHaveProperty('pointOfSaleId');
      expect(hook.current.buyers?.map(({ id }) => id)).toEqual([ELIAS.id]);
      expect(hook.current.searched).toBe('eli');
    });

    it('never merges live till sales into the returned rows', async () => {
      replies[RECENT] = () => page([found(ELIAS)]);
      replies[SEARCH] = () => page([found(ELIAS)]);
      const hook = await mount(useTill, '');
      await join();
      expect(hook.current.buyers![0]!.latestTransaction).toBeUndefined();

      await receive('transaction:created', transaction(4));
      expect(hook.current.buyers![0]!.latestTransaction).toBeUndefined();

      act(() => hook.current.add(posSaleOf(transaction(5) as unknown as TransactionResponse)));
      await advance();
      expect(hook.current.buyers![0]!.latestTransaction).toBeUndefined();

      await hook.rerender('eli');
      await typed();
      expect(hook.current.buyers![0]!.latestTransaction).toBeUndefined();
    });

    it('ignores NFC card scans without calling the server', async () => {
      replies[RECENT] = () => page([found(ELIAS)]);
      replies[SEARCH] = () => page([found(ELIAS)]);
      const hook = await mount(useSearch, { person: mila, search: '' });
      await hook.rerender({ person: mila, search: 'nfc04a1b2c3' });
      await typed();
      await hook.rerender({ person: mila, search: 'NFC04A1B2C3' });
      await typed();
      expect(requests(SEARCH)).toEqual([]);
      expect(JSON.stringify(client.getQueryCache().getAll().map(({ queryKey }) => queryKey))).not.toMatch(
        /nfc/i,
      );
      expect(hook.current).toMatchObject({ buyers: [], searched: 'NFC04A1B2C3', failed: false });
    });

    it('reports errors and searches again on reload', async () => {
      replies[RECENT] = () => Response.json({}, { status: 400 });
      const hook = await mount(useSearch, { person: mila, search: '' });
      expect(hook.current).toMatchObject({ buyers: undefined, searched: undefined, failed: true });
      replies[RECENT] = () => page([found(ELIAS)]);
      act(() => hook.current.reload());
      await advance();
      expect(hook.current).toMatchObject({ searched: '', failed: false });
      expect(hook.current.buyers?.map(({ id }) => id)).toEqual([ELIAS.id]);

      replies[SEARCH] = () => Response.json({}, { status: 400 });
      await hook.rerender({ person: mila, search: 'eli' });
      await typed();
      expect(hook.current.failed).toBe(true);
      replies[SEARCH] = () => page([found(ELIAS)]);
      act(() => hook.current.reload());
      await advance();
      expect(hook.current).toMatchObject({ searched: 'eli', failed: false });
      expect(hook.current.buyers?.map(({ id }) => id)).toEqual([ELIAS.id]);
    });
  });

  describe('useTillBuyer', () => {
    beforeEach(() => {
      replies['/users/1'] = () => Response.json({ ...ELIAS, ofAge: false, canGoIntoDebt: true });
      replies['/balances/1'] = () => Response.json({ id: 1, amount: euros(-250) });
    });

    it('knows the age, debt and balance of the buyer', async () => {
      const hook = await mount(useTillBuyer, 1);
      expect(hook.current).toMatchObject({
        ofAge: false,
        canGoIntoDebt: true,
        balanceCents: -250,
        failed: false,
      });
      expect(client.getQueryCache().findAll({ queryKey: tillUserKey(1) })).toHaveLength(2);

      replies['/balances/1'] = () => Response.json({ id: 1, amount: euros(600) });
      act(() => hook.current.reload());
      await advance();
      expect(hook.current.balanceCents).toBe(600);
    });

    it('hands over a new balance only when it was loaded', async () => {
      const hook = await mount(useTillBuyer, 1);
      const onBalance = vi.fn();

      replies['/balances/1'] = () => Response.json({}, { status: 503 });
      act(() => hook.current.reload(onBalance));
      await advance();
      expect(onBalance.mock.calls).toEqual([[undefined]]);

      replies['/balances/1'] = () => Response.json({ id: 1, amount: euros(600) });
      act(() => hook.current.reload(onBalance));
      await advance();
      expect(onBalance.mock.calls).toEqual([[undefined], [600]]);
    });

    it('says when a part failed and keeps the other part', async () => {
      replies['/balances/1'] = () => Response.json({}, { status: 403 });
      const hook = await mount(useTillBuyer, 1);
      expect(hook.current).toMatchObject({ ofAge: false, balanceCents: undefined, failed: true });
    });

    it('asks nothing without a buyer, also on reload', async () => {
      const hook = await mount(useTillBuyer, null);
      act(() => hook.current.reload());
      await advance();
      expect(calls).toEqual([]);
      expect(hook.current).toMatchObject({ balanceCents: undefined, failed: false });
    });
  });

  it('loads the cashiers and loads them again on request', async () => {
    const hook = await mount(useCashiers, 5);
    expect(hook.current).toMatchObject({ associates: undefined, failed: true });
    const associates = { owner: { id: 3 }, ownerMembers: [], cashiers: [] };
    replies['/points-of-sale/5/associates'] = () => Response.json(associates);
    act(() => hook.current.reload());
    await advance();
    expect(hook.current).toMatchObject({ associates, failed: false });
  });

  it('never counts an answer as fresh', async () => {
    await mount(() => {
      usePosSales(5);
      useBuyerSales({ posId: 5, buyerId: ELIAS.id, person: null });
      useBuyerSales({ posId: 5, buyerId: MILA.id, person: mila });
      useBuyerSearch(5, '');
      useSelfServiceBuyerSearch(mila, '');
      useTillBuyer(ELIAS.id);
      useCashiers(5);
    }, null);
    const observers = client.getQueryCache().getAll().flatMap((query) => query.observers);
    expect(observers).toHaveLength(9);
    expect(observers.map(({ options }) => options.staleTime)).toEqual(Array(9).fill(0));
  });
});
