import type {
  BaseTransactionResponse,
  BaseUserResponse,
  DineroObjectResponse,
  FinancialMutationResponse,
  TransactionResponse,
  TransferResponse,
} from '@sudosos/api';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { describeEntry, describePage, isOwnEntry, type LedgerEntry } from './describe.pure';

const ME = 7;
const OTHER = 9;
const AT = '2026-12-01T12:00:00.000Z';

function user(id: number, firstName = `First${id}`, lastName = `Last${id}`): BaseUserResponse {
  return { id, firstName, lastName };
}

function eur(amount: number): DineroObjectResponse {
  return { amount, currency: 'EUR', precision: 2 };
}

function transfer(overrides: Partial<TransferResponse> & { id?: number } = {}): FinancialMutationResponse {
  return {
    type: 'transfer',
    mutation: {
      id: 2,
      createdAt: AT,
      description: '',
      amount: eur(1000),
      amountInclVat: eur(1000),
      ...overrides,
    },
  };
}

function transaction(overrides: Partial<BaseTransactionResponse> = {}): FinancialMutationResponse {
  return {
    type: 'transaction',
    mutation: {
      id: 1,
      createdAt: AT,
      from: user(ME),
      createdBy: user(ME),
      pointOfSale: { id: 3, name: 'Bar', revision: 1, useAuthentication: false },
      value: eur(250),
      paidByTerminal: false,
      ...overrides,
    },
  };
}

const relation = { id: 1 } as never;

function described(record: FinancialMutationResponse, accountId = ME): LedgerEntry {
  const entry = describeEntry(record, accountId);
  if (entry.kind === 'unreadable') throw new Error(`unexpected unreadable entry: ${entry.reason}`);
  return entry;
}

let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
});

describe('describeEntry kinds', () => {
  it('purchase: transaction from the account is negative', () => {
    const entry = described(transaction({ paidByTerminal: true }));
    expect(entry).toMatchObject({
      key: 'transaction-1',
      kind: 'purchase',
      cents: -250,
      date: AT,
      pointOfSale: 'Bar',
      paidByCard: true,
    });
    expect(entry.enteredBy).toBeUndefined();
  });

  it('purchaseForYou: entered by another person is negative with their name', () => {
    const entry = described(transaction({ createdBy: user(OTHER, 'Ada', 'Lovelace') }));
    expect(entry).toMatchObject({ kind: 'purchaseForYou', cents: -250, enteredBy: 'Ada Lovelace', pointOfSale: 'Bar' });
  });

  it('sale: transaction not from the account is positive', () => {
    const entry = described(transaction({ from: user(OTHER), createdBy: user(OTHER) }));
    expect(entry).toMatchObject({ key: 'transaction-1', kind: 'sale', cents: 250, pointOfSale: 'Bar' });
    expect(entry.enteredBy).toBeUndefined();
  });

  it('topUp: transfer with deposit is positive', () => {
    expect(described(transfer({ to: user(ME), deposit: relation }))).toMatchObject({
      key: 'transfer-2',
      kind: 'topUp',
      cents: 1000,
      date: AT,
    });
  });

  it('paymentRequest: transfer with payment request is positive', () => {
    expect(described(transfer({ to: user(ME), paymentRequest: relation }))).toMatchObject({
      kind: 'paymentRequest',
      cents: 1000,
    });
  });

  it('cardPayment: transfer with terminal payment is positive', () => {
    expect(
      described(transfer({ to: user(ME), terminalPayment: { id: 4, transactionId: 1 } })),
    ).toMatchObject({ kind: 'cardPayment', cents: 1000 });
  });

  it('invoice: transfer with invoice is positive', () => {
    expect(described(transfer({ to: user(ME), invoice: relation }))).toMatchObject({ kind: 'invoice', cents: 1000 });
  });

  it('invoiceCredit: transfer with credit invoice is negative', () => {
    expect(described(transfer({ from: user(ME), creditInvoice: relation }))).toMatchObject({
      kind: 'invoiceCredit',
      cents: -1000,
    });
  });

  it('payout: transfer with payout request is negative', () => {
    expect(described(transfer({ from: user(ME), payoutRequest: relation }))).toMatchObject({
      kind: 'payout',
      cents: -1000,
    });
  });

  it('sellerPayout: transfer with seller payout is negative', () => {
    expect(described(transfer({ from: user(ME), sellerPayout: relation }))).toMatchObject({
      kind: 'sellerPayout',
      cents: -1000,
    });
  });

  it('fine: transfer with fine is negative', () => {
    expect(described(transfer({ from: user(ME), fine: relation }))).toMatchObject({ kind: 'fine', cents: -1000 });
  });

  it('finesWaived: transfer with waived fines is positive', () => {
    expect(described(transfer({ to: user(ME), waivedFines: relation }))).toMatchObject({
      kind: 'finesWaived',
      cents: 1000,
    });
  });

  it('writeOff: transfer with write-off is positive', () => {
    expect(described(transfer({ to: user(ME), writeOff: relation }))).toMatchObject({ kind: 'writeOff', cents: 1000 });
  });

  it('inactivityFee: transfer with inactive administrative cost is negative', () => {
    expect(described(transfer({ from: user(ME), inactiveAdministrativeCost: relation }))).toMatchObject({
      kind: 'inactivityFee',
      cents: -1000,
    });
  });

  it('transferIn: transfer from another user is positive with their name', () => {
    expect(described(transfer({ from: user(OTHER, 'Grace', 'Hopper'), to: user(ME) }))).toMatchObject({
      kind: 'transferIn',
      cents: 1000,
      counterparty: 'Grace Hopper',
    });
  });

  it('transferOut: transfer to another user is negative with their name', () => {
    expect(described(transfer({ from: user(ME), to: user(OTHER, 'Grace', 'Hopper') }))).toMatchObject({
      kind: 'transferOut',
      cents: -1000,
      counterparty: 'Grace Hopper',
    });
  });

  it('manualCredit: transfer with only the account as receiver is positive', () => {
    const entry = described(transfer({ to: user(ME) }));
    expect(entry).toMatchObject({ kind: 'manualCredit', cents: 1000 });
    expect(entry.counterparty).toBeUndefined();
  });

  it('manualDebit: transfer with only the account as sender is negative', () => {
    const entry = described(transfer({ from: user(ME), to: null as never }));
    expect(entry).toMatchObject({ kind: 'manualDebit', cents: -1000 });
    expect(entry.counterparty).toBeUndefined();
  });
});

