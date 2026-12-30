// @vitest-environment happy-dom
import type {
  PosSale,
  SaleAttempt,
  SaleOutcome,
  SaleRefusal,
  TillParting,
  TillPerson,
  TillWork,
  UserSearchResponse,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Coverable } from '../../layouts/covered';
import { container, foundBuyer, pointOfSale, product } from './checkout.fixtures';
import en from './locales/en.json';
import nl from './locales/nl.json';
import { TillWorkspace } from './workspace';

const api = vi.hoisted(() => ({
  setWork: vi.fn<(work: TillWork) => void>(),
  idleMsLeft: vi.fn<() => number | null>(),
  add: vi.fn(),
  buyer: vi.fn(),
  quickBuy: vi.fn(),
  buyerSales: vi.fn(),
  reloadBuyer: vi.fn<(onBalance?: (cents: number | undefined) => void) => void>(),
  reloadPointOfSale: vi.fn(),
  record: vi.fn(),
  staffedSearch: vi.fn(),
  selfServiceSearch: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useTill: () => ({ posSession: { state: 'paired' }, work: 'none', idleMsLeft: api.idleMsLeft }),
  useAlcoholTime: () => ({ startsAt: '16:30', answer: null }),
  useTillWork: () => api.setWork,
  useQuickBuy: api.quickBuy,
  usePosSales: () => ({ sales: [], failed: false, live: true, updatedAt: 0, add: api.add }),
  useBuyerSales: api.buyerSales,
  useTillBuyer: api.buyer,
  useReloadPointOfSale: () => api.reloadPointOfSale,
  useRecordSale: () => api.record,
  useBuyerSearch: api.staffedSearch,
  useSelfServiceBuyerSearch: api.selfServiceSearch,
  useCardReaders: () => ({ readers: [], isLoading: false, refetch: vi.fn() }),
  useTerminalPaymentActions: () => ({
    create: vi.fn(),
    start: vi.fn(),
    cancel: vi.fn(),
    get: vi.fn(),
  }),
  useTerminalPaymentUpdates: () => ({ joined: true, status: 'connected' }),
}));

const i18n = createSudososI18n({ en: { checkout: en }, nl: { checkout: nl } });
const cola = product(10, 'Cola', 110);
const juice = product(11, 'Apple Juice', 155);
const selfServiceTill = {
  ...pointOfSale([container(1, 900, [cola, juice])]),
  useAuthentication: true,
};
const staffedTill = { ...selfServiceTill, useAuthentication: false };
const mila = {
  token: 'mila-token',
  user: { id: 21, firstName: 'Mila', lastName: 'Visser' },
  permissions: [{ action: 'create', relation: 'all', resource: 'Transaction', attributes: ['*'] }],
} as unknown as TillPerson;
const invoiceAccount = {
  token: 'invoice-token',
  user: { id: 25, firstName: 'Sponsor', lastName: 'BV' },
  permissions: [{ action: 'create', relation: 'own', resource: 'Transaction', attributes: ['*'] }],
} as unknown as TillPerson;
const eliasRow = foundBuyer(20, 'Elias', 'de Wit', {
  minutesAgo: 2,
  nickname: 'Eli',
  memberId: 13,
  ofAge: false,
});
const milaRow = foundBuyer(21, 'Mila', 'Visser', { memberId: 21 });

const sale: PosSale = {
  id: 9,
  version: 1,
  createdAt: '2026-12-24T20:00:00.000Z',
  buyer: { id: 21, name: 'Mila Visser' },
  cashier: null,
  totalCents: 220,
  products: [{ name: 'Cola', amount: 2 }],
};
const recorded: SaleOutcome = { kind: 'recorded', sale };
const noAnswer: SaleOutcome = { kind: 'no-answer' };
const refusedFor = (reason: SaleRefusal): SaleOutcome => ({ kind: 'refused', reason });

const usuals = {
  personal: true,
  spots: [
    { spot: 0, containerId: 1, productId: 11 },
    { spot: 2, containerId: 1, productId: 10 },
  ],
};

let host: HTMLDivElement;
let root: Root;
let sent: Array<{ attempt: SaleAttempt; person: TillPerson; answer: (outcome: SaleOutcome) => void }>;
let sounds: string[];
const leave = vi.fn<(parting?: TillParting) => void>();

