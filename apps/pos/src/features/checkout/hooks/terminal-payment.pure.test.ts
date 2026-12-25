import type { CardReader, TransactionResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  activePaymentId,
  applyCancelOutcome,
  applyCreateOutcome,
  applyStartOutcome,
  applyTerminalPaymentTick,
  applyTerminalPaymentUpdate,
  awaitsAnswer,
  beginCardPaymentState,
  cancelCardPaymentState,
  CARD_PAYMENT_TIMEOUT_MS,
  cardPosSaleOf,
  finishPaidState,
  IDLE_CARD_PAYMENT,
  resolveReader,
  retryCardPaymentState,
  startSendingState,
  type TerminalPayment,
  type TerminalPaymentState,
} from './terminal-payment.pure';

const barReader: CardReader = {
  id: 'tmr_bar',
  name: 'Bar reader',
  lastSeenAt: '2026-12-24T20:00:00.000Z',
  available: true,
};

const terraceReader: CardReader = {
  id: 'tmr_terrace',
  name: 'Terrace reader',
  lastSeenAt: '2026-12-24T20:00:00.000Z',
  available: true,
};

const alice = { id: 40, name: 'Alice Jansen' };

function payment(id: number, state: string): TerminalPayment {
  return {
    id,
    version: 1,
    createdAt: '2026-12-24T20:00:00.000Z',
    updatedAt: '2026-12-24T20:00:00.000Z',
    createdBy: { id: 40, firstName: 'Alice', lastName: 'Jansen' },
    state,
    amount: { amount: 1335, precision: 2, currency: 'EUR' },
  };
}

describe('resolveReader', () => {
  it('returns null when there are no readers', () => {
    expect(resolveReader([], null)).toBeNull();
    expect(resolveReader([], 'tmr_bar')).toBeNull();
  });

  it('auto-selects the only reader even without a saved id or with a stale saved id', () => {
    expect(resolveReader([barReader], null)).toEqual(barReader);
    expect(resolveReader([barReader], 'tmr_old')).toEqual(barReader);
  });

  it('picks the saved reader when multiple readers exist, or null if unsaved or gone', () => {
    expect(resolveReader([barReader, terraceReader], null)).toBeNull();
    expect(resolveReader([barReader, terraceReader], 'tmr_old')).toBeNull();
    expect(resolveReader([barReader, terraceReader], 'tmr_terrace')).toEqual(terraceReader);
  });
});

describe('beginCardPaymentState', () => {
  it('stays idle when there are no readers', () => {
    expect(beginCardPaymentState([], null)).toEqual(IDLE_CARD_PAYMENT);
  });

  it('goes straight to picking-cashier with one reader or a matching saved reader', () => {
    expect(beginCardPaymentState([barReader], null)).toEqual({
      at: 'picking-cashier',
      reader: barReader,
    });
    expect(beginCardPaymentState([barReader, terraceReader], 'tmr_terrace')).toEqual({
      at: 'picking-cashier',
      reader: terraceReader,
    });
  });

  it('opens picking-reader when multiple readers exist and none is saved', () => {
    expect(beginCardPaymentState([barReader, terraceReader], null)).toEqual({
      at: 'picking-reader',
    });
  });
});

