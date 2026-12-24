// @vitest-environment happy-dom
import { onlineManager, QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionResponse } from '../generated/types.gen';
import {
  configureApiClient,
  createSudososQueryClient,
  onInvalidToken,
  useRecordSale,
  type SaleAttempt,
  type SaleOutcome,
  type TillPerson,
} from '../index';
import { posSaleOf } from './pos-sales.pure';

const alice = { token: 'alice-token', user: { id: 7 } } as TillPerson;

const euros = (amount: number) => ({ amount, precision: 2, currency: 'EUR' });

const attempt: SaleAttempt = {
  key: 'order-1',
  request: {
    from: 1,
    createdBy: 7,
    pointOfSale: { id: 5, revision: 1 },
    subTransactions: [],
    totalPriceInclVat: euros(110),
  },
};

const saved = {
  id: 40,
  version: 1,
  createdAt: '2026-12-24T20:00:00.000Z',
  from: { id: 1, firstName: 'Elias', lastName: 'de Wit' },
  createdBy: { id: 7, firstName: 'Alice', lastName: 'Kok' },
  subTransactions: [{ subTransactionRows: [{ product: { name: 'Cola Zero' }, amount: 1 }] }],
  totalPriceInclVat: euros(110),
} as unknown as TransactionResponse;

interface Call {
  method: string;
  path: string;
  key: string | null;
  authorization: string | null;
  body: unknown;
}

type Reply = (signal: AbortSignal) => Response | Promise<Response>;

const json = { 'Content-Type': 'application/json' };

const answer = (status: number, code?: string): Reply => () =>
  Response.json(code ? { code } : {}, { status });

const silence: Reply = (signal) =>
  new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

const cutOff =
  (status: number): Reply =>
  (signal) =>
    new Response(
      new ReadableStream({
        start(controller) {
          signal.addEventListener('abort', () => controller.error(signal.reason));
        },
      }),
      { status, headers: json },
    );

const dropped =
  (status: number): Reply =>
  () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.error(new TypeError('terminated'));
        },
      }),
      { status, headers: json },
    );

