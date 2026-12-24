import {
  CREDITED_TRANSFER_CATEGORIES,
  DEBITED_TRANSFER_CATEGORIES,
  type FinancialOverview,
  type TransferCategory,
  type TransferSummaryResponse,
} from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { balanceCents, buildOverviewTable, OVERVIEW_SECTIONS } from './overview.pure';

const DEFINITIONS = [...CREDITED_TRANSFER_CATEGORIES, ...DEBITED_TRANSFER_CATEGORIES];

function summary(cents: Partial<Record<TransferCategory, number>>): TransferSummaryResponse {
  return Object.fromEntries(
    DEFINITIONS.map(({ category, summaryKey }) => [
      summaryKey,
      { count: 1, total: { amount: cents[category] ?? 0, currency: 'EUR', precision: 2 } },
    ]),
  ) as unknown as TransferSummaryResponse;
}

const OCTOBER: FinancialOverview = {
  openingCents: 6500,
  closingCents: 11050,
  summary: summary({
    deposit: 5000,
    terminalPayment: 600,
    paymentRequest: 5500,
    sellerPayout: 10100,
    invoice: 4000,
    fine: 500,
    waivedFines: 300,
    writeOff: 750,
    payoutRequest: 1000,
    manualCreation: 500,
    reversalDeletion: 500,
  }),
};

const WITH_STRIPE_PERIOD: FinancialOverview = {
  ...OCTOBER,
  stripe: {
    totals: {
      count: 5,
      amountCents: 10600,
      byCategory: { deposit: 4500, terminalPayment: 600, paymentRequest: 5500 },
    },
    openingCorrectionCents: -1500,
    closingCorrectionCents: -2000,
  },
};

describe('buildOverviewTable', () => {
  it('shows every transfer category exactly once', () => {
    const shown = OVERVIEW_SECTIONS.flat().flatMap(({ categories }) => categories);
    expect([...shown].sort()).toEqual(DEFINITIONS.map(({ category }) => category).sort());
  });

  it('explains the change of October', () => {
    const table = buildOverviewTable(OCTOBER);
    const rows = Object.fromEntries(table.sections.flat().map((row) => [row.key, row]));
    expect(rows.stripe).toMatchObject({ creditCents: 11100, debitCents: undefined });
    expect(rows.sellerPayouts).toMatchObject({ creditCents: undefined, debitCents: 10100 });
    expect(rows.fines).toMatchObject({ creditCents: 300, debitCents: 500 });
    expect(balanceCents(rows.fines!)).toBe(-200);
    expect(rows.inactiveCosts).toMatchObject({ debitCents: 0 });
    expect(table.total).toEqual({ creditCents: 16650, debitCents: 12100 });
    expect(table.opening).toEqual({ sudososCents: 6500, correctionCents: 0, cents: 6500 });
    expect(table.closing.cents).toBe(11050);
    expect(table.unexplainedCents).toBe(0);
  });

  it('uses the Stripe period for the Stripe rows and corrects both balances', () => {
    const table = buildOverviewTable(WITH_STRIPE_PERIOD);
    const [stripe, sellerPayouts] = table.sections[0]!;
    expect(stripe).toMatchObject({ creditCents: 10600 });
    expect(sellerPayouts).toMatchObject({ debitCents: 10100 });
    expect(table.opening.cents).toBe(5000);
    expect(table.closing).toEqual({ sudososCents: 11050, correctionCents: -2000, cents: 9050 });
    expect(balanceCents(table.total)).toBe(4050);
    expect(table.unexplainedCents).toBe(0);
  });

  it('reports what the categories do not explain', () => {
    expect(buildOverviewTable({ ...OCTOBER, closingCents: 11000 }).unexplainedCents).toBe(-50);
  });
});