describe('create and start transitions', () => {
  const picking: TerminalPaymentState = { at: 'picking-cashier', reader: barReader };
  const sending = startSendingState(picking, alice, 1335);

  it('records paymentId when create succeeds and enters waiting when start succeeds', () => {
    const created = applyCreateOutcome(sending, { kind: 'created', payment: payment(55, 'created') });
    expect(created).toEqual({
      at: 'sending',
      reader: barReader,
      cashier: alice,
      totalCents: 1335,
      paymentId: 55,
    });
    expect(activePaymentId(created)).toBe(55);

    const waiting = applyStartOutcome(created, { kind: 'started' }, 10_000);
    expect(waiting).toEqual({
      at: 'waiting',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
      startedAt: 10_000,
      timedOut: false,
    });
  });

  it('returns to picking-cashier with refusal on not-cashier', () => {
    expect(applyCreateOutcome(sending, { kind: 'refused', reason: 'not-cashier' })).toEqual({
      at: 'picking-cashier',
      reader: barReader,
      refusal: 'not-cashier',
      refusedCashierName: 'Alice Jansen',
    });
  });

  it('enters refused for non-cashier create refusals', () => {
    for (const reason of ['sign-in', 'terms', 'maintenance'] as const) {
      expect(applyCreateOutcome(sending, { kind: 'refused', reason })).toEqual({
        at: 'refused',
        reader: barReader,
        reason,
      });
    }
  });

  it('leaves an invalid order to the checkout', () => {
    expect(applyCreateOutcome(sending, { kind: 'refused', reason: 'invalid' })).toEqual(
      IDLE_CARD_PAYMENT,
    );
  });

  it('enters start-failed with null paymentId when create fails, and keeps paymentId when start fails', () => {
    const createFailed = applyCreateOutcome(sending, { kind: 'failed' });
    expect(createFailed).toEqual({
      at: 'start-failed',
      reader: barReader,
      cashier: alice,
      paymentId: null,
      totalCents: 1335,
      reason: 'failed',
    });

    const created = applyCreateOutcome(sending, { kind: 'created', payment: payment(55, 'created') });
    for (const kind of ['unavailable', 'not-found', 'failed'] as const) {
      expect(applyStartOutcome(created, { kind }, 10_000)).toEqual({
        at: 'start-failed',
        reader: barReader,
        cashier: alice,
        paymentId: 55,
        totalCents: 1335,
        reason: kind,
      });
    }
  });

  it('handles already-paid and cancelled directly from start', () => {
    const created = applyCreateOutcome(sending, { kind: 'created', payment: payment(55, 'created') });
    expect(applyStartOutcome(created, { kind: 'already-paid' }, 10_000)).toEqual({
      at: 'paid',
      reader: barReader,
      paymentId: 55,
      totalCents: 1335,
      afterCancel: false,
    });
    expect(applyStartOutcome(created, { kind: 'cancelled' }, 10_000)).toEqual(IDLE_CARD_PAYMENT);
  });

  it('ignores startSendingState and applyCreateOutcome outside their valid states', () => {
    expect(startSendingState(IDLE_CARD_PAYMENT, alice, 1335)).toBe(IDLE_CARD_PAYMENT);
    expect(startSendingState({ at: 'picking-reader' }, alice, 1335)).toEqual({
      at: 'picking-reader',
    });

    expect(
      applyCreateOutcome(IDLE_CARD_PAYMENT, { kind: 'created', payment: payment(55, 'created') }),
    ).toBe(IDLE_CARD_PAYMENT);
    expect(applyCreateOutcome(picking, { kind: 'failed' })).toBe(picking);

    const created = applyCreateOutcome(sending, { kind: 'created', payment: payment(55, 'created') });
    expect(
      applyCreateOutcome(created, { kind: 'created', payment: payment(56, 'created') }),
    ).toBe(created);
  });

  it('handles applyStartOutcome guards for idle, paid, non-sending, and null paymentId', () => {
    const paid: TerminalPaymentState = {
      at: 'paid',
      reader: barReader,
      paymentId: 55,
      totalCents: 1335,
      afterCancel: false,
    };
    const waiting: TerminalPaymentState = {
      at: 'waiting',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
      startedAt: 10_000,
      timedOut: false,
    };
    const createFailed: TerminalPaymentState = {
      at: 'start-failed',
      reader: barReader,
      cashier: alice,
      paymentId: null,
      totalCents: 1335,
      reason: 'failed',
    };

    expect(applyStartOutcome(IDLE_CARD_PAYMENT, { kind: 'started' }, 10_000)).toBe(
      IDLE_CARD_PAYMENT,
    );
    expect(applyStartOutcome(paid, { kind: 'cancelled' }, 10_000)).toBe(paid);
    expect(applyStartOutcome(sending, { kind: 'started' }, 10_000)).toBe(sending);

    expect(applyStartOutcome(waiting, { kind: 'already-paid' }, 10_000)).toEqual(paid);
    expect(applyStartOutcome(createFailed, { kind: 'already-paid' }, 10_000)).toBe(createFailed);
    expect(applyStartOutcome(picking, { kind: 'already-paid' }, 10_000)).toBe(picking);
    expect(applyStartOutcome(waiting, { kind: 'cancelled' }, 10_000)).toEqual(IDLE_CARD_PAYMENT);
    expect(applyStartOutcome(waiting, { kind: 'started' }, 10_000)).toBe(waiting);
    expect(applyStartOutcome(waiting, { kind: 'failed' }, 10_000)).toBe(waiting);
  });
});

