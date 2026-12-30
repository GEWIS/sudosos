// @vitest-environment happy-dom
import type {
  CardReader,
  PointOfSaleWithContainersResponse,
  TerminalPaymentCancelOutcome,
  TerminalPaymentCreateOutcome,
  TerminalPaymentStartOutcome,
  TillPerson,
  TillWork,
  TransactionRequest,
  TransactionResponse,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Coverable } from '../../layouts/covered';
import { associates, container, euros, foundBuyer, pointOfSale, product } from './checkout.fixtures';
import { addProduct, type Order } from './hooks/order.pure';
import type { TerminalPayment } from './hooks/terminal-payment.pure';
import { useCardPayment, type CardPayment, type UseCardPaymentOptions } from './hooks/useCardPayment';
import { useCheckout, type Checkout } from './hooks/useCheckout';
import en from './locales/en.json';
import nl from './locales/nl.json';
import { TillWorkspace } from './workspace';

const api = vi.hoisted(() => ({
  setWork: vi.fn<(work: TillWork) => void>(),
  addSale: vi.fn(),
  readers: vi.fn<() => CardReader[]>(),
  savedReader: vi.fn<() => string | null>(),
  saveReader: vi.fn<(id: string) => void>(),
  create: vi.fn<(transaction: TransactionRequest) => Promise<TerminalPaymentCreateOutcome>>(),
  start: vi.fn<(id: number, readerId: string) => Promise<TerminalPaymentStartOutcome>>(),
  offline: vi.fn<() => boolean>(),
  cancel: vi.fn<(id: number) => Promise<TerminalPaymentCancelOutcome>>(),
  get: vi.fn<(id: number) => Promise<TerminalPayment | null>>(),
  reloadPointOfSale: vi.fn<() => Promise<PointOfSaleWithContainersResponse | null>>(),
  subscribe: vi.fn<(paymentId: number | null, onUpdate: (payment: TerminalPayment) => void) => void>(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useTill: () => ({ posSession: { state: api.offline() ? 'offline' : 'paired' }, work: 'none', idleMsLeft: () => null }),
  useAlcoholTime: () => ({ startsAt: '16:30', answer: null }),
  useTillWork: () => api.setWork,
  useQuickBuy: () => ({ quickBuy: undefined, failed: false }),
  usePosSales: () => ({ sales: [], failed: false, live: true, updatedAt: 0, add: api.addSale }),
  useBuyerSales: () => ({ sales: [], failed: false }),
  useTillBuyer: () => ({ failed: false, reload: vi.fn() }),
  useBuyerSearch: () => ({
    buyers: [foundBuyer(20, 'Elias', 'de Wit')],
    searched: '',
    failed: false,
    reload: vi.fn(),
  }),
  useSelfServiceBuyerSearch: () => ({
    buyers: [],
    searched: '',
    failed: false,
    reload: vi.fn(),
  }),
  useReloadPointOfSale: () => api.reloadPointOfSale,
  useRecordSale: () => vi.fn(),
  useCashiers: () => ({
    associates: associates([
      [40, 'Alice', 'Jansen', 0],
      [41, 'Bob', 'Smit', 1],
    ]),
    failed: false,
    reload: vi.fn(),
  }),
  useCardReaders: (enabled: boolean) => ({
    readers: enabled ? api.readers() : [],
    isLoading: false,
    refetch: vi.fn(),
  }),
  readSavedCardReader: () => api.savedReader(),
  saveCardReader: (id: string) => api.saveReader(id),
  clearSavedCardReader: vi.fn(),
  useTerminalPaymentActions: () => ({
    create: api.create,
    start: api.start,
    cancel: api.cancel,
    get: api.get,
  }),
  useTerminalPaymentUpdates: (
    paymentId: number | null,
    onUpdate: (payment: TerminalPayment) => void,
  ) => {
    api.subscribe(paymentId, onUpdate);
    return { joined: true, status: 'connected' };
  },
}));

const i18n = createSudososI18n({ en: { checkout: en }, nl: { checkout: nl } });
const cola = product(10, 'Cola', 110);
const bitterballen = product(11, 'Bitterballen', 425);
const staffedTill = pointOfSale([container(1, 900, [cola, bitterballen])]);
const selfServiceTill = { ...staffedTill, useAuthentication: true };
const bob = {
  token: 'bob-token',
  user: { id: 41, firstName: 'Bob', lastName: 'Smit' },
  permissions: [],
} as unknown as TillPerson;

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

function makePayment(
  id: number,
  state: string,
  withTransaction = false,
): TerminalPayment {
  const transaction: TransactionResponse | undefined = withTransaction
    ? ({
        id: 777,
        version: 1,
        createdAt: '2026-12-24T20:05:00.000Z',
        updatedAt: '2026-12-24T20:05:00.000Z',
        from: staffedTill.user,
        createdBy: { id: 40, firstName: 'Alice', lastName: 'Jansen' },
        pointOfSale: { id: staffedTill.id, name: staffedTill.name, revision: 1 },
        totalPriceInclVat: euros(535),
        paidByTerminal: true,
        subTransactions: [
          {
            id: 1,
            to: { id: 900, firstName: 'Borrelcommissie', lastName: '' },
            totalPriceInclVat: euros(535),
            subTransactionRows: [
              {
                product: { id: 10, name: 'Cola', revision: 1 },
                amount: 1,
                totalPriceInclVat: euros(110),
              },
              {
                product: { id: 11, name: 'Bitterballen', revision: 1 },
                amount: 1,
                totalPriceInclVat: euros(425),
              },
            ],
          },
        ],
      } as unknown as TransactionResponse)
    : undefined;
  return {
    id,
    version: 1,
    createdAt: '2026-12-24T20:05:00.000Z',
    updatedAt: '2026-12-24T20:05:00.000Z',
    createdBy: { id: 40, firstName: 'Alice', lastName: 'Jansen' },
    state,
    amount: euros(535),
    transaction,
  };
}

let host: HTMLDivElement;
let root: Root;
let sounds: string[];
let latestPaymentId: number | null;
let latestOnUpdate: ((payment: TerminalPayment) => void) | null;
const requestSignIn = vi.fn();

function show(selfService = false, staffed = staffedTill) {
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <Coverable covered={false}>
          <TillWorkspace
            leave={vi.fn()}
            openLinkCard={vi.fn()}
            openSettings={vi.fn()}
            person={bob}
            pointOfSale={selfService ? selfServiceTill : staffed}
            requestSignIn={requestSignIn}
          />
        </Coverable>
      </I18nextProvider>,
    );
  });
}

