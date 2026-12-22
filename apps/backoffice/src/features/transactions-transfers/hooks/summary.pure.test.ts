import type { TransferSummaryResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { summaryGroups, summaryTotals } from './summary.pure';

function aggregate(count: number, amount: number) {
  return { count, total: { amount, currency: 'EUR', precision: 2 } };
}

function emptySummary(): TransferSummaryResponse {
  return {
    total: aggregate(0, 0),
    deposits: aggregate(0, 0),
    payoutRequests: aggregate(0, 0),
    sellerPayouts: aggregate(0, 0),
    invoices: aggregate(0, 0),
    creditInvoices: aggregate(0, 0),
    fines: aggregate(0, 0),
    waivedFines: aggregate(0, 0),
    writeOffs: aggregate(0, 0),
    inactiveAdministrativeCosts: aggregate(0, 0),
    terminalPayments: aggregate(0, 0),
    paymentRequests: aggregate(0, 0),
    manualCreations: aggregate(0, 0),
    manualDeletions: aggregate(0, 0),
    reversalCreations: aggregate(0, 0),
    reversalDeletions: aggregate(0, 0),
  };
}

describe('transfer summary', () => {
  it('groups tiles by direction in the specified order', () => {
    const groups = summaryGroups(emptySummary());
    expect(groups.credited.map((tile) => tile.category)).toEqual([
      'deposit',
      'invoice',
      'paymentRequest',
      'terminalPayment',
      'waivedFines',
      'writeOff',
      'manualCreation',
      'reversalCreation',
    ]);
    expect(groups.debited.map((tile) => tile.category)).toEqual([
      'payoutRequest',
      'sellerPayout',
      'creditInvoice',
      'fine',
      'inactiveAdministrativeCost',
      'manualDeletion',
      'reversalDeletion',
    ]);
    expect(groups.betweenAccounts).toMatchObject({ count: 0, amountCents: 0 });
    expect(summaryTotals(groups)).toEqual({
      debited: { count: 0, amountCents: 0 },
      credited: { count: 0, amountCents: 0 },
      betweenAccounts: { count: 0, amountCents: 0 },
      total: { count: 0, amountCents: 0 },
    });
  });

  it('derives Between accounts from the total minus every category tile', () => {
    const groups = summaryGroups({
      ...emptySummary(),
      total: aggregate(7, 5450),
      deposits: aggregate(1, 2000),
      fines: aggregate(1, 500),
      waivedFines: aggregate(1, 300),
      payoutRequests: aggregate(1, 1000),
      reversalCreations: aggregate(1, 250),
      reversalDeletions: aggregate(1, 500),
    });
    expect(groups.betweenAccounts).toEqual({
      key: 'betweenAccounts',
      category: 'betweenAccounts',
      direction: 'between',
      count: 1,
      amountCents: 900,
    });
    expect(summaryTotals(groups)).toEqual({
      debited: { count: 3, amountCents: 2000 },
      credited: { count: 3, amountCents: 2550 },
      betweenAccounts: { count: 1, amountCents: 900 },
      total: { count: 7, amountCents: 5450 },
    });
  });
});
