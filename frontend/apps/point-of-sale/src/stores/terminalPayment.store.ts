import { defineStore } from 'pinia';
import type { StripePaymentTerminalResponse, TerminalPaymentResponse, TransactionRequest } from '@gewis/sudosos-client';
import { useWebSocketStore } from '@sudosos/sudosos-frontend-common';
import type { Socket } from 'socket.io-client';
import { posApiService } from '@/services/ApiService';

/**
 * Mirror of the backend's TerminalPaymentState. The generated client types
 * `state` as a bare string, so the union lives here.
 */
export type TerminalPaymentState = 'created' | 'processing' | 'declined' | 'paid' | 'cancelled';

/**
 * What the cashier is currently looking at: `preparing` while we resolve the
 * reader and register the payment, `waiting` once the reader is asking for a
 * card and we're polling for the result, then `paid` or `cancelled` once
 * Stripe or the cashier settles it. `declined` when the card is refused: the
 * payment is still open, so the cashier sends it to the reader again or
 * cancels it.
 */
export type TerminalPaymentPhase = 'idle' | 'preparing' | 'waiting' | 'paid' | 'cancelled' | 'declined' | 'error';

/**
 * Thrown when we cannot decide which reader to send a payment to. A POS is
 * assumed to have exactly one reader next to it; anything else needs a human.
 */
export class TerminalUnavailableError extends Error {
  public readonly reason: 'none' | 'multiple';

  public constructor(public readonly available: number) {
    super(`Expected exactly one available Stripe terminal, found ${available}`);
    this.name = 'TerminalUnavailableError';
    this.reason = available === 0 ? 'none' : 'multiple';
  }
}

/** Socket.IO event the backend emits whenever a terminal payment changes state. */
const TERMINAL_PAYMENT_EVENT = 'terminal_payment:updated';

/**
 * Room carrying updates for one payment. Underscores are load-bearing: the
 * backend parses room names as `[a-z_]+:{id}:[a-z_]+`, so a hyphenated variant
 * silently fails to parse and nothing is ever delivered.
 */
const roomFor = (id: number): string => `terminal_payment:${id}:updates`;

/** Phase to show once the backend reports a payment state it will not leave again. */
const SETTLED_PHASE: Partial<Record<string, TerminalPaymentPhase>> = {
  paid: 'paid',
  cancelled: 'cancelled',
};

const statusOf = (error: unknown): number | undefined =>
  (error as { response?: { status?: number } })?.response?.status;

/**
 * Turn a failed terminal lookup into something a cashier can act on.
 *
 * The whole /terminal-payments router only exists when the server has Stripe
 * configured, so a 404 here means card payments are switched off rather than
 * that a reader is missing.
 */
const describeTerminalLookupFailure = (error: unknown): string => {
  if (error instanceof TerminalUnavailableError) {
    return error.reason === 'none'
      ? 'No payment terminal is available. Is it switched on and connected?'
      : `Found ${error.available} available payment terminals, so it is unclear which one to use. Ask a bar manager to sort this out.`;
  }

  if (statusOf(error) === 404) {
    return 'Card payments are not enabled on this SudoSOS server.';
  }

  return 'Could not reach the payment terminal.';
};

interface TerminalPaymentState_ {
  payment: TerminalPaymentResponse | null;
  phase: TerminalPaymentPhase;
  errorMessage: string | null;
}

/**
 * The active subscription's teardown. Deliberately module-level rather than
 * store state: it is not data, and keeping listeners out of the store stops
 * Pinia devtools from trying to serialise them.
 */
let unsubscribe: (() => void) | null = null;