const queryButton = (name: string) =>
  [...host.querySelectorAll('button')].find(
    (each) => (each.getAttribute('aria-label') ?? each.textContent) === name,
  );
function button(name: string): HTMLButtonElement {
  const match = queryButton(name);
  if (!match) throw new Error(`No button "${name}" in: ${host.textContent}`);
  return match;
}
const tile = (name: string) => host.querySelector<HTMLButtonElement>(`[data-product="${name}"]`)!;
const click = (target: HTMLElement) => act(() => target.click());
const press = (name: string) => click(button(name));
const tap = (target: HTMLElement) =>
  act(() => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    Object.defineProperty(event, 'timeStamp', { value: performance.now() });
    target.dispatchEvent(event);
  });
const lines = () => host.querySelectorAll('[data-testid="order-line"]').length;
const text = () => host.textContent ?? '';
const finishClosingMessage = () => {
  const closing = host.querySelector('[role="status"] p[data-state="closed"]');
  expect(closing?.getAttribute('aria-hidden')).toBe('true');
  act(() => closing?.dispatchEvent(new Event('transitionend', { bubbles: true })));
};

async function pushUpdate(payment: TerminalPayment) {
  await act(async () => {
    latestOnUpdate?.(payment);
  });
}

async function flush(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: new Date('2026-12-24T20:00:00.000Z') });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  sounds = [];
  latestPaymentId = null;
  latestOnUpdate = null;

  class FakeAudio {
    constructor(public src: string) {}
    currentTime = 0;
    play() {
      sounds.push(this.src);
      return Promise.resolve();
    }
  }
  vi.stubGlobal('Audio', FakeAudio);

  api.readers.mockReturnValue([barReader]);
  api.savedReader.mockReturnValue(null);
  api.subscribe.mockImplementation((paymentId, onUpdate) => {
    latestPaymentId = paymentId;
    latestOnUpdate = onUpdate;
  });

  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('card payment button visibility', () => {
  it('hides the card button when there are no readers, on self-service, or once a buyer is picked', () => {
    api.readers.mockReturnValue([]);
    show();
    expect(queryButton('Pay by card')).toBeUndefined();

    api.readers.mockReturnValue([barReader]);
    show(true);
    expect(queryButton('Pay by card')).toBeUndefined();

    show(false);
    expect(button('Pay by card').disabled).toBe(true);
    click(tile('Cola'));
    expect(button('Pay by card').disabled).toBe(false);

    click(host.querySelector<HTMLElement>('[data-testid="buyer"]')!);
    click(host.querySelector<HTMLElement>('[data-testid="buyer-row"]')!);
    expect(queryButton('Pay by card')).toBeUndefined();
  });
});

