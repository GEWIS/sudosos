import type {
  CardReader,
  PosSale,
  TerminalPaymentCancelOutcome,
  TerminalPaymentCreateOutcome,
  TerminalPaymentStartOutcome,
  TransactionResponse,
} from '@sudosos/api';

export const CARD_PAYMENT_TIMEOUT_MS = 60_000;

export type TerminalPayment = Extract<TerminalPaymentCreateOutcome, { kind: 'created' }>['payment'];

export interface CardCashier {
  id: number;
  name: string;
}

export type CardStartFailureReason = Extract<
  TerminalPaymentStartOutcome['kind'],
  'unavailable' | 'not-found' | 'failed'
>;

export type CardCreateRefusal = Exclude<
  Extract<TerminalPaymentCreateOutcome, { kind: 'refused' }>['reason'],
  'not-cashier' | 'invalid'
>;

export type TerminalPaymentState =
  | { at: 'idle' }
  | { at: 'picking-reader' }
  | { at: 'picking-cashier'; reader: CardReader; refusal?: 'not-cashier'; refusedCashierName?: string }
  | {
      at: 'sending';
      reader: CardReader;
      cashier: CardCashier;
      totalCents: number;
      paymentId: number | null;
    }
  | {
      at: 'waiting';
      reader: CardReader;
      cashier: CardCashier;
      paymentId: number;
      totalCents: number;
      startedAt: number;
      timedOut: boolean;
      cancelFailed?: true;
    }
  | {
      at: 'declined';
      reader: CardReader;
      cashier: CardCashier;
      paymentId: number;
      totalCents: number;
      cancelFailed?: true;
    }
  | {
      at: 'start-failed';
      reader: CardReader;
      cashier: CardCashier;
      paymentId: number | null;
      totalCents: number;
      reason: CardStartFailureReason;
    }
  | {
      at: 'cancelling';
      reader: CardReader;
      cashier: CardCashier;
      paymentId: number;
      totalCents: number;
    }
  | {
      at: 'verifying-cancel';
      reader: CardReader;
      cashier: CardCashier;
      paymentId: number;
      totalCents: number;
      startedAt: number;
    }
  | {
      at: 'paid';
      reader: CardReader;
      paymentId: number;
      totalCents: number;
      afterCancel: boolean;
    }
  | { at: 'refused'; reader: CardReader; reason: CardCreateRefusal };

type StartedState = Extract<TerminalPaymentState, { cashier: CardCashier }>;

export const IDLE_CARD_PAYMENT: TerminalPaymentState = { at: 'idle' };

function triedToCancel(state: StartedState): boolean {
  switch (state.at) {
    case 'cancelling':
    case 'verifying-cancel':
      return true;
    case 'waiting':
    case 'declined':
      return state.cancelFailed === true;
    default:
      return false;
  }
}

function paidState(state: StartedState, paymentId: number): TerminalPaymentState {
  return {
    at: 'paid',
    reader: state.reader,
    paymentId,
    totalCents: state.totalCents,
    afterCancel: triedToCancel(state),
  };
}

export function resolveReader(
  readers: readonly CardReader[],
  savedId: string | null,
): CardReader | null {
  if (readers.length === 0) return null;
  if (readers.length === 1) return readers[0]!;
  if (savedId === null) return null;
  return readers.find((reader) => reader.id === savedId) ?? null;
}

export function activePaymentId(state: TerminalPaymentState): number | null {
  switch (state.at) {
    case 'sending':
    case 'waiting':
    case 'declined':
    case 'start-failed':
    case 'cancelling':
    case 'verifying-cancel':
      return state.paymentId;
    default:
      return null;
  }
}

export function beginCardPaymentState(
  readers: readonly CardReader[],
  savedId: string | null,
): TerminalPaymentState {
  if (readers.length === 0) return IDLE_CARD_PAYMENT;
  const reader = resolveReader(readers, savedId);
  return reader ? { at: 'picking-cashier', reader } : { at: 'picking-reader' };
}

export function startSendingState(
  state: TerminalPaymentState,
  cashier: CardCashier,
  totalCents: number,
): TerminalPaymentState {
  if (state.at !== 'picking-cashier') return state;
  return {
    at: 'sending',
    reader: state.reader,
    cashier,
    totalCents,
    paymentId: null,
  };
}

export function applyCreateOutcome(
  state: TerminalPaymentState,
  outcome: TerminalPaymentCreateOutcome,
): TerminalPaymentState {
  if (state.at !== 'sending' || state.paymentId !== null) return state;
  switch (outcome.kind) {
    case 'created':
      return { ...state, paymentId: outcome.payment.id };
    case 'refused':
      if (outcome.reason === 'not-cashier') {
        return {
          at: 'picking-cashier',
          reader: state.reader,
          refusal: 'not-cashier',
          refusedCashierName: state.cashier.name,
        };
      }
      if (outcome.reason === 'invalid') return IDLE_CARD_PAYMENT;
      return { at: 'refused', reader: state.reader, reason: outcome.reason };
    case 'failed':
      return {
        at: 'start-failed',
        reader: state.reader,
        cashier: state.cashier,
        paymentId: null,
        totalCents: state.totalCents,
        reason: 'failed',
      };
  }
}