describe('recording a sale', () => {
  let root: Root;
  let client: QueryClient;
  let calls: Call[];
  let reply: Reply;
  let record: ReturnType<typeof useRecordSale>;

  async function advance(milliseconds = 0) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(milliseconds);
    });
  }

  async function send() {
    const sent: { outcome?: SaleOutcome } = {};
    act(() => {
      void record(attempt, alice).then((outcome) => {
        sent.outcome = outcome;
      });
    });
    await advance(50);
    return sent;
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers();
    localStorage.clear();
    localStorage.setItem(
      'pos_jwt_token',
      JSON.stringify({ token: 'till-token', expires: '4102444800' }),
    );
    configureApiClient({ baseUrl: 'http://api.test', tokenKey: 'pos_jwt_token' });
    client = createSudososQueryClient();
    calls = [];
    reply = () => Response.json(saved, { status: 201 });
    vi.stubGlobal('fetch', async (request: Request) => {
      calls.push({
        method: request.method,
        path: new URL(request.url).pathname,
        key: request.headers.get('Idempotency-Key'),
        authorization: request.headers.get('Authorization'),
        body: await request.clone().json(),
      });
      return reply(request.signal);
    });
    function Probe() {
      record = useRecordSale();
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
    client.clear();
    localStorage.clear();
    onlineManager.setOnline(true);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sends the order once with its key and the token of the person', async () => {
    const sent = await send();
    expect(sent.outcome).toEqual({ kind: 'recorded', sale: posSaleOf(saved) });
    expect(calls).toEqual([
      {
        method: 'POST',
        path: '/transactions',
        key: 'order-1',
        authorization: 'Bearer alice-token',
        body: attempt.request,
      },
    ]);
  });

  it.each([
    [409, 'INSUFFICIENT_BALANCE', 'insufficient-balance'],
    [403, 'NOT_POS_CASHIER', 'not-cashier'],
    [403, 'TOS_NOT_ACCEPTED', 'terms'],
    [400, 'INVALID_TRANSACTION', 'invalid'],
    [400, 'VALIDATION_ERROR', 'invalid'],
    [409, 'IDEMPOTENCY_KEY_REUSED', 'invalid'],
    [404, 'NOT_FOUND', 'invalid'],
    [413, 'PAYLOAD_TOO_LARGE', 'invalid'],
    [403, 'INVALID_POS_TOKEN', 'sign-in'],
    [403, 'POS_REQUIRES_AUTHENTICATION', 'sign-in'],
    [403, 'INSUFFICIENT_PERMISSIONS', 'sign-in'],
    [401, undefined, 'sign-in'],
    [503, 'MAINTENANCE_MODE', 'maintenance'],
    [409, 'TRANSACTION_DELETED', 'deleted'],
  ])('is refused on %i %s as %s', async (status, code, reason) => {
    reply = answer(status, code);
    const sent = await send();
    expect(sent.outcome).toEqual({ kind: 'refused', reason });
    expect(calls).toHaveLength(1);
  });

  it.each<[string, Reply]>([
    ['a failing network', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['500', answer(500, 'INTERNAL_SERVER_ERROR')],
    ['502', answer(502)],
    ['504', answer(504)],
    ['a 400 without a code', answer(400)],
    ['a 403 without a code', answer(403)],
    ['a 404 without a code', answer(404)],
    ['a 409 with a code that is not text', () => Response.json({ code: 20 }, { status: 409 })],
    [
      'a 404 page from a proxy',
      () => new Response('<h1>Not found</h1>', { status: 404, headers: { 'Content-Type': 'text/html' } }),
    ],
    ['a connection that drops inside a 409', dropped(409)],
    ['408', answer(408)],
    ['425', answer(425)],
    ['429', answer(429)],
    ['a 503 with another code', answer(503, 'OTHER')],
    ['a 503 without a code', answer(503)],
    [
      'a 503 page from a proxy',
      () => new Response('<h1>Unavailable</h1>', { status: 503, headers: { 'Content-Type': 'text/html' } }),
    ],
    ['an empty 503', () => new Response('', { status: 503 })],
    ['a saved sale that cannot be read', () => new Response('{"id":', { status: 201, headers: json })],
    ['a saved sale without content', () => new Response('', { status: 201 })],
  ])('has no answer after %s', async (_, given) => {
    reply = given;
    const sent = await send();
    await advance(60_000);
    expect(sent.outcome).toEqual({ kind: 'no-answer' });
    expect(calls).toHaveLength(1);
  });

  it.each<[string, Reply]>([
    ['nothing arrives', silence],
    ['a saved sale stops halfway', cutOff(201)],
    ['a refusal stops halfway', cutOff(409)],
    ['a rejected sign-in stops halfway', cutOff(401)],
  ])('gives up after 10 seconds when %s', async (_, given) => {
    reply = given;
    const sent = await send();
    await advance(9_900);
    expect(sent.outcome).toBeUndefined();
    await advance(100);
    expect(sent.outcome).toEqual({ kind: 'no-answer' });
    expect(calls).toHaveLength(1);
  });

  it('tries at once while the till thinks it is offline', async () => {
    onlineManager.setOnline(false);
    const sent = await send();
    expect(sent.outcome?.kind).toBe('recorded');
  });

  it('signs out the person whose token is rejected', async () => {
    const rejected: (string | null)[] = [];
    const stop = onInvalidToken((token) => rejected.push(token));
    reply = answer(401, 'INVALID_TOKEN');
    await send();
    stop();
    expect(rejected).toEqual(['alice-token']);
  });

  it.each<[string, Reply]>([
    ['a recorded sale', () => Response.json(saved, { status: 201 })],
    ['a refused sale', answer(409, 'INSUFFICIENT_BALANCE')],
    ['a sale without an answer', answer(502)],
  ])('keeps nothing about the person after %s', async (_, given) => {
    reply = given;
    await send();
    expect(client.getMutationCache().getAll()).toEqual([]);
    expect(JSON.stringify({ ...localStorage })).not.toContain('alice-token');
  });
});
