// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearSavedCardReader,
  configureApiClient,
  createSudososQueryClient,
  LiveProvider,
  readSavedCardReader,
  saveCardReader,
  useCardReaders,
  useTerminalPaymentActions,
  useTerminalPaymentUpdates,
  type CardReader,
  type TerminalPaymentResponse,
  type TransactionRequest,
} from '../index';
import { fakeSockets } from '../live/fake-socket';

const euros = (amount: number) => ({ amount, precision: 2, currency: 'EUR' });

const readerA: CardReader = {
  id: 'tmr_001',
  name: 'Borrel Desk',
  lastSeenAt: '2026-12-24T20:59:00.000Z',
  available: true,
};

const readerB: CardReader = {
  id: 'tmr_002',
  name: 'Bar Side',
  lastSeenAt: '2026-12-24T20:59:00.000Z',
  available: false,
};

const transactionRequest: TransactionRequest = {
  from: 0,
  createdBy: 7,
  pointOfSale: { id: 5, revision: 1 },
  subTransactions: [],
  totalPriceInclVat: euros(1335),
};

function makePayment(id: number, state: string): TerminalPaymentResponse {
  return {
    id,
    state,
    amount: euros(1335),
    createdBy: { id: 7, firstName: 'Alice', lastName: 'Kok' },
  } as unknown as TerminalPaymentResponse;
}

interface Call {
  method: string;
  path: string;
  authorization: string | null;
  body: unknown;
  signal: AbortSignal;
}