function mockReducedMotion(reduced: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: reduced,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

function show({
  selfService = true,
  person = mila,
  covered = false,
}: { selfService?: boolean; person?: TillPerson | null; covered?: boolean } = {}) {
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <Coverable covered={covered}>
          <TillWorkspace
            leave={leave}
            openLinkCard={vi.fn()}
            openSettings={vi.fn()}
            person={covered ? null : person}
            pointOfSale={selfService ? selfServiceTill : staffedTill}
            requestSignIn={vi.fn()}
          />
        </Coverable>
      </I18nextProvider>,
    );
  });
}

function answerSelfServiceSearch(buyers: UserSearchResponse[] | undefined) {
  api.selfServiceSearch.mockImplementation((_person: TillPerson | null, search: string) => ({
    buyers,
    searched: buyers && search.trim(),
    failed: false,
    reload: vi.fn(),
  }));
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
const click = (target: HTMLElement) => act(() => target.click());
const press = (name: string) => click(button(name));
const tile = (name: string) => host.querySelector<HTMLButtonElement>(`[data-product="${name}"]`)!;
const text = () => host.textContent ?? '';
const flights = () => host.querySelectorAll('[data-testid="flight-item"]');
const total = () => host.querySelector('[data-testid="order-total"]')!.textContent;
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function answer(outcome: SaleOutcome, index = sent.length - 1) {
  await act(async () => sent[index]!.answer(outcome));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mockReducedMotion(false);
  sent = [];
  sounds = [];
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    sounds.push(this.src.split('/').at(-1) ?? '');
    return Promise.resolve();
  });
  api.idleMsLeft.mockReturnValue(30_000);
  api.buyerSales.mockReturnValue({ sales: [], failed: false });
  api.buyer.mockReturnValue({
    balanceCents: 1000,
    canGoIntoDebt: true,
    failed: false,
    reload: api.reloadBuyer,
  });
  api.quickBuy.mockReturnValue({ quickBuy: usuals, failed: false });
  answerSelfServiceSearch([eliasRow, milaRow]);
  api.record.mockImplementation(
    (attempt: SaleAttempt, person: TillPerson) =>
      new Promise<SaleOutcome>((resolve) => sent.push({ attempt, person, answer: resolve })),
  );
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('product flight', () => {
  it('changes the total at the tap before the flight ends, on a non-interactive layer', async () => {
    show();
    const layer = host.querySelector('[data-testid="flight-layer"]')!;
    expect(layer.className).toContain('pointer-events-none');

    click(tile('Cola'));
    expect(total()).toContain('€1.10');
    expect(flights()).toHaveLength(1);

    click(tile('Cola'));
    expect(total()).toContain('€2.20');
    expect(flights()).toHaveLength(2);

    await wait(550);
    expect(flights()).toHaveLength(0);
  });

  it('never flies on a staffed till', () => {
    show({ selfService: false });
    click(tile('Cola'));
    expect(total()).toContain('€1.10');
    expect(flights()).toHaveLength(0);
  });

  it('never flies with reduced motion', () => {
    mockReducedMotion(true);
    show();
    click(tile('Cola'));
    expect(total()).toContain('€1.10');
    expect(flights()).toHaveLength(0);
  });

  it('never flies when a product cannot be afforded', () => {
    api.buyer.mockReturnValue({
      balanceCents: 100,
      canGoIntoDebt: false,
      failed: false,
      reload: api.reloadBuyer,
    });
    show();
    click(tile('Cola'));
    expect(flights()).toHaveLength(0);
    expect(text()).toContain('€1.00 left, Cola costs €1.10');
  });
});

