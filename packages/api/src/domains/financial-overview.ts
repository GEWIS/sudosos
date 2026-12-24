import { useQuery } from '@tanstack/react-query';
import { fetchAllPages } from '../fetch-all-pages';
import {
  calculateTotalBalances,
  getAllTransfers,
  getTransferAggregate,
  getTransferSummary,
} from '../generated/sdk.gen';
import type { TransferResponse, TransferSummaryResponse } from '../generated/types.gen';
import {
  CREDITED_TRANSFER_CATEGORIES,
  DEBITED_TRANSFER_CATEGORIES,
  type TransferCategory,
  type TransferCategoryDefinition,
} from '../transfer-categories';

export const STRIPE_TRANSFER_CATEGORIES = [
  'deposit',
  'terminalPayment',
  'paymentRequest',
] as const satisfies readonly TransferCategory[];

export type StripeTransferCategory = (typeof STRIPE_TRANSFER_CATEGORIES)[number];

export interface TransferWindow {
  fromDate: string;
  tillDate: string;
}

export interface StripeTotals {
  count: number;
  amountCents: number;
  byCategory: Record<StripeTransferCategory, number>;
}

export interface FinancialOverviewParams extends TransferWindow {
  stripe?: TransferWindow;
}

export interface FinancialOverview {
  runningUntil?: string;
  summary: TransferSummaryResponse;
  openingCents: number;
  closingCents: number;
  stripe?: {
    totals: StripeTotals;
    openingCorrectionCents: number;
    closingCorrectionCents: number;
  };
}

export interface SellerPayoutTotal {
  organ: { id: number; firstName: string; lastName: string };
  amountCents: number;
  reversals: { payoutId: number; amountCents: number; reversedAt: string }[];
}

const ZERO_BY_CATEGORY = { deposit: 0, terminalPayment: 0, paymentRequest: 0 } as const;

async function fetchBalanceBefore(edge: string, signal: AbortSignal): Promise<number> {
  const date = new Date(Date.parse(edge) - 1).toISOString();
  const { data } = await calculateTotalBalances({
    query: { date, includeDeleted: true },
    signal,
    throwOnError: true,
  });
  return data.totalPositive.amount + data.totalNegative.amount;
}

async function fetchStripeTotals(window: TransferWindow, signal: AbortSignal): Promise<StripeTotals> {
  const aggregates = await Promise.all(
    STRIPE_TRANSFER_CATEGORIES.map(async (category) => {
      const { data } = await getTransferAggregate({
        query: { ...window, category },
        signal,
        throwOnError: true,
      });
      return { category, count: data.count, amountCents: data.total.amount };
    }),
  );
  return aggregates.reduce<StripeTotals>(
    (totals, { category, count, amountCents }) => ({
      count: totals.count + count,
      amountCents: totals.amountCents + amountCents,
      byCategory: { ...totals.byCategory, [category]: amountCents },
    }),
    { count: 0, amountCents: 0, byCategory: { ...ZERO_BY_CATEGORY } },
  );
}

async function fetchStripeCorrection(
  stripeEdge: string,
  periodEdge: string,
  signal: AbortSignal,
): Promise<number> {
  const [stripeMs, periodMs] = [Date.parse(stripeEdge), Date.parse(periodEdge)];
  if (stripeMs === periodMs) return 0;
  const notInBooksYet = stripeMs < periodMs;
  const window = notInBooksYet
    ? { fromDate: stripeEdge, tillDate: periodEdge }
    : { fromDate: periodEdge, tillDate: stripeEdge };
  const { amountCents } = await fetchStripeTotals(window, signal);
  return notInBooksYet ? -amountCents : amountCents;
}

export function summaryChangeCents(summary: TransferSummaryResponse): number {
  const sum = (definitions: readonly TransferCategoryDefinition[]) =>
    definitions.reduce((total, { summaryKey }) => total + summary[summaryKey].total.amount, 0);
  return sum(CREDITED_TRANSFER_CATEGORIES) - sum(DEBITED_TRANSFER_CATEGORIES);
}

async function fetchOverviewOnce(
  { fromDate, tillDate, stripe }: FinancialOverviewParams,
  signal: AbortSignal,
): Promise<FinancialOverview> {
  const now = new Date().toISOString();
  const endsNow = Date.parse(tillDate) > Date.parse(now);
  const end = endsNow ? now : tillDate;
  const [summary, openingCents, closingCents, totals, openingCorrectionCents, closingCorrectionCents] =
    await Promise.all([
      getTransferSummary({ query: { fromDate, tillDate: end }, signal, throwOnError: true }),
      fetchBalanceBefore(fromDate, signal),
      fetchBalanceBefore(end, signal),
      stripe ? fetchStripeTotals(stripe, signal) : undefined,
      stripe ? fetchStripeCorrection(stripe.fromDate, fromDate, signal) : 0,
      stripe ? fetchStripeCorrection(stripe.tillDate, end, signal) : 0,
    ]);
  return {
    runningUntil: endsNow ? end : undefined,
    summary: summary.data,
    openingCents,
    closingCents,
    stripe: totals ? { totals, openingCorrectionCents, closingCorrectionCents } : undefined,
  };
}

