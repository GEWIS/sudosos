import { defineStore } from 'pinia';
import type { CreateTabRequest, StripePaymentTerminalResponse, TabResponse } from '@gewis/sudosos-client';
import { useWebSocketStore } from '@sudosos/sudosos-frontend-common';
import type { Socket } from 'socket.io-client';
import { posApiService } from '@/services/ApiService';
import { useCartStore } from '@/stores/cart.store';
import { describeTerminalLookupFailure, useTerminalPaymentStore } from '@/stores/terminalPayment.store';

/**
 * What the cashier sees while a tab is being paid. Mirrors the phases of a
 * terminal payment: `preparing` while the reader is resolved and the payment
 * is started, `waiting` while the reader asks for a card, then `paid`,
 * `cancelled` or `error`. `stuck` when a payment on this POS's reader is
 * still open in SudoSOS, but could not be started or cancelled: it may still
 * be paid, so it is followed like `waiting`, and the cashier can cancel it.
 */
export type TabPaymentPhase = 'idle' | 'preparing' | 'waiting' | 'stuck' | 'paid' | 'cancelled' | 'error';

/** Phases in which a payment is open on the reader, so it is followed and can be cancelled. */
const isCollecting = (phase: TabPaymentPhase) => phase === 'waiting' || phase === 'stuck';

const STUCK_MESSAGE =
  'A payment for this tab is still open on this terminal. If the group has paid, this updates by itself; ' +
  'otherwise cancel it before trying again.';

/** Socket.IO event the backend emits whenever a tab changes state. */
const TAB_EVENT = 'tab:updated';

/** Room carrying updates for one tab. Underscores only: see terminalPayment.store. */
const roomFor = (id: number): string => `tab:${id}:updates`;

/** Room carrying updates for every tab, used to keep the list of open tabs current. */
const ALL_TABS_ROOM = 'tabs:all';

/** Statuses a tab can have while it still shows as open at the point of sale. */
const isOpen = (tab: TabResponse) => tab.status === 'OPEN' || tab.status === 'LOCKED';

const describePaymentStartFailure = (error: unknown): string => {
  const response = (error as { response?: { status?: number; data?: unknown } })?.response;
  const backendMessage = typeof response?.data === 'string' && response.data.trim() ? response.data : null;

  switch (response?.status) {
    case 422:
      return 'The payment terminal is busy with another payment. Try again once it is free.';
    case 409:
      return backendMessage ?? 'This tab cannot be paid right now.';
    case 502:
      return backendMessage ?? 'The payment terminal did not accept the payment. Please try again.';
    case 503:
      return 'Card payments are not enabled on this SudoSOS server.';
    default:
      return 'The payment terminal did not accept the payment. Please try again.';
  }
};

interface TabState {
  openTabs: TabResponse[];
  openTabsLoaded: boolean;
  /** The tab being paid, as last reported by the backend. */
  payingTab: TabResponse | null;
  phase: TabPaymentPhase;
  errorMessage: string | null;
}

/** Teardown of the active subscription. Module-level for the same reason as in terminalPayment.store. */
let unsubscribe: (() => void) | null = null;

/** Teardown of the open-tabs feed, kept apart from the payment subscription above. */
let unfollowOpenTabs: (() => void) | null = null;

