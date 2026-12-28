// @vitest-environment happy-dom
import { focusManager, onlineManager, QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configureApiClient,
  createSudososQueryClient,
  tillUserKey,
  useQuickBuy,
  type TillPerson,
} from '../index';

const mila = { token: 'mila-token', user: { id: 2 } } as TillPerson;
const quickBuy = { personal: true, spots: [{ spot: 0, containerId: 1, productId: 10 }] };

describe('useQuickBuy', () => {
  let root: Root;
  let client: QueryClient;
  let hook: ReturnType<typeof useQuickBuy>;
  let requests: Request[];
  let answer: () => Response;

  async function show(person: TillPerson | null) {
    function Probe() {
      hook = useQuickBuy({ posId: 5, person });
      return null;
    }
    act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>,
      );
    });
    await wait();
  }
  const wait = (milliseconds = 0) => act(() => vi.advanceTimersByTimeAsync(milliseconds));

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers();
    configureApiClient({ baseUrl: 'http://api.test', tokenKey: 'pos_jwt_token' });
    client = createSudososQueryClient();
    root = createRoot(document.createElement('div'));
    requests = [];
    answer = () => Response.json(quickBuy);
    vi.stubGlobal('fetch', async (request: Request) => {
      requests.push(request);
      return answer();
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    client.clear();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('asks for the dock of this till with the token of the member', async () => {
    await show(mila);
    expect(hook).toEqual({ quickBuy, failed: false });
    const url = new URL(requests[0]!.url);
    expect(url.pathname + url.search).toBe('/users/2/quick-buy?pointOfSaleId=5');
    expect(requests[0]!.headers.get('Authorization')).toBe('Bearer mila-token');
  });

  it('asks for nothing while nobody is signed in', async () => {
    await show(null);
    expect(requests).toHaveLength(0);
    expect(hook).toEqual({ quickBuy: undefined, failed: false });
  });

  it('stays the same during a visit and loads again after the till locked', async () => {
    await show(mila);
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    });
    await wait(60 * 60 * 1000);
    await show(mila);
    expect(requests).toHaveLength(1);

    await show(null);
    client.removeQueries({ queryKey: tillUserKey(2) });
    await show(mila);
    expect(requests).toHaveLength(2);
  });

  it('says when it failed', async () => {
    answer = () => Response.json({}, { status: 403 });
    await show(mila);
    expect(hook).toEqual({ quickBuy: undefined, failed: true });
    expect(requests).toHaveLength(1);
  });
});