describe('60-second waiting timeout and retries', () => {
  const waiting: TerminalPaymentState = {
    at: 'waiting',
    reader: barReader,
    cashier: alice,
    paymentId: 55,
    totalCents: 1335,
    startedAt: 10_000,
    timedOut: false,
  };

  it('unlocks retry only once 60 seconds have passed', () => {
    expect(applyTerminalPaymentTick(waiting, 10_000 + CARD_PAYMENT_TIMEOUT_MS - 1)).toBe(waiting);
    expect(retryCardPaymentState(waiting)).toBe(waiting);

    const timedOut = applyTerminalPaymentTick(waiting, 10_000 + CARD_PAYMENT_TIMEOUT_MS);
    expect(timedOut).toEqual({ ...waiting, timedOut: true });
    expect(applyTerminalPaymentTick(timedOut, 10_000 + CARD_PAYMENT_TIMEOUT_MS + 5_000)).toBe(
      timedOut,
    );

    expect(retryCardPaymentState(timedOut)).toEqual({
      at: 'sending',
      reader: barReader,
      cashier: alice,
      totalCents: 1335,
      paymentId: 55,
    });
  });

  it('retries declined and start-failed with the same paymentId (or null when create failed)', () => {
    const declined: TerminalPaymentState = {
      at: 'declined',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
    };
    expect(retryCardPaymentState(declined)).toEqual({
      at: 'sending',
      reader: barReader,
      cashier: alice,
      totalCents: 1335,
      paymentId: 55,
    });

    const createFailed: TerminalPaymentState = {
      at: 'start-failed',
      reader: barReader,
      cashier: alice,
      paymentId: null,
      totalCents: 1335,
      reason: 'failed',
    };
    expect(retryCardPaymentState(createFailed)).toEqual({
      at: 'sending',
      reader: barReader,
      cashier: alice,
      totalCents: 1335,
      paymentId: null,
    });

    expect(retryCardPaymentState(IDLE_CARD_PAYMENT)).toBe(IDLE_CARD_PAYMENT);
    expect(awaitsAnswer(waiting)).toBe(true);
    expect(awaitsAnswer({ ...waiting, timedOut: true })).toBe(false);
    expect(awaitsAnswer(IDLE_CARD_PAYMENT)).toBe(false);
    expect(applyTerminalPaymentTick(IDLE_CARD_PAYMENT, 100_000)).toBe(IDLE_CARD_PAYMENT);
    expect(applyTerminalPaymentTick(declined, 100_000)).toBe(declined);
  });
});

