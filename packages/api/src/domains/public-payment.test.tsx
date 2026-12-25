// @vitest-environment happy-dom
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import { getPublicPaymentRequestQueryKey } from '../generated/@tanstack/react-query.gen';
import { createSudososQueryClient } from '../query-client';
import { isSessionScopedQuery } from '../session-queries';
import {
  PAYMENT_WATCH_MS,
  publicPaymentRequestOptions,
  usePublicPayment,
  useStartPublicPayment,
  type CheckoutState,
  type PublicCheckout,
} from './public-payment';

const UUID = '3f2b8c1e-9a4d-4c2b-8f6e-1a2b3c4d5e6f';
const KEY = getPublicPaymentRequestQueryKey({ path: { id: UUID } });

let status: string;
let fetches: string[];
let client: QueryClient;
let host: HTMLDivElement;
let root: Root;
type Hooks = ReturnType<typeof usePublicPayment> & { start: ReturnType<typeof useStartPublicPayment> };
let view: Hooks;

const read = vi.fn<() => Promise<CheckoutState>>();
const checkout = (attempt = 'first'): PublicCheckout => ({ attempt, read });

function Probe({ current, onRender }: { current?: PublicCheckout; onRender: (hooks: Hooks) => void }) {
  onRender({ ...usePublicPayment(UUID, current), start: useStartPublicPayment(UUID) });
  return null;
}

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const render = async (current?: PublicCheckout) => {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe
          current={current}
          onRender={(hooks) => {
            view = hooks;
          }}
        />
      </QueryClientProvider>,
    ),
  );
  await wait(10);
};
const reads = () => fetches.filter((entry) => entry.startsWith('GET')).length;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  configureApiClient({ baseUrl: 'http://api.test' });
  status = 'PENDING';
  fetches = [];
  read.mockReset();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      fetches.push(`${request.method} ${new URL(request.url).pathname}`);
      if (request.method === 'POST') return Response.json({ clientSecret: 'pi_1_secret_1' });
      return Response.json({ uuid: UUID, status, expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
    }),
  );
  client = createSudososQueryClient();
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  client.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('reading a payment link', () => {
  it('is always fresh, is never retried and survives a change of session', () => {
    const options = publicPaymentRequestOptions(UUID);
    expect(options).toMatchObject({ staleTime: 0, retry: false });
    expect(isSessionScopedQuery(KEY)).toBe(false);
  });

  it('reads the request once while nobody has paid', async () => {
    await render();
    await wait(30_000);
    expect(fetches).toEqual([`GET /public/payment-requests/${UUID}`]);
    expect(view).toMatchObject({ checkoutState: undefined, isUnderway: false });
  });
});

describe('waiting for the money', () => {
  it('checks every two seconds until the request is paid, then stops', async () => {
    read.mockResolvedValue('succeeded');
    await render(checkout());
    expect(view).toMatchObject({ checkoutState: 'succeeded', isUnderway: true, isWatchOver: false });
    await wait(2_100);
    expect(reads()).toBe(2);
    status = 'PAID';
    await wait(2_100);
    expect(view.request.data?.status).toBe('PAID');
    expect(view.isUnderway).toBe(false);
    const settled = reads();
    await wait(20_000);
    expect(reads()).toBe(settled);
  });

  it('stops by itself after a minute and still checks once when asked', async () => {
    read.mockResolvedValue('processing');
    await render(checkout());
    await wait(PAYMENT_WATCH_MS + 100);
    expect(view).toMatchObject({ isUnderway: true, isWatchOver: true });
    const [requests, outcomes] = [reads(), read.mock.calls.length];
    await wait(20_000);
    expect([reads(), read.mock.calls.length]).toEqual([requests, outcomes]);
    await act(async () => void (await view.check()));
    expect([reads(), read.mock.calls.length]).toEqual([requests + 1, outcomes + 1]);
  });

  it('notices that a processing payment failed', async () => {
    read.mockResolvedValueOnce('processing').mockResolvedValue('open');
    await render(checkout());
    expect(view.isUnderway).toBe(true);
    await wait(2_100);
    expect(view).toMatchObject({ checkoutState: 'open', isUnderway: false });
  });

  it('waits a full minute again for a new attempt', async () => {
    read.mockResolvedValue('processing');
    await render(checkout());
    await wait(PAYMENT_WATCH_MS + 100);
    await render(checkout('second'));
    expect(view).toMatchObject({ isUnderway: true, isWatchOver: false });
  });

  it('does not wait for money on a cancelled request', async () => {
    status = 'CANCELLED';
    read.mockResolvedValue('succeeded');
    await render(checkout());
    expect(view.isUnderway).toBe(false);
  });

  it('lets a late payment win from an expired request', async () => {
    status = 'EXPIRED';
    read.mockResolvedValue('succeeded');
    await render(checkout());
    expect(view.isUnderway).toBe(true);
  });

  it('says so when Stripe cannot be asked', async () => {
    read.mockRejectedValue(new Error('blocked'));
    await render(checkout());
    expect(view).toMatchObject({ isCheckFailed: true, isUnderway: false });
    expect(read).toHaveBeenCalledOnce();
  });
});

describe('starting a payment', () => {
  it('posts once and reads the request again', async () => {
    await render();
    await act(async () => {
      expect(await view.start.mutateAsync({ path: { id: UUID } })).toMatchObject({ clientSecret: 'pi_1_secret_1' });
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(fetches).toEqual([
      `GET /public/payment-requests/${UUID}`,
      `POST /public/payment-requests/${UUID}/start`,
      `GET /public/payment-requests/${UUID}`,
    ]);
  });
});