describe('the quick-buy dock', () => {
  const dock = () => host.querySelector('[data-testid="quick-buy-dock"]');
  const spots = () =>
    [...dock()!.querySelectorAll('[data-testid="quick-buy-spot"]')].map(
      (each) => each.querySelector('button')?.getAttribute('aria-label') ?? null,
    );
  const counts = () =>
    [...host.querySelectorAll('[data-testid="tile-count"]')].map((each) => each.textContent);
  const colaSpot = () => button('Cola, €1.10');

  it('shows each product in its own spot and adds it with one tap, counted on the button and the tile', () => {
    show();
    expect(dock()!.getAttribute('aria-label')).toBe('Your usuals');
    expect(spots()).toEqual(['Apple Juice, €1.55', null, 'Cola, €1.10', null, null, null]);

    click(colaSpot());
    expect(total()).toContain('€1.10');
    expect(flights()).toHaveLength(1);
    expect(counts()).toEqual(['1', '1']);

    click(tile('Cola'));
    expect(counts()).toEqual(['2', '2']);
  });

  it('is called popular when it does not use the purchases of the member', () => {
    api.quickBuy.mockReturnValue({ quickBuy: { ...usuals, personal: false }, failed: false });
    show();
    expect(dock()!.getAttribute('aria-label')).toBe('Popular here');
  });

  it('keeps a product that is too expensive in its spot and explains it like a tile', () => {
    api.buyer.mockReturnValue({
      balanceCents: 100,
      canGoIntoDebt: false,
      failed: false,
      reload: api.reloadBuyer,
    });
    show();
    expect(colaSpot().getAttribute('aria-disabled')).toBe('true');
    click(colaSpot());
    expect(text()).toContain('€1.00 left, Cola costs €1.10');
    expect(counts()).toEqual([]);
  });

  it('keeps its six spots while it loads and when it failed, and the grid still sells', () => {
    api.quickBuy.mockReturnValue({ quickBuy: undefined, failed: false });
    show();
    expect(spots()).toHaveLength(6);
    expect(dock()!.getAttribute('aria-busy')).toBe('true');

    api.quickBuy.mockReturnValue({ quickBuy: undefined, failed: true });
    show();
    expect(spots()).toEqual([null, null, null, null, null, null]);
    expect(dock()!.getAttribute('aria-busy')).toBe('false');
    click(tile('Cola'));
    expect(total()).toContain('€1.10');
  });

  it('takes no taps during the countdown', () => {
    show();
    click(colaSpot());
    press('Checkout');
    expect(colaSpot().disabled).toBe(true);
  });

  it('stays the dock of the member who signed in while they charge someone else', () => {
    show();
    const before = spots();
    click(host.querySelector<HTMLElement>('[data-testid="buyer"]')!);
    click(host.querySelector<HTMLElement>('[data-testid="buyer-row"]')!);
    expect(spots()).toEqual(before);
    expect(new Set(api.quickBuy.mock.calls.map(([{ person }]) => person))).toEqual(new Set([mila]));
  });

  it('does not exist on a staffed till, which never asks for one', () => {
    show({ selfService: false });
    expect(dock()).toBeNull();
    expect(api.quickBuy.mock.calls.every(([{ person }]) => person === null)).toBe(true);
  });
});

describe('the time left on the sign-out button', () => {
  const hint = () => {
    const id = button('Sign out').getAttribute('aria-describedby');
    return id === null ? null : document.getElementById(id)!.textContent;
  };
  const isWarning = () => button('Sign out').classList.contains('text-warning');

  it('follows the idle lock, warns in the last ten seconds and starts again at a touch', async () => {
    show();
    expect(hint()).toBe('Signs you out in 30 seconds');

    api.idleMsLeft.mockReturnValue(10_001);
    await wait(250);
    expect(hint()).toBe('Signs you out in 11 seconds');
    expect(isWarning()).toBe(false);

    api.idleMsLeft.mockReturnValue(10_000);
    await wait(250);
    expect(hint()).toBe('Signs you out in 10 seconds');
    expect(isWarning()).toBe(true);

    api.idleMsLeft.mockReturnValue(400);
    await wait(250);
    expect(hint()).toBe('Signs you out in 1 second');

    api.idleMsLeft.mockReturnValue(30_000);
    await wait(250);
    expect(hint()).toBe('Signs you out in 30 seconds');
    expect(isWarning()).toBe(false);
  });

  it('keeps the last number when the lock has just ended the visit', async () => {
    show();
    api.idleMsLeft.mockReturnValue(900);
    await wait(250);
    api.idleMsLeft.mockReturnValue(null);
    await wait(250);
    expect(hint()).toBe('Signs you out in 1 second');
  });

  it('is hidden from the moment the sale is sent, because the lock then waits', async () => {
    show();
    click(tile('Cola'));
    press('Checkout');
    await wait(2_000);
    expect(hint()).toBe('Signs you out in 30 seconds');
    await wait(1_000);
    expect(sent).toHaveLength(1);
    expect(hint()).toBeNull();
    await answer(recorded);
    expect(hint()).toBeNull();
  });

  it('comes back when the sale is refused', async () => {
    show();
    click(tile('Cola'));
    press('Checkout');
    await wait(3_000);
    await answer(refusedFor('insufficient-balance'));
    expect(hint()).toBe('Signs you out in 30 seconds');
  });
});