export const useTerminalPaymentStore = defineStore('terminalPayment', {
  state: (): TerminalPaymentState_ => ({
    payment: null,
    phase: 'idle',
    errorMessage: null,
  }),
  getters: {
    getPayment(): TerminalPaymentResponse | null {
      return this.payment;
    },
    /** The backend's state for the active payment, narrowed from the client's bare string. */
    paymentState(): TerminalPaymentState | null {
      return (this.payment?.state as TerminalPaymentState | undefined) ?? null;
    },
    /** True while the reader is busy and the cashier can only wait or cancel. */
    isWaiting(): boolean {
      return this.phase === 'waiting';
    },
    /**
     * True while the payment is still open in the backend, so its updates are
     * followed. A declined payment can still be paid: by a retry, or because
     * Stripe settles the declined attempt after all.
     */
    isFollowing(): boolean {
      return this.phase === 'waiting' || this.phase === 'declined';
    },
  },
  actions: {
    /**
     * Resolve the single available Stripe reader for this POS.
     * @throws {TerminalUnavailableError} when there is not exactly one.
     */
    async resolveTerminal(): Promise<StripePaymentTerminalResponse> {
      const terminals = await posApiService.terminalPayments.getStripeTerminals().then((res) => res.data);
      const available = terminals.filter((t) => t.available);

      if (available.length !== 1) {
        throw new TerminalUnavailableError(available.length);
      }

      return available[0];
    },

    /**
     * Register the transaction as a terminal payment and push it to the reader.
     *
     * The reader is resolved *before* the payment is created: creating one
     * leaves a temporary transaction and a Stripe payment intent behind, so we
     * only do that once we know there is somewhere to send it. If handing the
     * payment to the reader then fails, the just-created payment is cancelled
     * so it does not linger in `created` forever.
     */
    async startPayment(request: TransactionRequest): Promise<void> {
      this.stopListening();
      this.payment = null;
      this.errorMessage = null;
      this.phase = 'preparing';

      let terminal: StripePaymentTerminalResponse;
      try {
        terminal = await this.resolveTerminal();
      } catch (error) {
        this.phase = 'error';
        this.errorMessage = describeTerminalLookupFailure(error);
        throw error;
      }

      const payment = await posApiService.terminalPayments
        .createTerminalPayment({ createTerminalPaymentRequest: { transaction: request } })
        .then((res) => res.data);
      this.payment = payment;

      // Subscribe before the reader is engaged. The backend emits `processing`
      // from the same request that starts the payment, and a contactless tap can
      // settle it within a second, so listening afterwards can miss both.
      this.phase = 'waiting';
      if (!this.listenFor(payment.id)) {
        await this.cancelPayment().catch(() => undefined);
        this.phase = 'error';
        this.errorMessage = 'No connection to SudoSOS, so the payment cannot be followed. Check the network.';
        throw new Error('Cannot follow a terminal payment without a websocket connection');
      }

      try {
        await posApiService.terminalPayments.startTerminalPayment({
          id: payment.id,
          processTerminalPaymentRequest: { stripeTerminalId: terminal.id },
        });
      } catch (error) {
        // Nothing is on the reader, so drop the payment rather than leaving it
        // dangling and holding a Stripe payment intent open.
        await this.cancelPayment().catch(() => undefined);
        this.stopListening();
        this.phase = 'error';
        this.errorMessage = 'The payment terminal did not accept the payment. Please try again.';
        throw error;
      }

      // Covers the window between subscribing and the room join completing.
      await this.reconcile();
    },

    /**
     * Send a declined payment to the reader again. The backend keeps the same
     * payment and Stripe payment intent, so the cart does not have to be
     * rebuilt. The subscription from the first attempt is still active.
     *
     * Keeps the phase at `declined` while the request runs (the button shows a
     * spinner), so a failed retry never bounces the phase or triggers a false
     * decline toast, and a concurrent settlement cannot be overwritten.
     */
    async retryPayment(): Promise<void> {
      const payment = this.payment;
      if (this.phase !== 'declined' || !payment) return;
      this.errorMessage = null;

      const isStillDeclined = () => this.phase === 'declined' && this.payment?.id === payment.id;

      let terminal: StripePaymentTerminalResponse;
      try {
        terminal = await this.resolveTerminal();
      } catch (error) {
        if (isStillDeclined()) {
          this.errorMessage = describeTerminalLookupFailure(error);
        }
        throw error;
      }

      if (!isStillDeclined()) return;

      try {
        await posApiService.terminalPayments.startTerminalPayment({
          id: payment.id,
          processTerminalPaymentRequest: { stripeTerminalId: terminal.id },
        });
      } catch (error) {
        await this.reconcile();
        if (isStillDeclined()) {
          this.errorMessage = 'The payment terminal did not accept the payment. Please try again.';
        }
        throw error;
      }

      if (isStillDeclined() && this.payment?.version === payment.version) {
        this.phase = 'waiting';
      }

      await this.reconcile();
    },

    /**
     * Apply a state the backend reported for the active payment.
     *
     * Ignores updates for any other payment, strictly older versions (e.g. an
     * in-flight reconcile overtaken by a newer push), and anything arriving
     * once we have stopped following it, so a late push cannot resurrect a
     * closed dialog.
     */
    applyUpdate(payment: TerminalPaymentResponse): void {
      const current = this.payment;
      if (!this.isFollowing || !current || payment.id !== current.id) return;
      if (payment.version !== undefined && current.version !== undefined && payment.version < current.version) {
        return;
      }

      this.payment = payment;
      if (payment.state === 'processing') {
        this.phase = 'waiting';
        return;
      }

      // Keep listening: the declined payment can still be paid or cancelled.
      if (payment.state === 'declined') {
        this.phase = 'declined';
        return;
      }

      const settledPhase = SETTLED_PHASE[payment.state];
      if (settledPhase) {
        this.phase = settledPhase;
        this.stopListening();
      }
    },

    /**
     * Subscribe to this payment's room and apply pushed state changes.
     *
     * Two fetches remain, both one-shot rather than a loop:
     *  - immediately after subscribing, because joining a room is asynchronous
     *    server-side and a fast reader could settle the payment before the join
     *    completes
     *  - after a reconnect, since anything emitted while the socket was down is
     *    gone for good
     * @param id ID of the payment to follow.
     * @returns False when there is no socket to listen on. Reporting that is
     * left to the caller, which has to undo the payment first -- cancelling
     * moves the phase to `cancelled` and would overwrite an error set here.
     */
    listenFor(id: number): boolean {
      this.stopListening();

      let socket: Socket;
      try {
        socket = useWebSocketStore().getSocket;
      } catch {
        return false;
      }

      const room = roomFor(id);
      const onUpdate = (payment: TerminalPaymentResponse) => this.applyUpdate(payment);
      const onConnect = () => {
        socket.emit('subscribe', room);
        void this.reconcile();
      };

      socket.emit('subscribe', room);
      socket.on(TERMINAL_PAYMENT_EVENT, onUpdate);
      socket.on('connect', onConnect);

      unsubscribe = () => {
        socket.off(TERMINAL_PAYMENT_EVENT, onUpdate);
        socket.off('connect', onConnect);
        socket.emit('unsubscribe', room);
        unsubscribe = null;
      };
      return true;
    },

    stopListening(): void {
      unsubscribe?.();
    },

    /**
     * Read the payment's committed state once, to close the gap around
     * subscribing and reconnecting.
     */
    async reconcile(): Promise<void> {
      if (!this.isFollowing || !this.payment) return;

      try {
        const payment = await posApiService.terminalPayments
          .getSingleTerminalPayment({ id: this.payment.id })
          .then((res) => res.data);
        this.applyUpdate(payment);
      } catch (error) {
        if (!this.isFollowing) return;

        // Once Stripe cancels a payment the backend detaches its temporary
        // transaction, which can drop our POS token out of the `own` relation
        // and make this endpoint 403. Treat losing access, or the payment
        // disappearing, as a cancellation.
        const status = statusOf(error);
        if (status === 403 || status === 404) {
          this.phase = 'cancelled';
          this.stopListening();
        }
        // Anything else is left alone: the subscription is the primary channel
        // and a failed reconcile does not mean the payment is lost.
      }
    },

    /**
     * Cancel the in-flight payment, both on the reader and in SudoSOS. Safe to
     * call when there is nothing to cancel.
     *
     * Keeps listening until the cancellation is confirmed, so a failed cancel
     * never strands the dialog without updates. If the cancel fails because the
     * payment settled some other way in the meantime (e.g. a late `paid` or
     * Stripe-side cancellation), reconciles and returns without throwing.
     */
    async cancelPayment(): Promise<void> {
      const payment = this.payment;
      if (!payment) {
        this.stopListening();
        return;
      }

      let response;
      try {
        response = await posApiService.terminalPayments.cancelTerminalPayment({ id: payment.id });
      } catch (error) {
        await this.reconcile();
        if (!this.isFollowing || this.payment?.id !== payment.id) return;
        throw error;
      }

      if (this.payment?.id === payment.id) {
        this.payment = response.data;
        this.phase = 'cancelled';
        this.stopListening();
      }
    },

    reset(): void {
      this.stopListening();
      this.payment = null;
      this.phase = 'idle';
      this.errorMessage = null;
    },
  },
});