export const useTabStore = defineStore('tab', {
  state: (): TabState => ({
    openTabs: [],
    openTabsLoaded: false,
    payingTab: null,
    phase: 'idle',
    errorMessage: null,
  }),
  getters: {
    /** The open tab whose internal user has the given id, if any. */
    tabForUser(): (userId: number) => TabResponse | undefined {
      return (userId: number) => this.openTabs.find((t) => t.user.id === userId);
    },
  },
  actions: {
    /** Read the tabs that show as open (see {@link isOpen}): `OPEN`, and `LOCKED` while being paid. */
    async fetchOpenTabs(): Promise<TabResponse[]> {
      const [open, locked] = await Promise.all(
        (['OPEN', 'LOCKED'] as const).map((status) => posApiService.tabs.getAllTabs({ status, take: 100 })),
      );
      this.openTabs = [...open.data.records, ...locked.data.records];
      this.openTabsLoaded = true;
      return this.openTabs;
    },

    /**
     * IDs of the internal users of the newest tabs, whatever their status.
     * Tabs are listed newest first, so these cover every tab that a recent
     * transaction can have been sold to.
     */
    async fetchRecentTabUserIds(take = 100): Promise<Set<number>> {
      const res = await posApiService.tabs.getAllTabs({ take });
      return new Set(res.data.records.map((t) => t.user.id));
    },

    /**
     * Keep the open tabs current over the websocket, like the transaction
     * feed: a tab that is opened, charged or paid on any point of sale shows
     * up here. Returns false when there is no websocket connection.
     */
    followOpenTabs(): boolean {
      if (unfollowOpenTabs) return true;

      let socket: Socket;
      try {
        socket = useWebSocketStore().getSocket;
      } catch {
        return false;
      }

      const onUpdate = (tab: TabResponse) => this.applyOpenTabUpdate(tab);
      // Updates sent while disconnected are lost, so read the list again.
      const onConnect = () => {
        socket.emit('subscribe', ALL_TABS_ROOM);
        void this.fetchOpenTabs().catch(() => undefined);
      };

      socket.emit('subscribe', ALL_TABS_ROOM);
      socket.on(TAB_EVENT, onUpdate);
      socket.on('connect', onConnect);

      unfollowOpenTabs = () => {
        socket.off(TAB_EVENT, onUpdate);
        socket.off('connect', onConnect);
        socket.emit('unsubscribe', ALL_TABS_ROOM);
        unfollowOpenTabs = null;
      };
      return true;
    },

    stopFollowingOpenTabs(): void {
      unfollowOpenTabs?.();
    },

    /** Put a tab the backend reported into the open list, or take it out once it is no longer open. */
    applyOpenTabUpdate(tab: TabResponse): void {
      const rest = this.openTabs.filter((t) => t.id !== tab.id);
      const cartStore = useCartStore();

      if (!isOpen(tab)) {
        this.openTabs = rest;
        // Clear a tab that was closed elsewhere so it cannot stay selected or locked in.
        // When this POS's payment modal is settling the tab, let the modal finish its own cleanup.
        if (this.payingTab?.id !== tab.id) {
          if (cartStore.lockedIn?.id === tab.user.id) cartStore.setLockedIn(null);
          if (cartStore.buyer?.id === tab.user.id) void cartStore.setBuyer(null);
        }
        return;
      }

      const index = this.openTabs.findIndex((t) => t.id === tab.id);
      this.openTabs = index === -1 ? [tab, ...rest] : this.openTabs.map((t) => (t.id === tab.id ? tab : t));

      // Keep the cart's displayed balance in sync when another POS charges the selected tab.
      if (cartStore.buyer?.id === tab.user.id) {
        cartStore.buyerBalance = {
          ...tab.outstanding,
          amount: -tab.outstanding.amount,
        };
      }
    },

    async createTab(request: CreateTabRequest): Promise<TabResponse> {
      const res = await posApiService.tabs.createTab({ createTabRequest: request });
      this.applyOpenTabUpdate(res.data);
      return res.data;
    },

    async getTab(id: number): Promise<TabResponse> {
      return posApiService.tabs.getSingleTab({ id }).then((res) => res.data);
    },

    /**
     * Charge the outstanding amount of the tab on the reader next to this POS.
     *
     * Subscribes to the tab's room before the reader is engaged, so a fast
     * contactless tap cannot settle the payment before we listen. The phase
     * stays `preparing` until the backend confirms the reader is collecting:
     * before that, the tab is still `OPEN` and nothing can be cancelled yet.
     */
    async startPayment(tabId: number): Promise<void> {
      this.stopListening();
      this.payingTab = null;
      this.errorMessage = null;
      this.phase = 'preparing';

      let terminal: StripePaymentTerminalResponse;
      try {
        terminal = await useTerminalPaymentStore().resolveTerminal();
      } catch (error) {
        this.phase = 'error';
        this.errorMessage = describeTerminalLookupFailure(error);
        throw error;
      }

      try {
        this.payingTab = await this.getTab(tabId);
      } catch (error) {
        this.phase = 'error';
        this.errorMessage = 'Could not load the tab. Please try again.';
        throw error;
      }

      if (!this.listenFor(tabId)) {
        this.phase = 'error';
        this.errorMessage = 'No connection to SudoSOS, so the payment cannot be followed. Check the network.';
        throw new Error('Cannot follow a tab payment without a websocket connection');
      }

      // A payment left open on this reader (the start failed and could not be
      // cancelled, or the POS was reloaded) is picked up instead of started anew.
      if (this.payingTab.status === 'LOCKED') {
        if (this.payingTab.processedByTerminal === terminal.id) {
          this.phase = 'stuck';
          this.errorMessage = STUCK_MESSAGE;
          await this.reconcile();
          return;
        }
        this.stopListening();
        this.phase = 'error';
        this.errorMessage = 'This tab is being paid on another terminal.';
        throw new Error('Tab is being paid on another terminal');
      }

      let started: TabResponse;
      try {
        const res = await posApiService.tabs.startTabPayment({
          id: tabId,
          payTabRequest: { stripeTerminalId: terminal.id },
        });
        started = res.data;
      } catch (error) {
        const status = (error as { response?: { status?: number } })?.response?.status;
        if (status === 409 || status === 502) {
          void this.fetchOpenTabs().catch(() => undefined);
          // The reader may have refused while the payment could not be
          // cancelled: then the tab is still locked on this reader. Keep
          // following it, so the cashier can cancel it or see it get paid.
          const current = await this.getTab(tabId).catch(() => null);
          // A fast tap may have settled the payment meanwhile.
          if (this.phase !== 'preparing') return;
          if (current?.status === 'LOCKED' && current.processedByTerminal === terminal.id) {
            this.payingTab = current;
            this.phase = 'stuck';
            this.errorMessage = STUCK_MESSAGE;
            throw error;
          }
        }
        this.stopListening();
        this.phase = 'error';
        this.errorMessage = describePaymentStartFailure(error);
        throw error;
      }

      // A fast tap may already have settled the payment (and the modal may
      // have been reset since); only a payment still being prepared moves on.
      if (this.phase !== 'preparing') return;
      this.phase = 'waiting';
      this.applyUpdate(started);
      await this.reconcile();
    },

    /**
     * Apply a state the backend reported for the tab being paid. `PAID` is
     * accepted from the moment we listen, so a fast tap is not missed. A tab
     * that is `OPEN` again is only a cancellation (by the cashier or by
     * Stripe) once the reader was collecting: while the payment is being
     * prepared, the tab is still `OPEN`, and a purchase on another point of
     * sale reports exactly that.
     */
    applyUpdate(tab: TabResponse): void {
      if (tab.id !== this.payingTab?.id) return;
      if (this.phase !== 'preparing' && !isCollecting(this.phase)) return;

      if (tab.status === 'PAID') {
        this.payingTab = tab;
        this.phase = 'paid';
        this.stopListening();
      } else if (isCollecting(this.phase)) {
        this.payingTab = tab;
        if (tab.status === 'OPEN') {
          this.phase = 'cancelled';
          this.stopListening();
        } else if (tab.status !== 'LOCKED') {
          this.phase = 'error';
          this.errorMessage = 'The tab is no longer open for card payment.';
          this.stopListening();
        }
      }
    },

    listenFor(id: number): boolean {
      this.stopListening();

      let socket: Socket;
      try {
        socket = useWebSocketStore().getSocket;
      } catch {
        return false;
      }

      const room = roomFor(id);
      const onUpdate = (tab: TabResponse) => this.applyUpdate(tab);
      const onConnect = () => {
        socket.emit('subscribe', room);
        void this.reconcile();
      };

      socket.emit('subscribe', room);
      socket.on(TAB_EVENT, onUpdate);
      socket.on('connect', onConnect);

      unsubscribe = () => {
        socket.off(TAB_EVENT, onUpdate);
        socket.off('connect', onConnect);
        socket.emit('unsubscribe', room);
        unsubscribe = null;
      };
      return true;
    },

    stopListening(): void {
      unsubscribe?.();
    },

    /** Read the tab's committed state once, to close the gap around subscribing and reconnecting. */
    async reconcile(): Promise<void> {
      if (!isCollecting(this.phase) || !this.payingTab) return;
      try {
        this.applyUpdate(await this.getTab(this.payingTab.id));
      } catch {
        // The subscription is the primary channel; a failed read does not mean the payment is lost.
      }
    },

    /**
     * Cancel the payment in progress, on the reader and in SudoSOS. Reopens the tab.
     *
     * Keeps listening until the backend confirms: when the cancel is refused
     * because the card was just charged, the `PAID` update must still reach
     * the modal, or it would wait forever.
     */
    async cancelPayment(): Promise<void> {
      const tab = this.payingTab;
      if (!tab) return;

      let cancelled: TabResponse;
      try {
        const res = await posApiService.tabs.cancelTabPayment({ id: tab.id });
        cancelled = res.data;
      } catch (error) {
        // The tab may have been paid or reopened meanwhile; settle on what it is now.
        await this.reconcile();
        throw error;
      }

      this.stopListening();
      if (!isCollecting(this.phase)) return;
      this.payingTab = cancelled;
      this.phase = 'cancelled';
    },

    reset(): void {
      this.stopListening();
      this.payingTab = null;
      this.phase = 'idle';
      this.errorMessage = null;
    },
  },
});
