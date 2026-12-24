import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import type { TransferSummaryResponse } from '../generated/types.gen';
import { createSudososQueryClient } from '../query-client';
import { CREDITED_TRANSFER_CATEGORIES, DEBITED_TRANSFER_CATEGORIES } from '../transfer-categories';
import {
  financialOverviewOptions,
  sellerPayoutsByOrganOptions,
  stripePaymentsOptions,
  stripeTotalsOptions,
  summaryChangeCents,
} from './financial-overview';

interface SeededTransfer {
  id: number;
  at: string;
  cents: number;
  category: string;
  organ?: { id: number; firstName: string; lastName: string };
  reversedAt?: string;
}

const PERIOD = { fromDate: '2024-09-30T22:00:00.001Z', tillDate: '2024-10-31T23:00:00.001Z' };
const BAC = { id: 1, firstName: 'BAC', lastName: '' };
const CIE = { id: 2, firstName: 'Cie', lastName: '' };

const LEDGER: SeededTransfer[] = [
  { id: 1, at: '2024-09-28T10:00:00.000Z', cents: 5000, category: 'deposit' },
  { id: 2, at: '2024-09-30T10:00:00.000Z', cents: 1500, category: 'deposit' },
  { id: 3, at: '2024-10-10T10:00:00.000Z', cents: 3000, category: 'deposit' },
  { id: 4, at: '2024-10-15T10:00:00.000Z', cents: 600, category: 'terminalPayment' },
  { id: 5, at: '2024-10-20T10:00:00.000Z', cents: 4275, category: 'paymentRequest' },
  { id: 6, at: '2024-10-31T10:00:00.000Z', cents: 2000, category: 'deposit' },
  { id: 7, at: '2024-10-31T23:00:00.000Z', cents: 9700, category: 'sellerPayout', organ: BAC, reversedAt: '2024-11-05T10:00:00.000Z' },
  { id: 8, at: '2024-10-31T23:00:00.000Z', cents: 9700, category: 'sellerPayout', organ: BAC },
  { id: 9, at: '2024-10-31T23:00:00.000Z', cents: 400, category: 'sellerPayout', organ: CIE },
];

const DEFINITIONS = [...CREDITED_TRANSFER_CATEGORIES, ...DEBITED_TRANSFER_CATEGORIES];
const CREDITED = new Set<string>(CREDITED_TRANSFER_CATEGORIES.map(({ category }) => category));

function euro(amount: number) {
  return { amount, currency: 'EUR', precision: 2 };
}

let ledger: SeededTransfer[];
let calls: URL[];
let onRequest: (url: URL) => Response | undefined;

function transfersMatching(params: URLSearchParams, category = params.get('category')) {
  const from = Date.parse(params.get('fromDate')!);
  const till = Date.parse(params.get('tillDate')!);
  return ledger.filter(
    (transfer) =>
      (category === null || transfer.category === category) &&
      Date.parse(transfer.at) >= from &&
      Date.parse(transfer.at) < till,
  );
}

function aggregate(transfers: readonly SeededTransfer[]) {
  return { count: transfers.length, total: euro(transfers.reduce((sum, { cents }) => sum + cents, 0)) };
}

function answer(url: URL): Response {
  const { pathname, searchParams } = url;
  if (pathname === '/balances/summary') {
    const cents = ledger
      .filter(({ at }) => Date.parse(at) <= Date.parse(searchParams.get('date')!))
      .reduce((sum, transfer) => sum + (CREDITED.has(transfer.category) ? transfer.cents : -transfer.cents), 0);
    return Response.json({
      date: searchParams.get('date'),
      totalPositive: euro(cents + 100),
      totalNegative: euro(-100),
      userTypeBalances: [],
    });
  }
  if (pathname === '/transfers/aggregate') return Response.json(aggregate(transfersMatching(searchParams)));
  if (pathname === '/transfers/summary') {
    return Response.json(
      Object.fromEntries([
        ['total', aggregate(transfersMatching(searchParams))],
        ...DEFINITIONS.map(({ category, summaryKey }) => [
          summaryKey,
          aggregate(transfersMatching(searchParams, category)),
        ]),
      ]),
    );
  }
  const matching = transfersMatching(searchParams).reverse();
  const skip = Number(searchParams.get('skip'));
  return Response.json({
    _pagination: { take: 2, skip, count: matching.length },
    records: matching.slice(skip, skip + 2).map((transfer) => ({
      id: transfer.id,
      createdAt: transfer.at,
      description: '',
      amountInclVat: euro(transfer.cents),
      from: transfer.organ,
      sellerPayout: transfer.organ
        ? { id: transfer.id + 100, reversedAt: transfer.reversedAt ?? null }
        : undefined,
    })),
  });
}