describe('cancelling and verifying-cancel', () => {
  const waiting: TerminalPaymentState = {
    at: 'waiting',
    reader: barReader,
    cashier: alice,
    paymentId: 55,
    totalCents: 1335,
    startedAt: 10_000,
    timedOut: false,
  };

  it('returns to idle immediately when cancelling before a payment exists', () => {
    expect(cancelCardPaymentState({ at: 'picking-reader' })).toEqual(IDLE_CARD_PAYMENT);
    expect(cancelCardPaymentState({ at: 'picking-cashier', reader: barReader })).toEqual(
      IDLE_CARD_PAYMENT,
    );
    expect(
      cancelCardPaymentState({
        at: 'start-failed',
        reader: barReader,
        cashier: alice,
        paymentId: null,
        totalCents: 1335,
        reason: 'failed',
      }),
    ).toEqual(IDLE_CARD_PAYMENT);
    expect(
      cancelCardPaymentState({ at: 'refused', reader: barReader, reason: 'terms' }),
    ).toEqual(IDLE_CARD_PAYMENT);
  });

  it('cancels declined and start-failed with a paymentId, and ignores non-cancellable states', () => {
    const declined: TerminalPaymentState = {
      at: 'declined',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
    };
    const startFailed: TerminalPaymentState = {
      at: 'start-failed',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
      reason: 'unavailable',
    };
    const cancelling: TerminalPaymentState = {
      at: 'cancelling',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
    };

    expect(cancelCardPaymentState(declined)).toEqual(cancelling);
    expect(cancelCardPaymentState(startFailed)).toEqual(cancelling);
    expect(cancelCardPaymentState(IDLE_CARD_PAYMENT)).toBe(IDLE_CARD_PAYMENT);
    expect(cancelCardPaymentState(cancelling)).toBe(cancelling);
  });

  it('returns to idle when cancel succeeds and paid if the payment settled during cancel', () => {
    const cancelling = cancelCardPaymentState(waiting);
    expect(cancelling.at).toBe('cancelling');
    expect(
      applyCancelOutcome(cancelling, { kind: 'cancelled', payment: payment(55, 'cancelled') }, 20_000),
    ).toEqual(IDLE_CARD_PAYMENT);
    expect(
      applyCancelOutcome(cancelling, { kind: 'cancelled', payment: payment(55, 'paid') }, 20_000),
    ).toEqual({
      at: 'paid',
      reader: barReader,
      paymentId: 55,
      totalCents: 1335,
      afterCancel: true,
    });
    expect(
      applyCancelOutcome(waiting, { kind: 'cancelled', payment: payment(55, 'cancelled') }, 20_000),
    ).toBe(waiting);
  });

  it('enters verifying-cancel when cancel fails and settles on paid or cancelled', () => {
    const cancelling = cancelCardPaymentState(waiting);
    const verifying = applyCancelOutcome(cancelling, { kind: 'failed' }, 20_000);
    expect(verifying).toEqual({
      at: 'verifying-cancel',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
      startedAt: 20_000,
    });

    expect(applyTerminalPaymentUpdate(verifying, payment(55, 'paid'))).toEqual({
      at: 'paid',
      reader: barReader,
      paymentId: 55,
      totalCents: 1335,
      afterCancel: true,
    });

    expect(applyTerminalPaymentUpdate(verifying, payment(55, 'cancelled'))).toEqual(
      IDLE_CARD_PAYMENT,
    );

    expect(applyTerminalPaymentUpdate(verifying, payment(55, 'declined'))).toEqual({
      at: 'declined',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
      cancelFailed: true,
    });
  });

  it('offers try again and cancel when a failed cancel stays unresolved for 60 seconds', () => {
    const cancelling = cancelCardPaymentState(waiting);
    const verifying = applyCancelOutcome(cancelling, { kind: 'failed' }, 20_000);
    expect(applyTerminalPaymentTick(verifying, 20_000 + CARD_PAYMENT_TIMEOUT_MS - 1)).toBe(
      verifying,
    );

    const unresolved = applyTerminalPaymentTick(verifying, 20_000 + CARD_PAYMENT_TIMEOUT_MS);
    expect(unresolved).toEqual({
      ...waiting,
      startedAt: 20_000,
      timedOut: true,
      cancelFailed: true,
    });
    expect(retryCardPaymentState(unresolved).at).toBe('sending');
    expect(cancelCardPaymentState(unresolved).at).toBe('cancelling');
  });

  it('remembers a failed cancel until the cashier tries again', () => {
    const verifying = applyCancelOutcome(
      cancelCardPaymentState(waiting),
      { kind: 'failed' },
      20_000,
    );
    const paidAfterCancel = { at: 'paid', afterCancel: true };
    const timedOut = applyTerminalPaymentTick(verifying, 20_000 + CARD_PAYMENT_TIMEOUT_MS);
    expect(applyTerminalPaymentUpdate(timedOut, payment(55, 'paid'))).toMatchObject(paidAfterCancel);

    const declined = applyTerminalPaymentUpdate(verifying, payment(55, 'declined'));
    expect(declined.at).toBe('declined');
    expect(applyTerminalPaymentUpdate(declined, payment(55, 'paid'))).toMatchObject(paidAfterCancel);

    for (const state of [timedOut, declined]) {
      const retried = applyStartOutcome(retryCardPaymentState(state), { kind: 'started' }, 90_000);
      expect(applyTerminalPaymentUpdate(retried, payment(55, 'paid'))).toMatchObject({
        at: 'paid',
        afterCancel: false,
      });
    }
  });
});

