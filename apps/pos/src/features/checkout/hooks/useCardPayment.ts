import {
  readSavedCardReader,
  saveCardReader,
  useCardReaders,
  useTerminalPaymentActions,
  useTerminalPaymentUpdates,
  type CardReader,
  type PointOfSaleWithContainersResponse,
  type TransactionResponse,
} from '@sudosos/api';
import { useLatest, useRepeat, useSound } from '@sudosos/ui';
import { useRef, useState } from 'react';
import { cartTotalCents } from './cart.pure';
import type { Order } from './order.pure';
import { saleRequestOf } from './sale-request.pure';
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
  finishPaidState,
  IDLE_CARD_PAYMENT,
  retryCardPaymentState,
  startSendingState,
  type CardCashier,
  type TerminalPayment,
  type TerminalPaymentState,
} from './terminal-payment.pure';

const WAIT_TICK_MS = 1_000;

export type PaidCard = Pick<
  Extract<TerminalPaymentState, { at: 'paid' }>,
  'paymentId' | 'totalCents' | 'afterCancel'
>;

export interface UseCardPaymentOptions {
  pointOfSale: PointOfSaleWithContainersResponse;
  order: Order;
  hasBuyer: boolean;
  onPaid: (paid: PaidCard, transaction?: TransactionResponse) => void;
  onInvalidOrder: (isPaying: () => boolean) => void;
  onWorkChange: (active: boolean) => void;
}