export function applyStartOutcome(
  state: TerminalPaymentState,
  outcome: TerminalPaymentStartOutcome,
  now: number,
): TerminalPaymentState {
  if (state.at === 'idle' || state.at === 'paid') return state;
  if (state.at !== 'sending') {
    if (outcome.kind === 'already-paid' && 'paymentId' in state && state.paymentId !== null) {
      return paidState(state, state.paymentId);
    }
    if (outcome.kind === 'cancelled') return IDLE_CARD_PAYMENT;
    return state;
  }
  if (state.paymentId === null) return state;
  switch (outcome.kind) {
    case 'started':
      return {
        at: 'waiting',
        reader: state.reader,
        cashier: state.cashier,
        paymentId: state.paymentId,
        totalCents: state.totalCents,
        startedAt: now,
        timedOut: false,
      };
    case 'already-paid':
      return paidState(state, state.paymentId);
    case 'cancelled':
      return IDLE_CARD_PAYMENT;
    case 'unavailable':
    case 'not-found':
    case 'failed':
      return {
        at: 'start-failed',
        reader: state.reader,
        cashier: state.cashier,
        paymentId: state.paymentId,
        totalCents: state.totalCents,
        reason: outcome.kind,
      };
  }
}

export function retryCardPaymentState(state: TerminalPaymentState): TerminalPaymentState {
  if (
    state.at === 'declined' ||
    state.at === 'start-failed' ||
    (state.at === 'waiting' && state.timedOut)
  ) {
    return {
      at: 'sending',
      reader: state.reader,
      cashier: state.cashier,
      totalCents: state.totalCents,
      paymentId: state.paymentId,
    };
  }
  return state;
}

export function cancelCardPaymentState(state: TerminalPaymentState): TerminalPaymentState {
  switch (state.at) {
    case 'picking-reader':
    case 'picking-cashier':
    case 'refused':
      return IDLE_CARD_PAYMENT;
    case 'start-failed':
      if (state.paymentId === null) return IDLE_CARD_PAYMENT;
      return {
        at: 'cancelling',
        reader: state.reader,
        cashier: state.cashier,
        paymentId: state.paymentId,
        totalCents: state.totalCents,
      };
    case 'waiting':
    case 'declined':
      return {
        at: 'cancelling',
        reader: state.reader,
        cashier: state.cashier,
        paymentId: state.paymentId,
        totalCents: state.totalCents,
      };
    default:
      return state;
  }
}

export function applyCancelOutcome(
  state: TerminalPaymentState,
  outcome: TerminalPaymentCancelOutcome,
  now: number,
): TerminalPaymentState {
  if (state.at !== 'cancelling') return state;
  if (outcome.kind === 'cancelled') {
    if (outcome.payment.state === 'paid') {
      return paidState(state, state.paymentId);
    }
    return IDLE_CARD_PAYMENT;
  }
  return {
    at: 'verifying-cancel',
    reader: state.reader,
    cashier: state.cashier,
    paymentId: state.paymentId,
    totalCents: state.totalCents,
    startedAt: now,
  };
}

export function awaitsAnswer(state: TerminalPaymentState): boolean {
  return state.at === 'verifying-cancel' || (state.at === 'waiting' && !state.timedOut);
}

export function applyTerminalPaymentTick(
  state: TerminalPaymentState,
  now: number,
): TerminalPaymentState {
  if (state.at !== 'waiting' && state.at !== 'verifying-cancel') return state;
  if (!awaitsAnswer(state) || now - state.startedAt < CARD_PAYMENT_TIMEOUT_MS) return state;
  return {
    ...state,
    at: 'waiting',
    timedOut: true,
    ...(triedToCancel(state) ? { cancelFailed: true } : {}),
  };
}

export function applyTerminalPaymentUpdate(
  state: TerminalPaymentState,
  payment: TerminalPayment,
  now = 0,
): TerminalPaymentState {
  if (
    state.at === 'idle' ||
    state.at === 'picking-reader' ||
    state.at === 'picking-cashier' ||
    state.at === 'paid' ||
    state.at === 'refused'
  ) {
    return state;
  }
  if (state.paymentId === null || state.paymentId !== payment.id) return state;

  switch (payment.state) {
    case 'paid':
      return paidState(state, state.paymentId);
    case 'cancelled':
      return IDLE_CARD_PAYMENT;
    case 'declined':
      if (state.at === 'waiting' || state.at === 'verifying-cancel') {
        return {
          at: 'declined',
          reader: state.reader,
          cashier: state.cashier,
          paymentId: state.paymentId,
          totalCents: state.totalCents,
          ...(triedToCancel(state) ? { cancelFailed: true } : {}),
        };
      }
      return state;
    case 'processing':
      if (
        state.at === 'sending' ||
        (state.at === 'start-failed' && state.reason === 'failed')
      ) {
        return {
          at: 'waiting',
          reader: state.reader,
          cashier: state.cashier,
          paymentId: state.paymentId,
          totalCents: state.totalCents,
          startedAt: now,
          timedOut: false,
        };
      }
      return state;
    default:
      return state;
  }
}

export function finishPaidState(state: TerminalPaymentState): TerminalPaymentState {
  return state.at === 'paid' ? IDLE_CARD_PAYMENT : state;
}

export function cardPosSaleOf(response: TransactionResponse): PosSale {
  const { from, createdBy } = response;
  return {
    id: response.id,
    version: response.version,
    createdAt: response.createdAt ?? '',
    buyer: { id: from.id, name: `${from.firstName} ${from.lastName}`.trim() },
    cashier: createdBy
      ? {
          id: createdBy.id,
          name: `${createdBy.firstName} ${createdBy.lastName}`.trim(),
          firstName: createdBy.firstName,
          lastName: createdBy.lastName,
        }
      : null,
    totalCents: response.totalPriceInclVat.amount,
    products: (response.subTransactions ?? []).flatMap(({ subTransactionRows }) =>
      subTransactionRows.map(({ product, amount }) => ({ name: product.name, amount })),
    ),
  };
}
