import type {
  BaseTransactionResponse,
  BaseUserResponse,
  DineroObjectResponse,
  FinancialMutationResponse,
  TransactionResponse,
  TransferResponse,
} from '@sudosos/api';

export type LedgerKind =
  | 'purchase'
  | 'purchaseForYou'
  | 'sale'
  | 'topUp'
  | 'paymentRequest'
  | 'cardPayment'
  | 'invoice'
  | 'invoiceCredit'
  | 'payout'
  | 'sellerPayout'
  | 'fine'
  | 'finesWaived'
  | 'writeOff'
  | 'inactivityFee'
  | 'transferIn'
  | 'transferOut'
  | 'manualCredit'
  | 'manualDebit';

export type LedgerKey = `transaction-${number}` | `transfer-${number}`;

export interface LedgerEntry {
  key: LedgerKey;
  kind: LedgerKind;
  cents: number;
  date: string;
  counterparty?: string;
  enteredBy?: string;
  pointOfSale?: string;
  paidByCard?: boolean;
  record: TransferResponse | BaseTransactionResponse;
}

export interface UnreadableEntry {
  key: LedgerKey | `unknown-${number}`;
  kind: 'unreadable';
  date?: string;
  reason: 'missingPayload' | 'unsupportedMoney' | 'notOwnEntry';
}

type TransferRelation =
  | 'deposit'
  | 'paymentRequest'
  | 'terminalPayment'
  | 'invoice'
  | 'creditInvoice'
  | 'payoutRequest'
  | 'sellerPayout'
  | 'fine'
  | 'waivedFines'
  | 'writeOff'
  | 'inactiveAdministrativeCost';

const RELATION_KINDS: ReadonlyArray<readonly [TransferRelation, LedgerKind]> = [
  ['deposit', 'topUp'],
  ['paymentRequest', 'paymentRequest'],
  ['terminalPayment', 'cardPayment'],
  ['invoice', 'invoice'],
  ['creditInvoice', 'invoiceCredit'],
  ['payoutRequest', 'payout'],
  ['sellerPayout', 'sellerPayout'],
  ['fine', 'fine'],
  ['waivedFines', 'finesWaived'],
  ['writeOff', 'writeOff'],
  ['inactiveAdministrativeCost', 'inactivityFee'],
];