function paths(path: string): URLSearchParams[] {
  return calls.filter((url) => url.pathname === path).map((url) => url.searchParams);
}

beforeEach(() => {
  configureApiClient({ baseUrl: 'http://api.test' });
  ledger = [...LEDGER];
  calls = [];
  onRequest = () => undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      calls.push(url);
      return onRequest(url) ?? answer(url);
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('financialOverviewOptions', () => {
  it('reads the change and both balances with closed accounts for a finished period', async () => {
    const overview = await createSudososQueryClient().fetchQuery(financialOverviewOptions(PERIOD));
    expect(overview.openingCents).toBe(6500);
    expect(overview.closingCents - overview.openingCents).toBe(summaryChangeCents(overview.summary));
    expect(overview).toMatchObject({ runningUntil: undefined, stripe: undefined });
    expect(paths('/transfers/summary').map(String)).toEqual([new URLSearchParams(PERIOD).toString()]);
    expect(paths('/balances/summary').map((params) => [params.get('date'), params.get('includeDeleted')])).toEqual([
      ['2024-09-30T22:00:00.000Z', 'true'],
      ['2024-10-31T23:00:00.000Z', 'true'],
    ]);
    expect(calls).toHaveLength(3);
  });

  it('counts a transfer on the opening edge once and leaves the closing edge for next month', async () => {
    ledger.push(
      { id: 10, at: PERIOD.fromDate, cents: 100, category: 'deposit' },
      { id: 11, at: PERIOD.tillDate, cents: 250, category: 'deposit' },
    );
    const overview = await createSudososQueryClient().fetchQuery(financialOverviewOptions(PERIOD));
    expect(overview.openingCents).toBe(6500);
    expect(overview.closingCents - overview.openingCents).toBe(summaryChangeCents(overview.summary));
  });

  it('corrects both balances when Stripe pays out later than SudoSOS records', async () => {
    const stripe = { fromDate: '2024-09-30T09:59:59.999Z', tillDate: '2024-10-20T10:00:01.000Z' };
    const overview = await createSudososQueryClient().fetchQuery(
      financialOverviewOptions({ ...PERIOD, stripe }),
    );
    expect(overview.stripe).toEqual({
      totals: {
        count: 4,
        amountCents: 9375,
        byCategory: { deposit: 4500, terminalPayment: 600, paymentRequest: 4275 },
      },
      openingCorrectionCents: -1500,
      closingCorrectionCents: -2000,
    });
  });

  it('adds payments to both balances when the Stripe period starts and ends later', async () => {
    const stripe = { fromDate: '2024-10-15T09:59:59.999Z', tillDate: '2024-11-02T10:00:01.000Z' };
    ledger.push({ id: 10, at: '2024-11-02T10:00:00.000Z', cents: 700, category: 'deposit' });
    const overview = await createSudososQueryClient().fetchQuery(
      financialOverviewOptions({ ...PERIOD, stripe }),
    );
    expect(overview.stripe).toMatchObject({ openingCorrectionCents: 3000, closingCorrectionCents: 700 });
  });

  it('asks for no correction where the Stripe period and the period share an edge', async () => {
    const overview = await createSudososQueryClient().fetchQuery(
      financialOverviewOptions({ ...PERIOD, stripe: PERIOD }),
    );
    expect(overview.stripe).toMatchObject({ openingCorrectionCents: 0, closingCorrectionCents: 0 });
    expect(paths('/transfers/aggregate')).toHaveLength(3);
  });

  it('ends a running period at one moment for the transfers and the balance', async () => {
    vi.useFakeTimers({ now: Date.parse('2024-10-16T12:00:00.000Z'), toFake: ['Date'] });
    const overview = await createSudososQueryClient().fetchQuery(financialOverviewOptions(PERIOD));
    expect(overview.runningUntil).toBe('2024-10-16T12:00:00.000Z');
    expect(paths('/transfers/summary')[0]!.get('tillDate')).toBe('2024-10-16T12:00:00.000Z');
    expect(paths('/balances/summary')[1]!.get('date')).toBe('2024-10-16T11:59:59.999Z');
  });

  it('loads a running period once more when a transfer was posted in between', async () => {
    vi.useFakeTimers({ now: Date.parse('2024-10-16T12:00:00.000Z'), toFake: ['Date'] });
    const late = { id: 10, at: '2024-10-16T11:59:59.000Z', cents: 250, category: 'deposit' };
    onRequest = (url) => {
      const response = answer(url);
      if (url.pathname === '/transfers/summary' && !ledger.some(({ id }) => id === 10)) ledger.push(late);
      return response;
    };
    const overview = await createSudososQueryClient().fetchQuery(financialOverviewOptions(PERIOD));
    expect(paths('/transfers/summary')).toHaveLength(2);
    expect(overview.openingCents + summaryChangeCents(overview.summary)).toBe(overview.closingCents);
  });

  it('loads a running period with a Stripe period once more when the correction catches a late payment', async () => {
    vi.useFakeTimers({ now: Date.parse('2024-10-16T12:00:00.000Z'), toFake: ['Date'] });
    const stripe = { fromDate: '2024-09-30T09:59:59.999Z', tillDate: '2024-10-15T10:00:01.000Z' };
    const late = { id: 10, at: '2024-10-16T11:59:59.000Z', cents: 250, category: 'deposit' };
    onRequest = (url) => {
      if (
        url.pathname === '/transfers/aggregate' &&
        url.searchParams.get('fromDate') === stripe.tillDate &&
        !ledger.some(({ id }) => id === 10)
      ) {
        ledger.push(late);
      }
      return undefined;
    };
    const overview = await createSudososQueryClient().fetchQuery(
      financialOverviewOptions({ ...PERIOD, stripe }),
    );
    expect(paths('/transfers/summary')).toHaveLength(2);
    expect(overview.stripe?.closingCorrectionCents).toBe(-250);
  });

  it('keeps a real difference of a finished period instead of asking again', async () => {
    onRequest = (url) =>
      url.searchParams.get('date') === '2024-10-31T23:00:00.000Z'
        ? Response.json({ totalPositive: euro(1), totalNegative: euro(0), userTypeBalances: [] })
        : undefined;
    const overview = await createSudososQueryClient().fetchQuery(financialOverviewOptions(PERIOD));
    expect(overview.closingCents).toBe(1);
    expect(calls).toHaveLength(3);
  });
});

describe('transfers behind the overview', () => {
  it('adds up seller payouts per organ over all pages and keeps reversals apart', async () => {
    const totals = await createSudososQueryClient().fetchQuery(sellerPayoutsByOrganOptions(PERIOD));
    expect(totals).toEqual([
      {
        organ: BAC,
        amountCents: 19400,
        reversals: [{ payoutId: 107, amountCents: 9700, reversedAt: '2024-11-05T10:00:00.000Z' }],
      },
      { organ: CIE, amountCents: 400, reversals: [] },
    ]);
    expect(paths('/transfers')).toHaveLength(2);
  });

  it('merges the three Stripe categories, oldest first', async () => {
    const payments = await createSudososQueryClient().fetchQuery(stripePaymentsOptions(PERIOD));
    expect(payments.map(({ id }) => id)).toEqual([3, 4, 5, 6]);
  });

  it('never serves cached money', () => {
    for (const options of [
      financialOverviewOptions(PERIOD),
      sellerPayoutsByOrganOptions(PERIOD),
      stripePaymentsOptions(PERIOD),
      stripeTotalsOptions(PERIOD),
    ]) {
      expect(options).toMatchObject({ staleTime: 0, retry: false });
    }
  });

  it('counts between-account transfers in no category', () => {
    const none = aggregate([]);
    const summary = Object.fromEntries([
      ['total', { count: 1, total: euro(400) }],
      ...DEFINITIONS.map(({ summaryKey }) => [summaryKey, none]),
    ]) as unknown as TransferSummaryResponse;
    expect(summaryChangeCents(summary)).toBe(0);
  });
});