function isExplained({ openingCents, closingCents, summary, stripe }: FinancialOverview): boolean {
  const change = summaryChangeCents(summary);
  if (!stripe) return openingCents + change === closingCents;
  const summaryStripe =
    summary.deposits.total.amount +
    summary.terminalPayments.total.amount +
    summary.paymentRequests.total.amount;
  return (
    openingCents +
      stripe.openingCorrectionCents +
      change -
      summaryStripe +
      stripe.totals.amountCents ===
    closingCents + stripe.closingCorrectionCents
  );
}

async function fetchOverview(
  params: FinancialOverviewParams,
  signal: AbortSignal,
): Promise<FinancialOverview> {
  const overview = await fetchOverviewOnce(params, signal);
  return isExplained(overview) || !overview.runningUntil ? overview : fetchOverviewOnce(params, signal);
}

export function financialOverviewOptions(params: FinancialOverviewParams) {
  return {
    queryKey: [{ _id: 'financialOverview', ...params }] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchOverview(params, signal),
    staleTime: 0,
    retry: false,
  };
}

export function useFinancialOverview(params: FinancialOverviewParams, enabled = true) {
  return useQuery({ ...financialOverviewOptions(params), enabled });
}

function fetchTransfersIn(
  window: TransferWindow,
  category: TransferCategory,
  signal: AbortSignal,
): Promise<TransferResponse[]> {
  return fetchAllPages(async (take, skip) => {
    const { data } = await getAllTransfers({
      query: { ...window, category, take, skip },
      signal,
      throwOnError: true,
    });
    return data;
  });
}

export function sellerPayoutTotals(transfers: readonly TransferResponse[]): SellerPayoutTotal[] {
  const byOrgan = new Map<number, SellerPayoutTotal>();
  for (const { from, amountInclVat, sellerPayout } of transfers) {
    if (!from) continue;
    const total = byOrgan.get(from.id) ?? {
      organ: { id: from.id, firstName: from.firstName, lastName: from.lastName },
      amountCents: 0,
      reversals: [],
    };
    total.amountCents += amountInclVat.amount;
    if (sellerPayout?.reversedAt) {
      total.reversals.push({
        payoutId: sellerPayout.id,
        amountCents: amountInclVat.amount,
        reversedAt: sellerPayout.reversedAt,
      });
    }
    byOrgan.set(from.id, total);
  }
  return [...byOrgan.values()].sort(
    (a, b) => a.organ.firstName.localeCompare(b.organ.firstName) || a.organ.id - b.organ.id,
  );
}

export function sellerPayoutsByOrganOptions(window: TransferWindow) {
  return {
    queryKey: [{ _id: 'sellerPayoutsByOrgan', ...window }] as const,
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      sellerPayoutTotals(await fetchTransfersIn(window, 'sellerPayout', signal)),
    staleTime: 0,
    retry: false,
  };
}

export function useSellerPayoutsByOrgan(window: TransferWindow, enabled = true) {
  return useQuery({ ...sellerPayoutsByOrganOptions(window), enabled });
}

export function stripePaymentsOptions(window: TransferWindow) {
  return {
    queryKey: [{ _id: 'stripePayments', ...window }] as const,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<TransferResponse[]> => {
      const payments = await Promise.all(
        STRIPE_TRANSFER_CATEGORIES.map((category) => fetchTransfersIn(window, category, signal)),
      );
      return payments
        .flat()
        .sort((a, b) => Date.parse(a.createdAt!) - Date.parse(b.createdAt!) || a.id - b.id);
    },
    staleTime: 0,
    retry: false,
  };
}

export function useStripePayments(window: TransferWindow, enabled = true) {
  return useQuery({ ...stripePaymentsOptions(window), enabled, placeholderData: (previous) => previous });
}

export function stripeTotalsOptions(window: TransferWindow) {
  return {
    queryKey: [{ _id: 'stripeTotals', ...window }] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchStripeTotals(window, signal),
    staleTime: 0,
    retry: false,
  };
}

export function useStripeTotals(window: TransferWindow, enabled = true) {
  return useQuery({ ...stripeTotalsOptions(window), enabled });
}