describe('S14 guest card payment flow', () => {
  it('completes declined -> try again on the same payment -> paid, clearing order only on paid', async () => {
    api.create.mockResolvedValue({ kind: 'created', payment: makePayment(55, 'created') });
    api.start.mockResolvedValue({ kind: 'started' });

    show();
    click(tile('Cola'));
    click(tile('Bitterballen'));
    expect(lines()).toBe(2);

    press('Pay by card');
    expect(host.querySelector('[data-testid="cashiers"]')).not.toBeNull();
    expect(api.setWork).toHaveBeenLastCalledWith('sale');

    press('Alice Jansen');
    await flush();

    expect(api.create).toHaveBeenCalledTimes(1);
    const request = api.create.mock.calls[0]![0];
    expect(request.from).toBe(staffedTill.user.id);
    expect(request.createdBy).toBe(40);
    expect(api.start).toHaveBeenCalledWith(55, 'tmr_bar');
    expect(latestPaymentId).toBe(55);
    expect(text()).toContain('Waiting for card on Bar reader');
    expect(lines()).toBe(2);

    await pushUpdate(makePayment(55, 'declined'));
    expect(text()).toContain('Card payment declined');
    expect(sounds).toEqual(['/sounds/sale-failed.wav']);
    expect(lines()).toBe(2);

    await pushUpdate(makePayment(55, 'declined'));
    expect(sounds).toEqual(['/sounds/sale-failed.wav']);

    press('Try again');
    await flush();
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(api.start).toHaveBeenCalledTimes(2);
    expect(api.start).toHaveBeenLastCalledWith(55, 'tmr_bar');

    await pushUpdate(makePayment(55, 'paid', true));
    expect(text()).toContain('Card payment received');
    expect(sounds).toEqual(['/sounds/sale-failed.wav', '/sounds/sale-recorded.wav']);
    expect(lines()).toBe(0);
    expect(api.addSale).toHaveBeenCalledTimes(1);
    expect(latestPaymentId).toBeNull();
    expect(host.querySelector('[data-testid="card-payment"]')).toBeNull();
    expect(api.setWork).toHaveBeenLastCalledWith('none');

    await flush(4_999);
    expect(text()).toContain('Card payment received: \u20ac5.35');
    await flush(1);
    finishClosingMessage();
    expect(text()).not.toContain('Card payment received');
  });

  it('opens a large till on its opening category again after a paid card', async () => {
    api.create.mockResolvedValue({ kind: 'created', payment: makePayment(57, 'created') });
    api.start.mockResolvedValue({ kind: 'started' });
    const beers = Array.from({ length: 15 }, (_, index) =>
      product(100 + index, `Beer ${index}`, 100, { category: { id: 4, name: 'Alcoholic' } }),
    );
    show(false, {
      ...pointOfSale([container(1, 900, [cola, ...beers])]),
      openingCategories: { beforeAlcoholTimeId: 4, fromAlcoholTimeId: 4 },
    });
    const isOpen = () => button('Alcoholic').getAttribute('aria-pressed') === 'true';
    expect(isOpen()).toBe(true);

    press('All');
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();
    expect(isOpen()).toBe(false);
    await pushUpdate(makePayment(57, 'paid', true));
    expect(isOpen()).toBe(true);
  });

  it('takes the next order right after a paid card and hides the message with its first product', async () => {
    api.create.mockResolvedValue({ kind: 'created', payment: makePayment(56, 'created') });
    api.start.mockResolvedValue({ kind: 'started' });

    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();
    await pushUpdate(makePayment(56, 'paid', true));
    expect(text()).toContain('Card payment received: \u20ac1.10');

    click(tile('Bitterballen'));
    expect(lines()).toBe(1);
    finishClosingMessage();
    expect(text()).not.toContain('Card payment received');
    expect(api.setWork).toHaveBeenLastCalledWith('order');
    expect(button('Pay by card').disabled).toBe(false);
  });

  it.each([
    ['paid', 0],
    ['cancelled', 1],
  ])('ignores a tap meant for Cancel when the payment is just %s', async (outcome, kept) => {
    api.create.mockResolvedValue({ kind: 'created', payment: makePayment(57, 'created') });
    api.start.mockResolvedValue({ kind: 'started' });

    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();
    await pushUpdate(makePayment(57, outcome, outcome === 'paid'));

    await flush(300);
    tap(tile('Bitterballen'));
    expect(lines()).toBe(kept);
    expect(text().includes('Card payment received')).toBe(outcome === 'paid');

    await flush(300);
    tap(tile('Bitterballen'));
    expect(lines()).toBe(kept + 1);
  });

  it('takes a tap at once after the cashier closes the card payment themselves', () => {
    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Back');
    tap(tile('Bitterballen'));
    expect(lines()).toBe(2);
  });

  it('handles failed cancel -> verifying-cancel -> paid by clearing order and playing success sound', async () => {
    api.create.mockResolvedValue({ kind: 'created', payment: makePayment(61, 'created') });
    api.start.mockResolvedValue({ kind: 'started' });
    api.cancel.mockResolvedValue({ kind: 'failed' });
    api.get.mockResolvedValue(makePayment(61, 'processing'));

    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();

    press('Cancel');
    await flush();

    expect(api.cancel).toHaveBeenCalledWith(61);
    expect(api.get).toHaveBeenCalledWith(61);
    expect(text()).toContain('Checking whether the card was charged...');
    expect(latestPaymentId).toBe(61);
    expect(lines()).toBe(1);

    await pushUpdate(makePayment(61, 'paid', true));
    expect(text()).toContain('The card was charged anyway');
    expect(text()).not.toContain('Card payment received');
    expect(api.setWork).toHaveBeenLastCalledWith('order');
    await flush(60_000);
    expect(text()).toContain('The card was charged anyway');
    expect(lines()).toBe(0);
    expect(sounds).toEqual(['/sounds/sale-recorded.wav']);
  });

  it('offers Try again and Cancel when a failed cancel stays unresolved for 60 seconds', async () => {
    api.create.mockResolvedValue({ kind: 'created', payment: makePayment(63, 'created') });
    api.start.mockResolvedValue({ kind: 'started' });
    api.cancel.mockResolvedValue({ kind: 'failed' });
    api.get.mockResolvedValue(null);

    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();
    press('Cancel');
    await flush();
    expect(queryButton('Cancel')).toBeUndefined();

    await flush(60_000);
    expect(text()).toContain('No response from the reader?');
    expect(button('Try again')).toBeDefined();

    api.cancel.mockResolvedValue({ kind: 'cancelled', payment: makePayment(63, 'cancelled') });
    press('Cancel');
    await flush();
    expect(host.querySelector('[data-testid="card-payment"]')).toBeNull();
    expect(lines()).toBe(1);
  });

  it('takes a product that is gone out of a refused order and says so', async () => {
    api.create.mockResolvedValue({ kind: 'refused', reason: 'invalid' });
    api.reloadPointOfSale.mockResolvedValue(pointOfSale([container(1, 900, [cola])], 2));

    show();
    click(tile('Cola'));
    click(tile('Bitterballen'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();

    expect(text()).toContain('No longer for sale, so taken out of the order: Bitterballen');
    expect(lines()).toBe(1);
    expect(sounds).toEqual(['/sounds/sale-failed.wav']);
    expect(api.setWork).toHaveBeenLastCalledWith('order');

    api.create.mockResolvedValue({ kind: 'created', payment: makePayment(64, 'created') });
    api.start.mockResolvedValue({ kind: 'started' });
    api.cancel.mockResolvedValue({ kind: 'cancelled', payment: makePayment(64, 'cancelled') });
    press('Pay by card');
    press('Alice Jansen');
    await flush();
    expect(text()).toContain('Waiting for card on Bar reader');
    press('Cancel');
    await flush();
    expect(text()).not.toContain('No longer for sale');
  });

  it('takes nothing out of the order while the next card payment runs', async () => {
    let answerReload: (fresh: PointOfSaleWithContainersResponse) => void = () => {};
    api.reloadPointOfSale.mockReturnValue(
      new Promise((resolve) => {
        answerReload = resolve;
      }),
    );
    api.create.mockResolvedValueOnce({ kind: 'refused', reason: 'invalid' });
    api.create.mockResolvedValueOnce({ kind: 'created', payment: makePayment(65, 'created') });
    api.start.mockResolvedValue({ kind: 'started' });

    show();
    click(tile('Cola'));
    click(tile('Bitterballen'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();
    press('Pay by card');
    press('Alice Jansen');
    await flush();

    await act(async () => answerReload(pointOfSale([container(1, 900, [cola])], 2)));
    expect(text()).toContain('Waiting for card on Bar reader');
    expect(lines()).toBe(2);
  });

  it('closes the buyer picker when a card payment starts', async () => {
    show();
    click(tile('Cola'));
    click(host.querySelector<HTMLElement>('[data-testid="buyer"]')!);
    expect(host.querySelector('[data-testid="buyer-row"]')).not.toBeNull();

    press('Pay by card');
    press('Back');
    expect(host.querySelector('[data-testid="cashiers"]')).toBeNull();
    expect(host.querySelector('[data-testid="buyer-row"]')).toBeNull();
  });

  it('handles failed cancel -> verifying-cancel -> cancelled while keeping the order intact', async () => {
    api.create.mockResolvedValue({ kind: 'created', payment: makePayment(62, 'created') });
    api.start.mockResolvedValue({ kind: 'started' });
    api.cancel.mockResolvedValue({ kind: 'failed' });
    api.get.mockResolvedValue(makePayment(62, 'cancelled'));

    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();

    press('Cancel');
    await flush();

    expect(host.querySelector('[data-testid="card-payment"]')).toBeNull();
    expect(lines()).toBe(1);
    expect(api.setWork).toHaveBeenLastCalledWith('order');
    expect(sounds).toEqual([]);
  });

  it('shows Try again after 60 seconds of waiting and retries the same payment', async () => {
    api.create.mockResolvedValue({ kind: 'created', payment: makePayment(70, 'created') });
    api.start.mockResolvedValue({ kind: 'started' });

    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();

    expect(queryButton('Try again')).toBeUndefined();
    await flush(59_000);
    expect(queryButton('Try again')).toBeUndefined();
    await flush(1_000);
    expect(text()).toContain('No response from the reader?');
    expect(button('Try again')).toBeDefined();

    press('Try again');
    await flush();
    expect(api.start).toHaveBeenCalledTimes(2);
    expect(api.start).toHaveBeenLastCalledWith(70, 'tmr_bar');
  });

  it('says there is no connection and still offers Cancel while it waits', async () => {
    api.create.mockResolvedValue({ kind: 'created', payment: makePayment(70, 'created') });
    api.start.mockResolvedValue({ kind: 'started' });
    api.cancel.mockResolvedValue({ kind: 'failed' });
    api.get.mockResolvedValue(null);

    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();
    api.offline.mockReturnValue(true);
    await flush(60_000);
    expect(text()).toContain('No connection. If the guest pays, this shows by itself.');
    expect(button('Try again').disabled).toBe(true);

    press('Cancel');
    await flush();
    expect(text()).toContain('No connection. The till keeps checking.');

    api.offline.mockReturnValue(false);
    act(() => latestOnUpdate?.(makePayment(70, 'declined')));
    expect(text()).not.toContain('No connection');
    expect(button('Try again').disabled).toBe(false);

    api.offline.mockReturnValue(true);
    show();
    expect(text()).toContain('No connection. Try again when it is back.');
  });

  it('asks for a reader when multiple exist and none is saved, then remembers the choice', async () => {
    api.readers.mockReturnValue([barReader, terraceReader]);
    api.savedReader.mockReturnValue(null);
    api.create.mockResolvedValue({ kind: 'created', payment: makePayment(80, 'created') });
    api.start.mockResolvedValue({ kind: 'started' });

    show();
    click(tile('Cola'));
    press('Pay by card');

    expect(host.querySelector('[data-testid="reader-picker"]')).not.toBeNull();
    const rows = host.querySelectorAll<HTMLButtonElement>('[data-testid="card-reader-row"]');
    expect(rows).toHaveLength(2);
    click(rows[1]!);

    expect(api.saveReader).toHaveBeenCalledWith('tmr_terrace');
    expect(host.querySelector('[data-testid="cashiers"]')).not.toBeNull();

    press('Alice Jansen');
    await flush();
    expect(api.start).toHaveBeenCalledWith(80, 'tmr_terrace');
  });

  it('surfaces reader busy and returns to cashier picker on not-cashier', async () => {
    api.create.mockResolvedValueOnce({ kind: 'refused', reason: 'not-cashier' });
    api.create.mockResolvedValueOnce({ kind: 'created', payment: makePayment(90, 'created') });
    api.start.mockResolvedValueOnce({ kind: 'unavailable' });

    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();

    expect(host.querySelector('[data-testid="cashiers"]')).not.toBeNull();
    expect(text()).toContain('This sale was not allowed for Alice Jansen');
    expect(sounds).toEqual(['/sounds/sale-failed.wav']);

    press('Bob Smit');
    await flush();

    expect(text()).toContain('Reader is busy');
    expect(sounds).toEqual(['/sounds/sale-failed.wav', '/sounds/sale-failed.wav']);
    expect(lines()).toBe(1);
  });

  it('retries create when create fails, then cancels back to idle without calling cancel API', async () => {
    api.create.mockResolvedValueOnce({ kind: 'failed' });
    api.create.mockResolvedValueOnce({ kind: 'failed' });

    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();

    expect(text()).toContain('Could not reach the reader');
    expect(sounds).toEqual(['/sounds/sale-failed.wav']);
    expect(api.start).not.toHaveBeenCalled();

    press('Try again');
    await flush();
    expect(api.create).toHaveBeenCalledTimes(2);
    expect(text()).toContain('Could not reach the reader');

    press('Cancel');
    await flush();
    expect(api.cancel).not.toHaveBeenCalled();
    expect(host.querySelector('[data-testid="card-payment"]')).toBeNull();
    expect(lines()).toBe(1);
    expect(api.setWork).toHaveBeenLastCalledWith('order');
  });

  it('shows reader not found, settles to paid if cancel reports paid, and closes on Done', async () => {
    api.create.mockResolvedValue({ kind: 'created', payment: makePayment(91, 'created') });
    api.start.mockResolvedValue({ kind: 'not-found' });
    api.cancel.mockResolvedValue({
      kind: 'cancelled',
      payment: makePayment(91, 'paid', true),
    });

    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();

    expect(text()).toContain('Reader was not found');
    expect(sounds).toEqual(['/sounds/sale-failed.wav']);

    press('Cancel');
    await flush();
    expect(api.cancel).toHaveBeenCalledWith(91);
    expect(text()).toContain('The card was charged anyway');
    expect(sounds).toEqual(['/sounds/sale-failed.wav', '/sounds/sale-recorded.wav']);
    expect(lines()).toBe(0);
    expect(api.addSale).toHaveBeenCalledTimes(1);

    press('Done');
    expect(host.querySelector('[data-testid="card-payment"]')).toBeNull();
    expect(api.setWork).toHaveBeenLastCalledWith('none');
  });

  it('marks payment paid immediately when create returns a paid payment', async () => {
    api.create.mockResolvedValue({ kind: 'created', payment: makePayment(92, 'paid', true) });

    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();

    expect(api.start).not.toHaveBeenCalled();
    expect(text()).toContain('Card payment received');
    expect(sounds).toEqual(['/sounds/sale-recorded.wav']);
    expect(lines()).toBe(0);
    expect(api.addSale).toHaveBeenCalledTimes(1);
  });

  it('shows refused notice on sign-in and terms refusals, supporting sign-in and close', async () => {
    api.create.mockResolvedValueOnce({ kind: 'refused', reason: 'sign-in' });
    api.create.mockResolvedValueOnce({ kind: 'refused', reason: 'terms' });

    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();

    expect(text()).toContain('Sign in again to complete this transaction.');
    expect(sounds).toEqual(['/sounds/sale-failed.wav']);

    press('Sign in');
    expect(requestSignIn).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid="card-payment"]')).toBeNull();
    expect(lines()).toBe(1);

    press('Pay by card');
    press('Alice Jansen');
    await flush();

    expect(text()).toContain('Accept the terms of service on the website first.');
    press('Back to the order');
    expect(host.querySelector('[data-testid="card-payment"]')).toBeNull();
    expect(lines()).toBe(1);
  });

  it('shows busy reader badge and closes reader picker on Escape while ignoring other keys', () => {
    api.readers.mockReturnValue([barReader, { ...terraceReader, available: false }]);
    api.savedReader.mockReturnValue(null);

    show();
    click(tile('Cola'));
    press('Pay by card');

    const picker = host.querySelector<HTMLElement>('[data-testid="reader-picker"]')!;
    expect(picker).not.toBeNull();
    expect(picker.textContent).toContain('Ready');
    expect(picker.textContent).toContain('Busy');

    const body = picker.querySelector<HTMLElement>('[role="presentation"]')!;
    act(() => {
      body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(host.querySelector('[data-testid="reader-picker"]')).not.toBeNull();

    act(() => {
      body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(host.querySelector('[data-testid="reader-picker"]')).toBeNull();
    expect(api.setWork).toHaveBeenLastCalledWith('order');
  });

  it('ignores late start resolutions after payment settles or a newer payment starts', async () => {
    let finishFirstStart: (outcome: TerminalPaymentStartOutcome) => void = () => {};
    let finishSecondStart: (outcome: TerminalPaymentStartOutcome) => void = () => {};
    let finishThirdStart: (outcome: TerminalPaymentStartOutcome) => void = () => {};

    api.create.mockResolvedValueOnce({ kind: 'created', payment: makePayment(95, 'created') });
    api.start.mockReturnValueOnce(
      new Promise((resolve) => {
        finishFirstStart = resolve;
      }),
    );

    show();
    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();

    await pushUpdate(makePayment(95, 'paid', true));
    expect(text()).toContain('Card payment received');

    await act(async () => finishFirstStart({ kind: 'failed' }));
    expect(text()).toContain('Card payment received');
    expect(host.querySelector('[data-testid="card-payment"]')).toBeNull();

    api.create.mockResolvedValueOnce({ kind: 'created', payment: makePayment(96, 'created') });
    api.start.mockReturnValueOnce(
      new Promise((resolve) => {
        finishSecondStart = resolve;
      }),
    );
    api.create.mockResolvedValueOnce({ kind: 'created', payment: makePayment(97, 'created') });
    api.start.mockReturnValueOnce(
      new Promise((resolve) => {
        finishThirdStart = resolve;
      }),
    );

    click(tile('Cola'));
    press('Pay by card');
    press('Alice Jansen');
    await flush();

    await pushUpdate(makePayment(96, 'cancelled'));
    expect(host.querySelector('[data-testid="card-payment"]')).toBeNull();

    press('Pay by card');
    press('Alice Jansen');
    await flush();

    await act(async () => finishSecondStart({ kind: 'failed' }));
    expect(text()).toContain('Sending to reader...');

    await act(async () => finishThirdStart({ kind: 'started' }));
    expect(text()).toContain('Waiting for card on Bar reader');
  });
});

describe('useCardPayment guards', () => {
  const emptyOrder: Order = { pointOfSale: null, lines: [] };
  const orderWithCola = addProduct(emptyOrder, staffedTill, 1, 10);

  function mountHook(overrides: Partial<UseCardPaymentOptions> = {}) {
    let current!: CardPayment;
    function Harness(props: UseCardPaymentOptions) {
      current = useCardPayment(props);
      return null;
    }
    const baseProps: UseCardPaymentOptions = {
      pointOfSale: staffedTill,
      order: orderWithCola,
      hasBuyer: false,
      onPaid: vi.fn(),
      onInvalidOrder: vi.fn(),
      onWorkChange: vi.fn(),
      ...overrides,
    };
    const renderHook = (nextOverrides: Partial<UseCardPaymentOptions> = {}) => {
      act(() => {
        root.render(<Harness {...baseProps} {...nextOverrides} />);
      });
    };
    renderHook();
    return {
      get: () => current,
      rerender: renderHook,
    };
  }

  it('ignores begin when self-service, buyer is chosen, order is empty, or already active', () => {
    const selfService = mountHook({ pointOfSale: selfServiceTill });
    act(() => selfService.get().begin());
    expect(selfService.get().state.at).toBe('idle');

    const withBuyer = mountHook({ hasBuyer: true });
    act(() => withBuyer.get().begin());
    expect(withBuyer.get().state.at).toBe('idle');

    const empty = mountHook({ order: emptyOrder });
    act(() => empty.get().begin());
    expect(empty.get().state.at).toBe('idle');

    const active = mountHook();
    act(() => active.get().begin());
    expect(active.get().state.at).toBe('picking-cashier');
    act(() => active.get().begin());
    expect(active.get().state.at).toBe('picking-cashier');
  });

  it('ignores pickReader, pickCashier, retry, cancel, and close outside valid states', async () => {
    api.create.mockResolvedValue({ kind: 'failed' });
    const hook = mountHook();

    act(() => {
      hook.get().pickReader(barReader);
      hook.get().pickCashier(40, 'Alice Jansen');
      hook.get().retry();
      hook.get().cancel();
      hook.get().close();
    });
    expect(hook.get().state.at).toBe('idle');

    act(() => hook.get().begin());
    expect(hook.get().state.at).toBe('picking-cashier');

    hook.rerender({ order: emptyOrder });
    act(() => hook.get().pickCashier(40));
    expect(hook.get().state.at).toBe('picking-cashier');

    hook.rerender({ order: orderWithCola });
    act(() => hook.get().pickCashier(40));
    await flush();
    expect(hook.get().state.at).toBe('start-failed');
    expect(api.create).toHaveBeenCalledTimes(1);

    act(() => hook.get().close());
    expect(hook.get().state.at).toBe('start-failed');

    hook.rerender({ order: emptyOrder });
    act(() => hook.get().retry());
    await flush();
    expect(api.create).toHaveBeenCalledTimes(1);
  });

  it('blocks checkout add, remove, and pickBuyer while a card payment is active', () => {
    let checkout!: Checkout;
    function CheckoutHarness() {
      checkout = useCheckout({
        leave: vi.fn(),
        person: bob,
        pointOfSale: staffedTill,
      });
      return null;
    }
    act(() => {
      root.render(
        <Coverable covered={false}>
          <CheckoutHarness />
        </Coverable>,
      );
    });

    act(() => {
      expect(checkout.add({ containerId: 1, productId: 10 })).toBe(true);
    });
    act(() => checkout.cardPayment.begin());
    expect(checkout.cardPayment.isActive).toBe(true);

    act(() => {
      expect(checkout.add({ containerId: 1, productId: 11 })).toBe(false);
      checkout.remove({ containerId: 1, productId: 10, productRevision: 1 });
      checkout.pickBuyer({ id: 20, name: 'Elias de Wit' });
    });
    expect(checkout.order.lines).toHaveLength(1);
    expect(checkout.buyer).toBeNull();
  });
});