describe('applyTerminalPaymentUpdate', () => {
  const waiting: TerminalPaymentState = {
    at: 'waiting',
    reader: barReader,
    cashier: alice,
    paymentId: 55,
    totalCents: 1335,
    startedAt: 10_000,
    timedOut: false,
  };

  it('ignores updates for another payment id', () => {
    expect(applyTerminalPaymentUpdate(waiting, payment(99, 'paid'))).toBe(waiting);
    expect(applyTerminalPaymentUpdate(waiting, payment(99, 'cancelled'))).toBe(waiting);
  });

  it('guards terminal paid and idle states against stale or out-of-order updates', () => {
    const paid: TerminalPaymentState = {
      at: 'paid',
      reader: barReader,
      paymentId: 55,
      totalCents: 1335,
      afterCancel: false,
    };
    expect(applyTerminalPaymentUpdate(paid, payment(55, 'declined'))).toBe(paid);
    expect(applyTerminalPaymentUpdate(paid, payment(55, 'cancelled'))).toBe(paid);
    expect(applyTerminalPaymentUpdate(paid, payment(55, 'processing'))).toBe(paid);
    expect(applyTerminalPaymentUpdate(IDLE_CARD_PAYMENT, payment(55, 'paid'))).toBe(
      IDLE_CARD_PAYMENT,
    );
    expect(applyTerminalPaymentUpdate({ at: 'picking-reader' }, payment(55, 'paid'))).toEqual({
      at: 'picking-reader',
    });
    expect(
      applyTerminalPaymentUpdate({ at: 'picking-cashier', reader: barReader }, payment(55, 'paid')),
    ).toEqual({ at: 'picking-cashier', reader: barReader });
    expect(
      applyTerminalPaymentUpdate(
        { at: 'refused', reader: barReader, reason: 'terms' },
        payment(55, 'paid'),
      ),
    ).toEqual({ at: 'refused', reader: barReader, reason: 'terms' });

    const sendingWithoutId: TerminalPaymentState = {
      at: 'sending',
      reader: barReader,
      cashier: alice,
      totalCents: 1335,
      paymentId: null,
    };
    expect(applyTerminalPaymentUpdate(sendingWithoutId, payment(55, 'paid'))).toBe(
      sendingWithoutId,
    );
    expect(applyTerminalPaymentUpdate(waiting, payment(55, 'created'))).toBe(waiting);
    expect(applyTerminalPaymentUpdate(waiting, payment(55, 'processing'))).toBe(waiting);

    expect(finishPaidState(paid)).toEqual(IDLE_CARD_PAYMENT);
    expect(finishPaidState(IDLE_CARD_PAYMENT)).toBe(IDLE_CARD_PAYMENT);
    expect(finishPaidState(waiting)).toBe(waiting);
  });

  it('transitions to paid from every active state including cancelling and declined', () => {
    const states: TerminalPaymentState[] = [
      { at: 'sending', reader: barReader, cashier: alice, totalCents: 1335, paymentId: 55 },
      waiting,
      { at: 'declined', reader: barReader, cashier: alice, paymentId: 55, totalCents: 1335 },
      {
        at: 'start-failed',
        reader: barReader,
        cashier: alice,
        paymentId: 55,
        totalCents: 1335,
        reason: 'unavailable',
      },
      { at: 'cancelling', reader: barReader, cashier: alice, paymentId: 55, totalCents: 1335 },
      {
        at: 'verifying-cancel',
        reader: barReader,
        cashier: alice,
        paymentId: 55,
        totalCents: 1335,
        startedAt: 20_000,
      },
    ];
    for (const state of states) {
      expect(applyTerminalPaymentUpdate(state, payment(55, 'paid'))).toEqual({
        at: 'paid',
        reader: barReader,
        paymentId: 55,
        totalCents: 1335,
        afterCancel: state.at === 'cancelling' || state.at === 'verifying-cancel',
      });
    }
  });

  it('ignores duplicate declined events and transitions sending to waiting on processing', () => {
    const declined = applyTerminalPaymentUpdate(waiting, payment(55, 'declined'));
    expect(declined.at).toBe('declined');
    expect(applyTerminalPaymentUpdate(declined, payment(55, 'declined'))).toBe(declined);

    const sending: TerminalPaymentState = {
      at: 'sending',
      reader: barReader,
      cashier: alice,
      totalCents: 1335,
      paymentId: 55,
    };
    expect(applyTerminalPaymentUpdate(sending, payment(55, 'processing'), 22_000)).toEqual({
      at: 'waiting',
      reader: barReader,
      cashier: alice,
      paymentId: 55,
      totalCents: 1335,
      startedAt: 22_000,
      timedOut: false,
    });
  });

  it('ignores the previous decline while a retry is being sent', () => {
    const retrying = retryCardPaymentState(
      applyTerminalPaymentUpdate(waiting, payment(55, 'declined')),
    );
    expect(applyTerminalPaymentUpdate(retrying, payment(55, 'declined'))).toBe(retrying);
    expect(applyStartOutcome(retrying, { kind: 'started' }, 30_000).at).toBe('waiting');
  });

  it('waits for the card when a start without an answer turns out to have reached the reader', () => {
    const sending = retryCardPaymentState(
      applyTerminalPaymentUpdate(waiting, payment(55, 'declined')),
    );
    const unanswered = applyStartOutcome(sending, { kind: 'failed' }, 30_000);
    expect(applyTerminalPaymentUpdate(unanswered, payment(55, 'processing'), 31_000)).toEqual({
      ...waiting,
      startedAt: 31_000,
    });

    const busy = applyStartOutcome(sending, { kind: 'unavailable' }, 30_000);
    expect(applyTerminalPaymentUpdate(busy, payment(55, 'processing'), 31_000)).toBe(busy);
  });

  it('returns activePaymentId for every active state and null otherwise', () => {
    expect(activePaymentId(IDLE_CARD_PAYMENT)).toBeNull();
    expect(activePaymentId({ at: 'picking-reader' })).toBeNull();
    expect(activePaymentId({ at: 'picking-cashier', reader: barReader })).toBeNull();
    expect(activePaymentId({ ...waiting, at: 'paid', afterCancel: false })).toBeNull();
    expect(activePaymentId({ at: 'refused', reader: barReader, reason: 'terms' })).toBeNull();
    expect(activePaymentId(waiting)).toBe(55);
    expect(
      activePaymentId({
        at: 'declined',
        reader: barReader,
        cashier: alice,
        paymentId: 55,
        totalCents: 1335,
      }),
    ).toBe(55);
    expect(
      activePaymentId({
        at: 'start-failed',
        reader: barReader,
        cashier: alice,
        paymentId: null,
        totalCents: 1335,
        reason: 'failed',
      }),
    ).toBeNull();
    expect(
      activePaymentId({
        at: 'cancelling',
        reader: barReader,
        cashier: alice,
        paymentId: 55,
        totalCents: 1335,
      }),
    ).toBe(55);
    expect(
      activePaymentId({
        at: 'verifying-cancel',
        reader: barReader,
        cashier: alice,
        paymentId: 55,
        totalCents: 1335,
        startedAt: 20_000,
      }),
    ).toBe(55);
  });
});