export function useCardPayment({
  pointOfSale,
  order,
  hasBuyer,
  onPaid,
  onInvalidOrder,
  onWorkChange,
}: UseCardPaymentOptions) {
  const selfService = pointOfSale.useAuthentication;
  const { readers, isLoading: isLoadingReaders, refetch: refetchReaders } = useCardReaders(
    !selfService,
  );
  const actions = useTerminalPaymentActions();
  const recordedSound = useSound('/sounds/sale-recorded.wav');
  const failedSound = useSound('/sounds/sale-failed.wav');
  const [state, setState] = useState<TerminalPaymentState>(IDLE_CARD_PAYMENT);
  const stateRef = useRef(state);
  const [closedByAnswerAt, setClosedByAnswerAt] = useState<number | null>(null);
  const readContext = useLatest({
    pointOfSale,
    order,
    hasBuyer,
    readers,
    onPaid,
    onInvalidOrder,
    onWorkChange,
  });

  const show = (next: TerminalPaymentState) => {
    stateRef.current = next;
    setState(next);
  };

  const transition = (next: TerminalPaymentState, paidTransaction?: TransactionResponse) => {
    const prev = stateRef.current;
    if (next === prev) return;
    const needsScreen = next.at !== 'paid' || next.afterCancel;
    const shown = needsScreen ? next : IDLE_CARD_PAYMENT;
    show(shown);
    if (shown.at === 'idle') setClosedByAnswerAt(performance.now());

    const { onPaid: handlePaid, onWorkChange: handleWorkChange } = readContext();

    if (next.at === 'paid') {
      recordedSound.play();
      handlePaid(next, paidTransaction);
      return;
    }

    const enteredFailure =
      (prev.at !== 'declined' && next.at === 'declined') ||
      (prev.at !== 'start-failed' && next.at === 'start-failed') ||
      (prev.at !== 'refused' && next.at === 'refused') ||
      (next.at === 'picking-cashier' &&
        next.refusal === 'not-cashier' &&
        !(prev.at === 'picking-cashier' && prev.refusal === 'not-cashier'));
    if (enteredFailure) failedSound.play();

    if (prev.at === 'idle' && next.at !== 'idle') handleWorkChange(true);
    else if (prev.at !== 'idle' && next.at === 'idle') handleWorkChange(false);
  };

  const onServerUpdate = (payment: TerminalPayment) => {
    transition(applyTerminalPaymentUpdate(stateRef.current, payment, Date.now()), payment.transaction);
  };

  useTerminalPaymentUpdates(activePaymentId(state), onServerUpdate);

  useRepeat(awaitsAnswer(state) ? WAIT_TICK_MS : null, () => {
    transition(applyTerminalPaymentTick(stateRef.current, Date.now()));
  });

  const runStart = async (paymentId: number, readerId: string) => {
    const outcome = await actions.start(paymentId, readerId);
    const current = stateRef.current;
    if (current.at === 'idle' || current.at === 'paid') return;
    if ('paymentId' in current && current.paymentId !== null && current.paymentId !== paymentId) {
      return;
    }
    transition(applyStartOutcome(current, outcome, Date.now()));
  };

  const runCreateAndStart = async (reader: CardReader, cashier: CardCashier) => {
    const { order: currentOrder, pointOfSale: currentPos } = readContext();
    if (currentOrder.lines.length === 0) return;
    const request = saleRequestOf(currentOrder, currentPos.user.id, cashier.id);
    const createOutcome = await actions.create(request);
    const afterCreate = applyCreateOutcome(stateRef.current, createOutcome);
    transition(afterCreate);
    if (createOutcome.kind === 'refused' && createOutcome.reason === 'invalid') {
      readContext().onInvalidOrder(() => stateRef.current.at !== 'idle');
      return;
    }
    if (
      createOutcome.kind === 'created' &&
      afterCreate.at === 'sending' &&
      afterCreate.paymentId !== null
    ) {
      if (createOutcome.payment.state === 'paid') {
        transition(
          applyTerminalPaymentUpdate(afterCreate, createOutcome.payment, Date.now()),
          createOutcome.payment.transaction,
        );
        return;
      }
      await runStart(createOutcome.payment.id, reader.id);
    }
  };

  const begin = () => {
    const {
      order: currentOrder,
      hasBuyer: buyerChosen,
      readers: availableReaders,
      pointOfSale: currentPos,
    } = readContext();
    if (
      currentPos.useAuthentication ||
      buyerChosen ||
      currentOrder.lines.length === 0 ||
      stateRef.current.at !== 'idle'
    ) {
      return;
    }
    transition(beginCardPaymentState(availableReaders, readSavedCardReader()));
  };

  const pickReader = (reader: CardReader) => {
    if (stateRef.current.at !== 'picking-reader') return;
    saveCardReader(reader.id);
    transition({ at: 'picking-cashier', reader });
  };

  const pickCashier = (cashierId: number, cashierName?: string) => {
    const current = stateRef.current;
    const { order: currentOrder } = readContext();
    if (current.at !== 'picking-cashier' || currentOrder.lines.length === 0) return;
    const cashier: CardCashier = { id: cashierId, name: cashierName ?? '' };
    const totalCents = cartTotalCents(currentOrder.lines);
    const sending = startSendingState(current, cashier, totalCents);
    transition(sending);
    void runCreateAndStart(current.reader, cashier);
  };

  const retry = () => {
    const current = stateRef.current;
    const next = retryCardPaymentState(current);
    if (next === current || next.at !== 'sending') return;
    transition(next);
    if (next.paymentId !== null) void runStart(next.paymentId, next.reader.id);
    else void runCreateAndStart(next.reader, next.cashier);
  };

  const closeByTap = (next: TerminalPaymentState) => {
    show(next);
    readContext().onWorkChange(false);
  };

  const cancel = () => {
    const current = stateRef.current;
    const next = cancelCardPaymentState(current);
    if (next === current) return;
    if (next.at !== 'cancelling') {
      closeByTap(next);
      return;
    }
    transition(next);
    const { paymentId } = next;
    void (async () => {
      const outcome = await actions.cancel(paymentId);
      const afterCancel = applyCancelOutcome(stateRef.current, outcome, Date.now());
      transition(
        afterCancel,
        outcome.kind === 'cancelled' ? outcome.payment.transaction : undefined,
      );
      if (outcome.kind === 'failed' && afterCancel.at === 'verifying-cancel') {
        const fetched = await actions.get(paymentId);
        if (fetched !== null) {
          transition(
            applyTerminalPaymentUpdate(stateRef.current, fetched, Date.now()),
            fetched.transaction,
          );
        }
      }
    })();
  };

  const close = () => {
    const current = stateRef.current;
    if (current.at === 'paid') {
      closeByTap(finishPaidState(current));
      return;
    }
    if (
      current.at === 'picking-reader' ||
      current.at === 'picking-cashier' ||
      current.at === 'refused'
    ) {
      closeByTap(IDLE_CARD_PAYMENT);
    }
  };

  return {
    state,
    readers,
    isLoadingReaders,
    refetchReaders,
    canPayByCard: !selfService && readers.length > 0,
    isActive: state.at !== 'idle',
    closedByAnswerAt,
    begin,
    pickReader,
    pickCashier,
    retry,
    cancel,
    close,
  };
}

export type CardPayment = ReturnType<typeof useCardPayment>;