describe('describeEntry rules', () => {
  it('treats a migrated request credit with its original deposit as one payment request', () => {
    expect(described(transfer({ to: user(ME), deposit: relation, paymentRequest: relation })).kind).toBe('paymentRequest');
    expect(warn).not.toHaveBeenCalled();
  });

  it('picks deposit over payout when both are set', () => {
    expect(described(transfer({ to: user(ME), deposit: relation, payoutRequest: relation }))).toMatchObject({
      kind: 'topUp',
      cents: 1000,
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('transfer-2');
  });

  it('treats null relations as absent', () => {
    expect(
      described(transfer({ from: user(ME), deposit: null as never, fine: relation, writeOff: null as never })),
    ).toMatchObject({ kind: 'fine', cents: -1000 });
    expect(warn).not.toHaveBeenCalled();
  });

  it('reads amountInclVat, falling back to amount', () => {
    expect(
      described(transfer({ to: user(ME), deposit: relation, amountInclVat: eur(1200), amount: eur(1000) })).cents,
    ).toBe(1200);
    expect(
      described(transfer({ to: user(ME), deposit: relation, amountInclVat: null as never, amount: eur(1000) })).cents,
    ).toBe(1000);
  });

  it('self-transfer is transferOut with cents 0', () => {
    const entry = described(transfer({ from: user(ME), to: user(ME) }));
    expect(entry).toMatchObject({ kind: 'transferOut', cents: 0 });
    expect(entry.counterparty).toBeUndefined();
  });

  it('purchase entered by another person is purchaseForYou', () => {
    const entry = described(transaction({ createdBy: user(OTHER, ' Ada', 'Lovelace ') }));
    expect(entry.kind).toBe('purchaseForYou');
    expect(entry.cents).toBe(-250);
    expect(entry.enteredBy).toBe('Ada Lovelace');
  });

  it('card-paid purchase entered by someone else is a plain purchase', () => {
    const entry = described(transaction({ createdBy: user(OTHER, 'Bar', 'Till'), paidByTerminal: true }));
    expect(entry).toMatchObject({ kind: 'purchase', cents: -250, paidByCard: true });
    expect(entry.enteredBy).toBeUndefined();
  });

  it('omits a blank or missing point-of-sale name', () => {
    const pointOfSale = { id: 3, name: ' ', revision: 1, useAuthentication: false };
    expect(described(transaction({ pointOfSale })).pointOfSale).toBeUndefined();
    expect(described(transaction({ pointOfSale: undefined })).pointOfSale).toBeUndefined();
  });

  it('purchase entered by the buyer is a plain purchase', () => {
    const entry = described(transaction({ createdBy: user(ME) }));
    expect(entry.kind).toBe('purchase');
    expect(entry.cents).toBe(-250);
    expect(entry.enteredBy).toBeUndefined();
  });

  it('missing createdBy is a plain purchase', () => {
    const entry = described(transaction({ createdBy: undefined }));
    expect(entry).toMatchObject({ kind: 'purchase', cents: -250, paidByCard: false });
    expect(entry.enteredBy).toBeUndefined();
  });

  it('zero-euro fine keeps cents 0 and kind fine', () => {
    const entry = described(transfer({ from: user(ME), fine: relation, amountInclVat: eur(0), amount: eur(0) }));
    expect(entry.kind).toBe('fine');
    expect(Object.is(entry.cents, 0)).toBe(true);
  });

  it('USD or precision 3 is unreadable with reason unsupportedMoney', () => {
    const usd = { amount: 1000, currency: 'USD', precision: 2 };
    const milli = { amount: 1000, currency: 'EUR', precision: 3 };
    expect(describeEntry(transfer({ to: user(ME), deposit: relation, amountInclVat: usd }), ME)).toEqual({
      key: 'transfer-2',
      kind: 'unreadable',
      date: AT,
      reason: 'unsupportedMoney',
    });
    expect(describeEntry(transaction({ value: milli }), ME)).toEqual({
      key: 'transaction-1',
      kind: 'unreadable',
      date: AT,
      reason: 'unsupportedMoney',
    });
  });

  it('missing mutation is unreadable with reason missingPayload', () => {
    expect(describeEntry({ type: 'transfer', mutation: undefined as never }, ME)).toEqual({
      key: 'unknown-0',
      kind: 'unreadable',
      reason: 'missingPayload',
    });
    expect(describeEntry({ type: 'transaction', mutation: null as never }, ME, 4)).toEqual({
      key: 'unknown-4',
      kind: 'unreadable',
      reason: 'missingPayload',
    });
    expect(describeEntry(transaction({ from: null as never }), ME)).toMatchObject({
      key: 'transaction-1',
      reason: 'missingPayload',
    });
    expect(describeEntry(transfer({ to: user(ME), createdAt: undefined }), ME)).toMatchObject({
      key: 'transfer-2',
      reason: 'missingPayload',
    });
    const nullDateTransfer = describeEntry(transfer({ to: user(ME), createdAt: null as never }), ME);
    const nullDateTransaction = describeEntry(transaction({ createdAt: null as never }), ME);
    expect(nullDateTransfer).toEqual({ key: 'transfer-2', kind: 'unreadable', reason: 'missingPayload' });
    expect(nullDateTransaction).toEqual({ key: 'transaction-1', kind: 'unreadable', reason: 'missingPayload' });
    expect(JSON.stringify([nullDateTransfer, nullDateTransaction])).not.toContain('"date"');
  });

  it('entry for neither side is unreadable with reason notOwnEntry', () => {
    expect(describeEntry(transfer({ from: user(OTHER), to: user(8) }), ME)).toEqual({
      key: 'transfer-2',
      kind: 'unreadable',
      date: AT,
      reason: 'notOwnEntry',
    });
  });

  it('paymentRequest entry never exposes the transfer description', () => {
    const entry = described(
      transfer({ to: user(ME), paymentRequest: relation, description: 'Payment request fulfilled externally by 7' }),
    );
    const { record: _record, ...entryWithoutRecord } = entry;
    expect(JSON.stringify(entryWithoutRecord)).not.toContain('fulfilled externally');
  });

  it('keeps the original mutation as record', () => {
    const record = transaction();
    expect(described(record).record).toBe(record.mutation);
  });
});

describe('isOwnEntry', () => {
  it('owns a transfer on either side', () => {
    const t = transfer({ from: user(ME), to: user(OTHER) }).mutation as TransferResponse;
    expect(isOwnEntry(t, ME)).toBe(true);
    expect(isOwnEntry(t, OTHER)).toBe(true);
    expect(isOwnEntry(t, 8)).toBe(false);
  });

  it('owns a wallet purchase only as its buyer', () => {
    const t = transaction({ from: user(ME), createdBy: user(OTHER) }).mutation as BaseTransactionResponse;
    expect(isOwnEntry(t, ME)).toBe(true);
    expect(isOwnEntry(t, OTHER)).toBe(false);
    expect(isOwnEntry(t, 8)).toBe(false);
  });

  it('owns a full transaction as buyer or as any organ seller in subTransactions', () => {
    const barOrgan = 20;
    const kitchenOrgan = 21;
    const t: TransactionResponse = {
      id: 55,
      createdAt: AT,
      from: user(ME),
      createdBy: user(OTHER),
      pointOfSale: { id: 3, name: 'Bar', revision: 1, useAuthentication: false },
      totalPriceInclVat: eur(850),
      paidByTerminal: false,
      subTransactions: [
        {
          id: 1,
          to: user(barOrgan, 'Bar', 'Organ'),
          container: { id: 1, name: 'Drinks', public: true, revision: 1 },
          totalPriceInclVat: eur(550),
          subTransactionRows: [],
        },
        {
          id: 2,
          to: user(kitchenOrgan, 'Kitchen', 'Organ'),
          container: { id: 2, name: 'Snacks', public: true, revision: 1 },
          totalPriceInclVat: eur(300),
          subTransactionRows: [],
        },
      ],
    };
    expect(isOwnEntry(t, ME)).toBe(true);
    expect(isOwnEntry(t, barOrgan)).toBe(true);
    expect(isOwnEntry(t, kitchenOrgan)).toBe(true);
    expect(isOwnEntry(t, OTHER)).toBe(false);
    expect(isOwnEntry(t, 99)).toBe(false);
  });

  it('rejects non-buyer accounts when subTransactions is empty', () => {
    const t: TransactionResponse = {
      id: 56,
      createdAt: AT,
      from: user(ME),
      createdBy: user(OTHER),
      pointOfSale: { id: 3, name: 'Bar', revision: 1, useAuthentication: false },
      totalPriceInclVat: eur(0),
      paidByTerminal: false,
      subTransactions: [],
    };
    expect(isOwnEntry(t, ME)).toBe(true);
    expect(isOwnEntry(t, OTHER)).toBe(false);
    expect(isOwnEntry(t, 20)).toBe(false);
  });
});

describe('describePage', () => {
  it('describePage keeps same-second order and drops repeated keys', () => {
    const t1 = transaction({ id: 1, createdAt: '2026-12-01T12:00:00.000Z' });
    const tr2 = transfer({ id: 2, createdAt: '2026-12-01T12:00:00.000Z', to: user(ME), deposit: relation });
    const entries = describePage([t1, tr2, t1], ME);
    expect(entries.map((entry) => entry.key)).toEqual(['transaction-1', 'transfer-2']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('transaction-1');
  });

  it('a card purchase and its credit with the same id stay two entries', () => {
    const at = '2026-12-01T12:00:00.000Z';
    const purchase = transaction({ id: 5, createdAt: at, paidByTerminal: true });
    const credit = transfer({ id: 5, createdAt: at, to: user(ME), terminalPayment: { id: 9, transactionId: 5 } });
    expect(describePage([purchase, credit], ME).map((entry) => entry.key)).toEqual(['transaction-5', 'transfer-5']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('keys unreadable records by their index in the page', () => {
    const missing = { type: 'transfer', mutation: undefined as never } as const;
    const entries = describePage([transaction(), missing, missing], ME);
    expect(entries.map((entry) => entry.key)).toEqual(['transaction-1', 'unknown-1', 'unknown-2']);
    expect(warn).not.toHaveBeenCalled();
  });
});