describe('cardPosSaleOf', () => {
  it('maps a paid terminal transaction response to a PosSale entry', () => {
    const response = {
      id: 777,
      version: 1,
      createdAt: '2026-12-24T20:05:00.000Z',
      updatedAt: '2026-12-24T20:05:00.000Z',
      from: { id: 901, firstName: 'Borrel', lastName: '' },
      createdBy: { id: 40, firstName: 'Alice', lastName: 'Jansen' },
      pointOfSale: { id: 7, name: 'Borrel', revision: 1 },
      totalPriceInclVat: { amount: 1335, precision: 2, currency: 'EUR' },
      paidByTerminal: true,
      subTransactions: [
        {
          id: 1,
          to: { id: 900, firstName: 'Borrelcommissie', lastName: '' },
          totalPriceInclVat: { amount: 1335, precision: 2, currency: 'EUR' },
          subTransactionRows: [
            {
              product: { id: 10, name: 'Cola', revision: 1 },
              amount: 2,
              totalPriceInclVat: { amount: 220, precision: 2, currency: 'EUR' },
            },
          ],
        },
      ],
    } as unknown as TransactionResponse;

    expect(cardPosSaleOf(response)).toEqual({
      id: 777,
      version: 1,
      createdAt: '2026-12-24T20:05:00.000Z',
      buyer: { id: 901, name: 'Borrel' },
      cashier: { id: 40, name: 'Alice Jansen', firstName: 'Alice', lastName: 'Jansen' },
      totalCents: 1335,
      products: [{ name: 'Cola', amount: 2 }],
    });
  });

  it('handles missing createdAt, createdBy, and subTransactions', () => {
    const response = {
      id: 778,
      version: 2,
      from: { id: 901, firstName: 'Borrel', lastName: '' },
      createdBy: null,
      totalPriceInclVat: { amount: 110, precision: 2, currency: 'EUR' },
    } as unknown as TransactionResponse;

    expect(cardPosSaleOf(response)).toEqual({
      id: 778,
      version: 2,
      createdAt: '',
      buyer: { id: 901, name: 'Borrel' },
      cashier: null,
      totalCents: 110,
      products: [],
    });
  });
});