describe('self-service countdown and sale', () => {
  it('counts down from 3, locks the order, sends at zero, shows the new balance when loaded, and locks', async () => {
    let resolveBalance!: (cents: number | undefined) => void;
    api.reloadBuyer.mockImplementation((onBalance) => {
      resolveBalance = (cents) => onBalance?.(cents);
    });
    show();
    click(tile('Cola'));
    click(tile('Cola'));
    press('Checkout');

    expect(button('Cancel (3)').disabled).toBe(false);
    expect(tile('Cola').disabled).toBe(true);
    expect(button('Remove one Cola').disabled).toBe(true);

    await wait(1_000);
    expect(button('Cancel (2)')).toBeDefined();
    await wait(1_000);
    expect(button('Cancel (1)')).toBeDefined();
    expect(sent).toHaveLength(0);

    await wait(1_000);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.attempt.request.from).toBe(21);
    expect(sent[0]!.attempt.request.createdBy).toBe(21);
    expect(button('Sign out').disabled).toBe(true);

    await answer(recorded);
    expect(sounds).toEqual(['sale-recorded.wav']);
    expect(text()).toContain('Transaction complete: Mila Visser, €2.20');
    expect(text()).not.toContain('New balance');

    act(() => resolveBalance(780));
    expect(text()).toContain('New balance: €7.80');
    expect(leave).not.toHaveBeenCalled();

    await wait(2_000);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('stops the countdown on a second tap and returns to the order', async () => {
    show();
    click(tile('Cola'));
    press('Checkout');
    await wait(1_000);
    press('Cancel (2)');
    expect(button('Checkout')).toBeDefined();
    expect(tile('Cola').disabled).toBe(false);
    await wait(10_000);
    expect(sent).toHaveLength(0);
  });

  it('sends nothing when signing out during the countdown', async () => {
    show();
    click(tile('Cola'));
    press('Checkout');
    await wait(1_500);
    press('Sign out');
    expect(leave).toHaveBeenCalledTimes(1);
    await wait(10_000);
    expect(sent).toHaveLength(0);
  });

  it('locks with the unconfirmed parting message after 15 seconds without an answer', async () => {
    show();
    click(tile('Cola'));
    press('Checkout');
    await wait(3_000);
    await answer(noAnswer);
    expect(text()).toContain('Checking whether the transaction was completed');
    expect(queryButton('Stop checking')).toBeUndefined();

    await wait(14_500);
    expect(leave).not.toHaveBeenCalled();
    await wait(500);
    expect(leave).toHaveBeenCalledExactlyOnceWith('unconfirmed');
  });

  it.each(['terms', 'sign-in', 'maintenance'] as const)(
    'locks with a parting message on %s',
    async (reason) => {
      show();
      click(tile('Cola'));
      press('Checkout');
      await wait(3_000);
      await answer(refusedFor(reason));
      expect(sounds).toEqual(['sale-failed.wav']);
      expect(leave).toHaveBeenCalledExactlyOnceWith(reason);
    },
  );

  it('shows no refusal screen when a self-service sale is refused as not-cashier', async () => {
    show();
    click(tile('Cola'));
    press('Checkout');
    await wait(3_000);
    await answer(refusedFor('not-cashier'));
    expect(sounds).toEqual(['sale-failed.wav']);
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(leave).not.toHaveBeenCalled();
  });
});

describe('self-service charging someone else', () => {
  const buyerHeader = () => host.querySelector<HTMLElement>('[data-testid="buyer"]')!;
  const picker = () => host.querySelector('[role="dialog"]');
  const pickerRows = () => [...host.querySelectorAll<HTMLButtonElement>('[data-testid="buyer-row"]')];
  const orderPanel = () => host.querySelector('[data-testid="order-panel"]')!;

  it('opens the self-service picker without sales or age marks, isolates privacy, and switches back', () => {
    api.buyerSales.mockReturnValue({
      sales: [{ ...sale, id: 77, buyer: { id: 20, name: 'Elias de Wit' } }],
      failed: false,
    });
    api.buyer.mockReturnValue({
      balanceCents: 50,
      canGoIntoDebt: false,
      failed: false,
      reload: api.reloadBuyer,
    });
    show();

    expect(buyerHeader().tagName).toBe('BUTTON');
    expect(queryButton('Link card')).toBeDefined();
    click(buyerHeader());

    expect(picker()).not.toBeNull();
    expect(api.selfServiceSearch).toHaveBeenLastCalledWith(mila, '');
    expect(api.staffedSearch).not.toHaveBeenCalled();
    expect(picker()!.textContent).toContain('Recently charged');
    expect(queryButton('Charge yourself')).toBeUndefined();
    expect(queryButton('Clear buyer')).toBeUndefined();

    const [firstRow] = pickerRows();
    expect(firstRow!.textContent).toContain('Elias "Eli" de Wit');
    expect(firstRow!.textContent).not.toContain('Cola Zero');
    expect(firstRow!.textContent).not.toContain('Alice Jansen');
    expect(firstRow!.textContent).not.toContain('min ago');
    expect(firstRow!.className).not.toContain('border-primary/35');
    expect(picker()!.querySelectorAll('[aria-label="Under 18"]')).toHaveLength(0);

    click(firstRow!);

    expect(picker()).toBeNull();
    expect(queryButton('Link card')).toBeUndefined();
    expect(buyerHeader().tagName).toBe('BUTTON');
    expect(buyerHeader().textContent).toContain('Elias de Wit');
    expect(buyerHeader().textContent).toContain('Change');
    expect(buyerHeader().className).toContain('bg-primary/10');
    expect(api.buyer).toHaveBeenLastCalledWith(null);
    expect(api.buyerSales).toHaveBeenLastCalledWith({ posId: 7, buyerId: null, person: mila });
    expect(orderPanel().textContent).not.toContain('Recent purchases');
    expect(orderPanel().textContent).not.toContain('Elias de Wit');
    expect(total()).not.toContain('Balance');
    expect(total()).not.toContain('After purchase');
    expect(total()).not.toContain('€0.50');
    expect(tile('Cola').getAttribute('aria-disabled')).toBe('false');

    click(tile('Cola'));
    expect(total()).toContain('€1.10');
    expect(total()).not.toContain('After purchase');

    click(buyerHeader());
    expect(queryButton('Charge yourself')).toBeDefined();
    press('Charge yourself');

    expect(picker()).toBeNull();
    expect(buyerHeader().textContent).toBe('Mila');
    expect(queryButton('Link card')).toBeDefined();
    expect(api.buyer).toHaveBeenLastCalledWith(21);
  });

  it('closes the buyer picker at checkout, so nobody is picked while the sale counts down', async () => {
    show();
    click(tile('Cola'));
    click(buyerHeader());
    expect(picker()).not.toBeNull();

    press('Checkout');
    expect(picker()).toBeNull();
    expect(button('Cancel (3)')).toBeDefined();

    await wait(3_000);
    expect(sent[0]!.attempt.request).toMatchObject({ from: 21, createdBy: 21 });
  });

  it('normalizes picking yourself from search back to self-service mode', () => {
    show();
    click(buyerHeader());
    click(pickerRows()[0]!);
    expect(queryButton('Link card')).toBeUndefined();

    click(buyerHeader());
    click(pickerRows()[1]!);
    expect(buyerHeader().textContent).toBe('Mila');
    expect(queryButton('Link card')).toBeDefined();
  });

  it('records the sale with from as the other buyer and createdBy as the signed-in member, without showing a new balance', async () => {
    show();
    click(buyerHeader());
    click(pickerRows()[0]!);
    click(tile('Cola'));
    click(tile('Cola'));
    press('Checkout');

    await wait(3_000);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.person).toBe(mila);
    expect(sent[0]!.attempt.request.from).toBe(20);
    expect(sent[0]!.attempt.request.createdBy).toBe(21);

    await answer({
      kind: 'recorded',
      sale: { ...sale, buyer: { id: 20, name: 'Elias de Wit' } },
    });
    expect(sounds).toEqual(['sale-recorded.wav']);
    expect(api.reloadBuyer).not.toHaveBeenCalled();
    expect(text()).toContain('Transaction complete: Elias de Wit, €2.20');
    expect(text()).not.toContain('New balance');

    await wait(2_000);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('shows the self-service empty state when nobody has been charged before', () => {
    answerSelfServiceSearch([]);
    show();
    click(buyerHeader());
    expect(picker()!.textContent).toContain(
      'You have not charged anyone else yet. Type a name to search.',
    );
  });

  it('clears the picked buyer when the self-service till covers', () => {
    show();
    click(buyerHeader());
    click(pickerRows()[0]!);
    expect(buyerHeader().textContent).toContain('Elias de Wit');

    show({ covered: true });
    show({ covered: false });
    expect(buyerHeader().textContent).toBe('Mila');
    expect(queryButton('Link card')).toBeDefined();
  });

  it('prevents an account without create:all:Transaction from opening the buyer picker', () => {
    show({ person: invoiceAccount });
    expect(buyerHeader().tagName).toBe('DIV');
    click(buyerHeader());
    expect(picker()).toBeNull();
  });
});