function isDev(): boolean {
  return (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV === true;
}

function displayName(user: BaseUserResponse | null | undefined): string | undefined {
  const name = `${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim();
  return name === '' ? undefined : name;
}

function readCents(money: DineroObjectResponse | null | undefined): number | undefined {
  if (money == null || money.currency !== 'EUR' || money.precision !== 2) return undefined;
  return Number.isSafeInteger(money.amount) ? money.amount : undefined;
}

function signed(cents: number, negative: boolean): number {
  return negative && cents !== 0 ? -cents : cents;
}

type LedgerRecord = TransferResponse | BaseTransactionResponse | TransactionResponse;

function isTransaction(record: LedgerRecord): record is BaseTransactionResponse | TransactionResponse {
  return 'pointOfSale' in record;
}

function hasSubTransactions(
  record: BaseTransactionResponse | TransactionResponse,
): record is TransactionResponse {
  return 'subTransactions' in record && Array.isArray(record.subTransactions);
}

export function isOwnEntry(record: LedgerRecord, accountId: number): boolean {
  if (isTransaction(record)) {
    if (record.from?.id === accountId) return true;
    return hasSubTransactions(record) && record.subTransactions.some((sub) => sub.to?.id === accountId);
  }
  return record.from?.id === accountId || record.to?.id === accountId;
}

function describeTransaction(
  mutation: BaseTransactionResponse,
  key: LedgerKey,
  accountId: number,
): LedgerEntry | UnreadableEntry {
  const date = mutation.createdAt;
  if (mutation.from == null || date == null) {
    return { key, kind: 'unreadable', date: date ?? undefined, reason: 'missingPayload' };
  }
  const cents = readCents(mutation.value);
  if (cents === undefined) return { key, kind: 'unreadable', date, reason: 'unsupportedMoney' };

  const pointOfSale = mutation.pointOfSale?.name?.trim() || undefined;
  if (mutation.from.id !== accountId) {
    return { key, kind: 'sale', cents, date, pointOfSale, record: mutation };
  }

  const createdBy = mutation.createdBy;
  const forYou = createdBy != null && createdBy.id !== mutation.from.id && mutation.paidByTerminal !== true;

  return {
    key,
    kind: forYou ? 'purchaseForYou' : 'purchase',
    cents: signed(cents, true),
    date,
    pointOfSale,
    paidByCard: mutation.paidByTerminal,
    ...(forYou ? { enteredBy: displayName(createdBy) } : {}),
    record: mutation,
  };
}

function describeTransfer(mutation: TransferResponse, key: LedgerKey, accountId: number): LedgerEntry | UnreadableEntry {
  const date = mutation.createdAt;
  if (date == null) return { key, kind: 'unreadable', date: date ?? undefined, reason: 'missingPayload' };

  const fromAccount = mutation.from?.id === accountId;
  const toAccount = mutation.to?.id === accountId;
  if (!fromAccount && !toAccount) return { key, kind: 'unreadable', date, reason: 'notOwnEntry' };

  const cents = readCents(mutation.amountInclVat ?? mutation.amount);
  if (cents === undefined) return { key, kind: 'unreadable', date, reason: 'unsupportedMoney' };

  if (fromAccount && toAccount) {
    return { key, kind: 'transferOut', cents: 0, date, record: mutation };
  }

  const present = RELATION_KINDS.filter(([relation]) =>
    mutation[relation] != null && !(relation === 'deposit' && mutation.paymentRequest != null),
  );
  if (present.length > 1 && isDev()) {
    console.warn(
      `[ledger] ${key} carries ${present.map(([relation]) => relation).join(', ')}; showing it as ${present[0]?.[1]}.`,
    );
  }

  const base = { key, cents: signed(cents, fromAccount), date, record: mutation };
  const relationKind = present[0]?.[1];
  if (relationKind !== undefined) return { ...base, kind: relationKind };

  const other = fromAccount ? mutation.to : mutation.from;
  if (other == null) return { ...base, kind: fromAccount ? 'manualDebit' : 'manualCredit' };
  return { ...base, kind: fromAccount ? 'transferOut' : 'transferIn', counterparty: displayName(other) };
}

function keyOf(record: FinancialMutationResponse): LedgerKey | undefined {
  const id = record.mutation?.id;
  if (id == null) return undefined;
  return record.type === 'transaction' ? `transaction-${id}` : `transfer-${id}`;
}

export function describeEntry(
  record: FinancialMutationResponse,
  accountId: number,
  index = 0,
): LedgerEntry | UnreadableEntry {
  const key = keyOf(record);
  const mutation = record.mutation;
  if (key === undefined || mutation == null) {
    return { key: `unknown-${index}`, kind: 'unreadable', reason: 'missingPayload' };
  }
  return record.type === 'transaction'
    ? describeTransaction(mutation as BaseTransactionResponse, key, accountId)
    : describeTransfer(mutation as TransferResponse, key, accountId);
}

export function describePage(
  records: FinancialMutationResponse[],
  accountId: number,
): Array<LedgerEntry | UnreadableEntry> {
  const seen = new Set<LedgerKey>();
  const entries: Array<LedgerEntry | UnreadableEntry> = [];
  records.forEach((record, index) => {
    const key = keyOf(record);
    if (key !== undefined && seen.has(key)) {
      if (isDev()) console.warn(`[ledger] ${key} appears more than once in this page; keeping the first.`);
      return;
    }
    if (key !== undefined) seen.add(key);
    entries.push(describeEntry(record, accountId, index));
  });
  return entries;
}