describe('terminal payments', () => {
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

  async function join() {
    act(() => {
      fakes.latest().receive('connect');
      fakes.latest().answer();
    });
    await advance();
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ now: new Date('2026-12-24T21:00:00Z') });
    localStorage.clear();
    localStorage.setItem(
      'pos_jwt_token',
      JSON.stringify({ token: 'till-token', expires: '4102444800' }),
    );
    configureApiClient({ baseUrl: 'http://api.test', tokenKey: 'pos_jwt_token' });
    fakes = fakeSockets();
    client = createSudososQueryClient();
    root = createRoot(document.createElement('div'));
    calls = [];
    replies = {};
    vi.stubGlobal('fetch', async (request: Request) => {
      const url = new URL(request.url);
      const rawBody = request.method === 'GET' ? null : await request.clone().text();
      const call: Call = {
        method: request.method,
        path: url.pathname,
        authorization: request.headers.get('Authorization'),
        body: rawBody ? JSON.parse(rawBody) : undefined,
        signal: request.signal,
      };
      calls.push(call);
      const handler = replies[`${call.method} ${call.path}`];
      return handler ? handler(call) : Response.json({}, { status: 404 });
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    client.clear();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('saved card reader storage', () => {
    it('reads, writes and clears pos_card_reader_id in localStorage', () => {
      expect(readSavedCardReader()).toBeNull();
      saveCardReader('tmr_001');
      expect(localStorage.getItem('pos_card_reader_id')).toBe('tmr_001');
      expect(readSavedCardReader()).toBe('tmr_001');
      clearSavedCardReader();
      expect(readSavedCardReader()).toBeNull();
    });

    it('treats an empty stored value as null', () => {
      localStorage.setItem('pos_card_reader_id', '');
      expect(readSavedCardReader()).toBeNull();
    });

    it('guards against restricted storage errors', () => {
      const originalStorage = globalThis.localStorage;
      vi.stubGlobal('localStorage', {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
        removeItem: () => {
          throw new Error('blocked');
        },
      });
      try {
        expect(readSavedCardReader()).toBeNull();
        expect(() => saveCardReader('tmr_001')).not.toThrow();
        expect(() => clearSavedCardReader()).not.toThrow();
      } finally {
        vi.stubGlobal('localStorage', originalStorage);
      }
    });
  });

  describe('useCardReaders', () => {
    it('fetches readers with the till token and staleTime 0 when enabled', async () => {
      replies['GET /terminal-payments/terminals'] = () => Response.json([readerA, readerB]);
      const hook = await mount(useCardReaders, true);

      expect(hook.current.readers).toEqual([readerA, readerB]);
      expect(hook.current.isLoading).toBe(false);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({
        method: 'GET',
        path: '/terminal-payments/terminals',
        authorization: 'Bearer till-token',
      });

      const query = client.getQueryCache().find({ queryKey: ['card-readers'] });
      expect(query?.observers[0]?.options.staleTime).toBe(0);
    });

    it('does not fetch when disabled and returns empty readers', async () => {
      replies['GET /terminal-payments/terminals'] = () => Response.json([readerA]);
      const hook = await mount(useCardReaders, false);

      expect(calls).toEqual([]);
      expect(hook.current.readers).toEqual([]);
      expect(hook.current.isLoading).toBe(false);
    });

    it('returns empty readers cleanly on 404 when Stripe is disabled', async () => {
      replies['GET /terminal-payments/terminals'] = () => Response.json({}, { status: 404 });
      const hook = await mount(useCardReaders, true);

      expect(hook.current.readers).toEqual([]);
      expect(hook.current.isLoading).toBe(false);
      const query = client.getQueryCache().find({ queryKey: ['card-readers'] });
      expect(query?.state.status).toBe('success');
    });

    it('returns empty readers without retrying on server errors and reloads on refetch', async () => {
      replies['GET /terminal-payments/terminals'] = () => Response.json({}, { status: 500 });
      const hook = await mount(useCardReaders, true);

      expect(hook.current.readers).toEqual([]);
      expect(calls).toHaveLength(1);

      replies['GET /terminal-payments/terminals'] = () => Response.json([readerA]);
      act(() => hook.current.refetch());
      await advance();

      expect(hook.current.readers).toEqual([readerA]);
      expect(calls).toHaveLength(2);
    });

    it('keeps asking after a failure until the readers are loaded', async () => {
      replies['GET /terminal-payments/terminals'] = () => Response.json({}, { status: 500 });
      const hook = await mount(useCardReaders, true);
      expect(hook.current.readers).toEqual([]);

      replies['GET /terminal-payments/terminals'] = () => Response.json([readerA]);
      await advance(10_100);
      expect(hook.current.readers).toEqual([readerA]);

      await advance(60_000);
      expect(calls).toHaveLength(2);
    });

    it('keeps the loaded readers when a later load fails', async () => {
      replies['GET /terminal-payments/terminals'] = () => Response.json([readerA]);
      const hook = await mount(useCardReaders, true);

      replies['GET /terminal-payments/terminals'] = () => Response.json({}, { status: 500 });
      act(() => hook.current.refetch());
      await advance();
      expect(calls).toHaveLength(2);
      expect(hook.current.readers).toEqual([readerA]);
    });

    it('clears visible readers when disabled after loading', async () => {
      replies['GET /terminal-payments/terminals'] = () => Response.json([readerA]);
      const hook = await mount(useCardReaders, true);
      expect(hook.current.readers).toEqual([readerA]);

      await hook.rerender(false);
      expect(hook.current.readers).toEqual([]);
    });
  });

  describe('useTerminalPaymentActions', () => {
    it('creates a terminal payment with the till token', async () => {
      const payment = makePayment(42, 'created');
      replies['POST /terminal-payments'] = () => Response.json(payment, { status: 201 });
      const hook = await mount(() => useTerminalPaymentActions(), null);

      const outcome = await hook.current.create(transactionRequest);
      expect(outcome).toEqual({ kind: 'created', payment });
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({
        method: 'POST',
        path: '/terminal-payments',
        authorization: 'Bearer till-token',
        body: { transaction: transactionRequest },
      });
    });

    it.each([
      [403, 'NOT_POS_CASHIER', 'not-cashier'],
      [403, 'TOS_NOT_ACCEPTED', 'terms'],
      [403, 'POS_REQUIRES_AUTHENTICATION', 'sign-in'],
      [403, undefined, 'sign-in'],
      [401, undefined, 'sign-in'],
      [400, 'INVALID_TERMINAL_PAYMENT', 'invalid'],
      [400, 'UNSUPPORTED_USER_TYPE', 'invalid'],
      [400, undefined, 'invalid'],
      [503, 'MAINTENANCE_MODE', 'maintenance'],
      [503, undefined, 'maintenance'],
    ])('maps create refusal %i %s to %s', async (status, code, reason) => {
      replies['POST /terminal-payments'] = () =>
        Response.json(code ? { code } : {}, { status });
      const hook = await mount(() => useTerminalPaymentActions(), null);

      const outcome = await hook.current.create(transactionRequest);
      expect(outcome).toEqual({ kind: 'refused', reason });
    });

    it('maps unexpected create errors to failed', async () => {
      replies['POST /terminal-payments'] = () => Response.json({}, { status: 500 });
      const hook = await mount(() => useTerminalPaymentActions(), null);

      expect(await hook.current.create(transactionRequest)).toEqual({ kind: 'failed' });

      replies['POST /terminal-payments'] = () => Promise.reject(new TypeError('network down'));
      expect(await hook.current.create(transactionRequest)).toEqual({ kind: 'failed' });
    });

    it('starts a terminal payment and handles 204 No Content', async () => {
      replies['POST /terminal-payments/42/start'] = () => new Response(null, { status: 204 });
      const hook = await mount(() => useTerminalPaymentActions(), null);

      const outcome = await hook.current.start(42, 'tmr_001');
      expect(outcome).toEqual({ kind: 'started' });
      expect(calls[0]).toMatchObject({
        method: 'POST',
        path: '/terminal-payments/42/start',
        authorization: 'Bearer till-token',
        body: { stripeTerminalId: 'tmr_001' },
      });
    });

    it.each([
      [409, 'TERMINAL_UNAVAILABLE', 'unavailable'],
      [404, 'TERMINAL_NOT_FOUND', 'not-found'],
      [404, 'TERMINAL_PAYMENT_NOT_FOUND', 'not-found'],
      [409, 'TERMINAL_PAYMENT_ALREADY_PAID', 'already-paid'],
      [409, 'TERMINAL_PAYMENT_CANCELLED', 'cancelled'],
      [404, undefined, 'failed'],
      [409, 'OTHER', 'failed'],
      [500, 'INTERNAL_SERVER_ERROR', 'failed'],
    ])('maps start error %i %s to %s', async (status, code, kind) => {
      replies['POST /terminal-payments/42/start'] = () =>
        Response.json(code ? { code } : {}, { status });
      const hook = await mount(() => useTerminalPaymentActions(), null);

      expect(await hook.current.start(42, 'tmr_001')).toEqual({ kind });
    });

    it('cancels a terminal payment and treats every cancel failure identically', async () => {
      const payment = makePayment(42, 'cancelled');
      replies['POST /terminal-payments/42/cancel'] = () => Response.json(payment, { status: 200 });
      const hook = await mount(() => useTerminalPaymentActions(), null);

      expect(await hook.current.cancel(42)).toEqual({ kind: 'cancelled', payment });
      expect(calls[0]).toMatchObject({
        method: 'POST',
        path: '/terminal-payments/42/cancel',
        authorization: 'Bearer till-token',
      });

      replies['POST /terminal-payments/42/cancel'] = () =>
        Response.json({ code: 'TERMINAL_PAYMENT_NOT_CANCELLABLE' }, { status: 409 });
      expect(await hook.current.cancel(42)).toEqual({ kind: 'failed' });

      replies['POST /terminal-payments/42/cancel'] = () => Response.json({}, { status: 500 });
      expect(await hook.current.cancel(42)).toEqual({ kind: 'failed' });

      replies['POST /terminal-payments/42/cancel'] = () =>
        Promise.reject(new TypeError('network down'));
      expect(await hook.current.cancel(42)).toEqual({ kind: 'failed' });
    });

    it('gives up on a request without an answer after 15 seconds', async () => {
      const silence = ({ signal }: Call) =>
        new Promise<Response>((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason)),
        );
      replies['POST /terminal-payments'] = silence;
      replies['POST /terminal-payments/42/start'] = silence;
      replies['POST /terminal-payments/42/cancel'] = silence;
      replies['GET /terminal-payments/42'] = silence;
      const hook = await mount(() => useTerminalPaymentActions(), null);

      const settled = vi.fn();
      void hook.current.create(transactionRequest).then(settled);
      void hook.current.start(42, 'tmr_001').then(settled);
      void hook.current.cancel(42).then(settled);
      void hook.current.get(42).then(settled);

      await advance(14_999);
      expect(settled).not.toHaveBeenCalled();
      await advance(1);
      expect(settled.mock.calls).toEqual([
        [{ kind: 'failed' }],
        [{ kind: 'failed' }],
        [{ kind: 'failed' }],
        [null],
      ]);
    });

    it('fetches a single terminal payment or returns null on error', async () => {
      const payment = makePayment(42, 'paid');
      replies['GET /terminal-payments/42'] = () => Response.json(payment, { status: 200 });
      const hook = await mount(() => useTerminalPaymentActions(), null);

      expect(await hook.current.get(42)).toEqual(payment);
      expect(calls[0]).toMatchObject({
        method: 'GET',
        path: '/terminal-payments/42',
        authorization: 'Bearer till-token',
      });

      replies['GET /terminal-payments/42'] = () => Response.json({}, { status: 404 });
      expect(await hook.current.get(42)).toBeNull();
    });
  });

  describe('useTerminalPaymentUpdates', () => {
    interface UpdatesProps {
      paymentId: number | null;
      onUpdate: (payment: TerminalPaymentResponse) => void;
    }

    const useUpdates = ({ paymentId, onUpdate }: UpdatesProps) =>
      useTerminalPaymentUpdates(paymentId, onUpdate);

    it('does nothing when paymentId is null', async () => {
      const onUpdate = vi.fn();
      const hook = await mount(useUpdates, { paymentId: null, onUpdate });

      expect(hook.current).toEqual({ status: 'joining', joins: 0 });
      expect(fakes.sockets).toEqual([]);
      await advance(20_000);
      expect(calls).toEqual([]);
      expect(onUpdate).not.toHaveBeenCalled();
    });

    it('subscribes to live updates, fetches on join and reconnect, and polls every 5 seconds', async () => {
      const onUpdate = vi.fn();
      const processing = makePayment(42, 'processing');
      const declined = makePayment(42, 'declined');
      const paid = makePayment(42, 'paid');
      replies['GET /terminal-payments/42'] = () => Response.json(processing);

      const hook = await mount(useUpdates, { paymentId: 42, onUpdate });
      expect(hook.current).toEqual({ status: 'joining', joins: 0 });
      expect(calls).toEqual([]);

      await advance(5_000);
      expect(calls).toHaveLength(1);
      expect(onUpdate).toHaveBeenCalledTimes(1);
      expect(onUpdate).toHaveBeenLastCalledWith(processing);

      await join();
      expect(hook.current).toEqual({ status: 'live', joins: 1 });
      expect(fakes.latest().rooms('subscribe')).toEqual(['terminal_payment:42:updates']);
      expect(calls).toHaveLength(2);
      expect(onUpdate).toHaveBeenCalledTimes(2);

      act(() => fakes.latest().receive('terminal_payment:updated', declined));
      await advance();
      expect(onUpdate).toHaveBeenCalledTimes(3);
      expect(onUpdate).toHaveBeenLastCalledWith(declined);

      replies['GET /terminal-payments/42'] = () => Response.json(paid);
      await advance(4_999);
      expect(calls).toHaveLength(2);
      await advance(1);
      expect(calls).toHaveLength(3);
      expect(onUpdate).toHaveBeenLastCalledWith(paid);

      act(() => fakes.latest().receive('disconnect'));
      await advance();
      expect(hook.current.status).toBe('lost');

      await join();
      expect(hook.current).toEqual({ status: 'live', joins: 2 });
      expect(calls).toHaveLength(4);
    });

    it('uses the latest inline onUpdate callback without resubscribing', async () => {
      const first = vi.fn();
      const second = vi.fn();
      const payment = makePayment(42, 'processing');
      replies['GET /terminal-payments/42'] = () => Response.json(payment);

      const hook = await mount(useUpdates, { paymentId: 42, onUpdate: first });
      await join();
      expect(first).toHaveBeenCalledTimes(1);
      expect(fakes.latest().rooms('subscribe')).toEqual(['terminal_payment:42:updates']);

      await hook.rerender({ paymentId: 42, onUpdate: second });
      expect(fakes.latest().rooms('subscribe')).toEqual(['terminal_payment:42:updates']);
      expect(calls).toHaveLength(1);

      act(() => fakes.latest().receive('terminal_payment:updated', payment));
      await advance();
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledExactlyOnceWith(payment);
    });

    it('ignores poll errors and keeps polling', async () => {
      const onUpdate = vi.fn();
      const paid = makePayment(42, 'paid');
      replies['GET /terminal-payments/42'] = () => Response.json({}, { status: 500 });

      await mount(useUpdates, { paymentId: 42, onUpdate });
      await advance(5_000);
      expect(calls).toHaveLength(1);
      expect(onUpdate).not.toHaveBeenCalled();

      replies['GET /terminal-payments/42'] = () => Response.json(paid);
      await advance(5_000);
      expect(calls).toHaveLength(2);
      expect(onUpdate).toHaveBeenCalledExactlyOnceWith(paid);
    });

    it('aborts in-flight poll requests and stops polling when paymentId becomes null', async () => {
      const onUpdate = vi.fn();
      let resolveSlow!: (response: Response) => void;
      replies['GET /terminal-payments/42'] = () =>
        new Promise((resolve) => {
          resolveSlow = resolve;
        });

      const hook = await mount(useUpdates, { paymentId: 42, onUpdate });
      await join();
      expect(calls).toHaveLength(1);
      expect(calls[0]!.signal.aborted).toBe(false);

      await hook.rerender({ paymentId: null, onUpdate });
      expect(calls[0]!.signal.aborted).toBe(true);
      expect(fakes.latest().rooms('unsubscribe')).toEqual(['terminal_payment:42:updates']);

      resolveSlow(Response.json(makePayment(42, 'paid')));
      await advance(20_000);
      expect(calls).toHaveLength(1);
      expect(onUpdate).not.toHaveBeenCalled();
    });
  });
});
