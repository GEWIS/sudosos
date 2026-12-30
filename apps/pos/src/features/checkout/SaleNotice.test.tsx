// @vitest-environment happy-dom
import type {
  PosSale,
  SaleAttempt,
  SaleOutcome,
  SaleRefusal,
  TillPerson,
  TillWork,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Coverable } from '../../layouts/covered';
import { associates, container, foundBuyer, pointOfSale, product } from './checkout.fixtures';
import en from './locales/en.json';
import nl from './locales/nl.json';
import { TillWorkspace } from './workspace';

const api = vi.hoisted(() => ({
  setWork: vi.fn<(work: TillWork) => void>(),
  add: vi.fn(),
  buyer: vi.fn(),
  reloadBuyer: vi.fn(),
  reloadPointOfSale: vi.fn(),
  record: vi.fn(),
  cashiers: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => {
  const { useState } = await import('react');
  return {
    ...(await original<typeof import('@sudosos/api')>()),
    useTill: () => ({ posSession: { state: 'paired' }, work: 'none', idleMsLeft: () => null }),
    useAlcoholTime: () => ({ startsAt: '16:30', answer: null }),
    useTillWork: () => api.setWork,
    useQuickBuy: () => ({ quickBuy: undefined, failed: false }),
    usePosSales: () => ({ sales: [], failed: false, live: true, updatedAt: 0, add: api.add }),
    useBuyerSales: () => ({ sales: [], failed: false }),
    useTillBuyer: api.buyer,
    useBuyerSearch: () => useState({ buyers: found, searched: '', failed: false, reload: vi.fn() })[0],
    useReloadPointOfSale: () => api.reloadPointOfSale,
    useRecordSale: () => api.record,
    useCashiers: api.cashiers,
    useCardReaders: () => ({ readers: [], isLoading: false, refetch: vi.fn() }),
    useTerminalPaymentActions: () => ({
      create: vi.fn(),
      start: vi.fn(),
      cancel: vi.fn(),
      get: vi.fn(),
    }),
    useTerminalPaymentUpdates: () => ({ joined: true, status: 'connected' }),
  };
});

const found = [foundBuyer(20, 'Elias', 'de Wit'), foundBuyer(21, 'Mila', 'Visser')];
const i18n = createSudososI18n({ en: { checkout: en }, nl: { checkout: nl } });
const cola = product(10, 'Cola', 110);
const blond = product(11, 'Blond', 225);
const till = pointOfSale([container(1, 900, [cola, blond])]);
const personOf = (token: string) => ({ token, user: { id: 41, firstName: token } }) as TillPerson;
const bob = personOf('bob-token');

const sale: PosSale = {
  id: 1,
  version: 1,
  createdAt: '2026-12-24T20:00:00.000Z',
  buyer: { id: 20, name: 'Elias de Wit' },
  cashier: null,
  totalCents: 110,
  products: [{ name: 'Cola', amount: 1 }],
};
const recorded: SaleOutcome = { kind: 'recorded', sale };
const noAnswer: SaleOutcome = { kind: 'no-answer' };
const refusedFor = (reason: SaleRefusal): SaleOutcome => ({ kind: 'refused', reason });

let host: HTMLDivElement;
let root: Root;
let sent: Array<{ attempt: SaleAttempt; person: TillPerson; answer: (outcome: SaleOutcome) => void }>;
let sounds: string[];
const requestSignIn = vi.fn();

function show({
  covered = false,
  person = bob,
  current = till,
}: { covered?: boolean; person?: TillPerson; current?: typeof till } = {}) {
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <Coverable covered={covered}>
          <TillWorkspace
            leave={vi.fn()}
            openLinkCard={vi.fn()}
            openSettings={vi.fn()}
            person={covered ? null : person}
            pointOfSale={current}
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
const click = (target: HTMLElement) => act(() => target.click());
const press = (name: string) => click(button(name));
const tile = (name: string) => host.querySelector<HTMLButtonElement>(`[data-product="${name}"]`)!;
const text = () => host.textContent ?? '';
const finishClosingMessage = () => {
  const closing = host.querySelector('[role="status"] p[data-state="closed"]');
  expect(closing?.getAttribute('aria-hidden')).toBe('true');
  act(() => closing?.dispatchEvent(new Event('transitionend', { bubbles: true })));
};
const alertText = () => host.querySelector('[role="alert"]')?.textContent;
const lines = () =>
  [...host.querySelectorAll('[data-testid="order-line"]')].map((line) => line.textContent);
const buyer = () => host.querySelector('[data-testid="buyer"]')!.textContent;
const isPickingCashier = () => host.querySelector('[data-testid="cashiers"]') !== null;
const lastWork = () => api.setWork.mock.lastCall?.[0];

async function answer(outcome: SaleOutcome, index = sent.length - 1) {
  await act(async () => sent[index]!.answer(outcome));
}
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function pickBuyer(name: string) {
  click(host.querySelector<HTMLElement>('[data-testid="buyer"]')!);
  const row = [...host.querySelectorAll<HTMLElement>('[data-testid="buyer-row"]')].find((each) =>
    each.textContent.includes(name),
  );
  click(row!);
}

function orderFor(name: string, ...products: string[]) {
  for (const each of products) click(tile(each));
  pickBuyer(name);
}

function chargeAs(name: string) {
  press('Checkout');
  press(name);
}

function sellCola() {
  orderFor('Elias', 'Cola');
  chargeAs('Alice Jansen');
}

function tapAt(target: HTMLElement, timeStamp: number) {
  const event = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    detail: 1,
    clientX: 300,
    clientY: 250,
  });
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  act(() => {
    target.dispatchEvent(event);
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: new Date(2026, 11, 24, 21, 0) });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  sent = [];
  sounds = [];
  api.record.mockImplementation(
    (attempt: SaleAttempt, person: TillPerson) =>
      new Promise<SaleOutcome>((resolve) => {
        sent.push({ attempt, person, answer: resolve });
      }),
  );
  api.buyer.mockReturnValue({
    balanceCents: 2000,
    canGoIntoDebt: true,
    failed: false,
    reload: api.reloadBuyer,
  });
  api.cashiers.mockReturnValue({
    associates: associates([
      [40, 'Alice', 'Jansen', 0],
      [41, 'Bob', 'Smit', 1],
    ]),
    failed: false,
    reload: vi.fn(),
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (
    this: HTMLMediaElement,
  ) {
    sounds.push(this.src.split('/').at(-1)!);
  });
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

describe('sending a sale', () => {
  it('opens the buyer picker without a buyer, and the cashier picker with one', () => {
    show();
    expect(button('Charge someone').disabled).toBe(true);
    click(tile('Cola'));
    press('Charge someone');
    expect(host.querySelector('[data-testid="buyer-row"]')).not.toBeNull();
    press('Back');
    pickBuyer('Elias');
    press('Checkout');
    expect(isPickingCashier()).toBe(true);
    expect(sent).toHaveLength(0);
    press('Back');
    expect(isPickingCashier()).toBe(false);
    expect(lines()).toHaveLength(1);
  });

  it('sends the order at the tap on a name, with the sign-in of who opened the till', () => {
    show();
    sellCola();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.person).toBe(bob);
    expect(sent[0]!.attempt.request).toMatchObject({
      from: 20,
      createdBy: 40,
      totalPriceInclVat: { amount: 110 },
    });
    expect(lastWork()).toBe('sale');
    expect(text()).toContain('Completing transaction');
    expect(sounds).toEqual([]);
  });

  it.each([
    ['one name', ['Alice Jansen', 'Alice Jansen']],
    ['two names', ['Alice Jansen', 'Bob Smit']],
  ])('sends one request for fast taps on %s, for the first name', (_, names) => {
    show();
    orderFor('Elias', 'Cola');
    press('Checkout');
    const targets = names.map(button);
    act(() => targets.forEach((target) => target.click()));
    expect(sent.map(({ attempt }) => attempt.request.createdBy)).toEqual([40]);
  });

  it('adds nothing for a second tap that lands after a fast answer', async () => {
    show();
    orderFor('Elias', 'Cola');
    press('Checkout');
    tapAt(button('Alice Jansen'), 1_000);
    await answer(recorded);
    tapAt(tile('Cola'), 1_150);
    expect(lines()).toHaveLength(0);
    tapAt(tile('Cola'), 1_300);
    expect(lines()).toHaveLength(1);
  });

  it('counts a fast tap on a name where the row of the buyer was, after a tap on Checkout', () => {
    show();
    click(tile('Cola'));
    press('Charge someone');
    tapAt(host.querySelector<HTMLElement>('[data-testid="buyer-row"]')!, 1_000);
    press('Checkout');
    tapAt(button('Alice Jansen'), 1_300);
    expect(sent).toHaveLength(1);
  });

  it('sends nothing again for a second tap that lands after a fast refusal', async () => {
    show();
    orderFor('Elias', 'Cola');
    press('Checkout');
    for (const start of [1_000, 9_000]) {
      const before = sent.length;
      tapAt(button('Alice Jansen'), start);
      await answer(refusedFor('not-cashier'));
      tapAt(button('Alice Jansen'), start + 150);
      expect(sent).toHaveLength(before + 1);
    }
  });

  it('freezes the order while the sale runs', () => {
    show();
    sellCola();
    expect(button('Add one Cola').disabled).toBe(true);
    expect(button('Remove one Cola').disabled).toBe(true);
    expect(button('Checkout').disabled).toBe(true);
    click(host.querySelector<HTMLElement>('[data-testid="buyer"]')!);
    expect(host.querySelector('[data-testid="buyer-row"]')).toBeNull();
  });

  it('sends nothing when the balance turns out to be too low', () => {
    show();
    orderFor('Elias', 'Cola');
    press('Checkout');
    api.buyer.mockReturnValue({ balanceCents: 100, canGoIntoDebt: false, failed: false });
    show();
    press('Alice Jansen');
    expect(sent).toHaveLength(0);
    expect(isPickingCashier()).toBe(false);
    expect(text()).toContain('€0.10 is missing');
    expect(button('Checkout').disabled).toBe(true);
  });

  it('closes the cashier picker when the checkout is covered', () => {
    show();
    orderFor('Elias', 'Cola');
    press('Checkout');
    show({ covered: true });
    show();
    expect(isPickingCashier()).toBe(false);
    chargeAs('Alice Jansen');
    expect(sent).toHaveLength(1);
  });
});

describe('a recorded sale', () => {
  it('is added to the history and heard, and the till is ready for the next buyer', async () => {
    show();
    sellCola();
    await answer(recorded);
    expect(api.add).toHaveBeenCalledExactlyOnceWith(sale);
    expect(sounds).toEqual(['sale-recorded.wav']);
    expect(lines()).toHaveLength(0);
    expect(buyer()).toBe('No one');
    expect(isPickingCashier()).toBe(false);
    expect(lastWork()).toBe('none');
    expect(text()).toContain('Transaction complete: Elias de Wit, €1.10');
    await wait(5_000);
    finishClosingMessage();
    expect(text()).not.toContain('Transaction complete');
  });

  it('keeps a locked buyer, with a new balance', async () => {
    show();
    orderFor('Elias', 'Cola');
    press('Keep this buyer after the sale');
    chargeAs('Alice Jansen');
    await answer(recorded);
    expect(buyer()).toBe('Elias de Wit');
    expect(button('Keep this buyer after the sale').getAttribute('aria-pressed')).toBe('true');
    expect(api.reloadBuyer).toHaveBeenCalledTimes(1);
  });

  it('returns to the locked fallback buyer after a sale for another buyer', async () => {
    show();
    pickBuyer('Elias');
    press('Keep this buyer after the sale');
    orderFor('Mila', 'Cola');
    expect(buyer()).toContain('Mila Visser');
    expect(buyer()).toContain('Returns to Elias de Wit');
    expect(button('Return to locked buyer Elias de Wit').getAttribute('aria-pressed')).toBe(
      'false',
    );
    chargeAs('Alice Jansen');
    await answer({
      kind: 'recorded',
      sale: { ...sale, id: 2, buyer: { id: 21, name: 'Mila Visser' } },
    });
    expect(buyer()).toBe('Elias de Wit');
    expect(button('Keep this buyer after the sale').getAttribute('aria-pressed')).toBe('true');
  });

  it('cancels the cashier picker and returns to the locked buyer when lock is tapped while overriding', () => {
    show();
    pickBuyer('Elias');
    press('Keep this buyer after the sale');
    orderFor('Mila', 'Cola');
    press('Checkout');
    expect(isPickingCashier()).toBe(true);
    press('Return to locked buyer Elias de Wit');
    expect(isPickingCashier()).toBe(false);
    expect(buyer()).toBe('Elias de Wit');
    expect(button('Keep this buyer after the sale').getAttribute('aria-pressed')).toBe('true');
  });

  it('does not reload a buyer that was released after the sale', async () => {
    show();
    sellCola();
    await answer(recorded);
    expect(api.reloadBuyer).not.toHaveBeenCalled();
  });

  it('clears a too-expensive message on checkout so the sale confirmation shows', async () => {
    api.buyer.mockReturnValue({ balanceCents: 200, canGoIntoDebt: false, failed: false });
    show();
    orderFor('Elias', 'Cola');
    click(tile('Blond'));
    expect(text()).toContain('€0.90 left, Blond costs €2.25');
    chargeAs('Alice Jansen');
    finishClosingMessage();
    expect(text()).not.toContain('Blond costs');
    await answer(recorded);
    expect(text()).toContain('Transaction complete: Elias de Wit, €1.10');
  });

  it('gives the same order a new key the next time', async () => {
    show();
    sellCola();
    await answer(recorded);
    sellCola();
    expect(sent[1]!.attempt.request).toEqual(sent[0]!.attempt.request);
    expect(sent[1]!.attempt.key).not.toBe(sent[0]!.attempt.key);
  });

  it.each([
    ['is refused', () => Promise.reject(new Error('No touch yet'))],
    [
      'throws',
      () => {
        throw new Error('No audio');
      },
    ],
  ])('is the same when its sound %s', async (_, play) => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);
    show();
    sellCola();
    await answer(recorded);
    expect(lines()).toHaveLength(0);
    expect(text()).toContain('Transaction complete');
    sellCola();
    await answer(refusedFor('insufficient-balance'));
    expect(alertText()).toContain('does not have enough balance');
    expect(lines()).toHaveLength(1);
  });
});

describe('a refused sale', () => {
  const kept = [
    ['insufficient-balance', 'Elias de Wit does not have enough balance.'],
    ['terms', 'Accept the terms of service on the website first. Then sign in here again.'],
    ['sign-in', 'Sign in again to complete this transaction.'],
    ['maintenance', 'SudoSOS is in maintenance. Try again later.'],
  ] as const;

  it.each(kept)('%s says so and keeps the order and the buyer', async (reason, message) => {
    show();
    sellCola();
    await answer(refusedFor(reason));
    expect(alertText()).toContain(message);
    expect(sounds).toEqual(['sale-failed.wav']);
    expect(lastWork()).toBe('order');
    expect(isPickingCashier()).toBe(false);
    press('Back to the order');
    expect(alertText()).toBeUndefined();
    expect(lines()).toHaveLength(1);
    expect(buyer()).toBe('Elias de Wit');
    chargeAs('Alice Jansen');
    expect(sent[1]!.attempt).toEqual(sent[0]!.attempt);
  });

  it('insufficient-balance loads the balance again', async () => {
    show();
    sellCola();
    await answer(refusedFor('insufficient-balance'));
    expect(api.reloadBuyer).toHaveBeenCalledTimes(1);
  });

  it.each(['terms', 'sign-in'] as const)('%s asks for a sign-in', async (reason) => {
    show();
    sellCola();
    await answer(refusedFor(reason));
    press('Sign in');
    expect(requestSignIn).toHaveBeenCalledTimes(1);
    show({ covered: true });
    show({ person: personOf('alice-token') });
    expect(alertText()).toBeUndefined();
    expect(lines()).toHaveLength(1);
    chargeAs('Alice Jansen');
    expect(sent[1]!.person.token).toBe('alice-token');
  });

  it('not-cashier goes back to the cashier picker, where another name can be tapped', async () => {
    show();
    sellCola();
    await answer(refusedFor('not-cashier'));
    expect(isPickingCashier()).toBe(true);
    expect(alertText()).toBe(
      'This sale was not allowed for Alice Jansen or for who opened the till.',
    );
    expect(sounds).toEqual(['sale-failed.wav']);
    press('Sign in');
    expect(requestSignIn).toHaveBeenCalledTimes(1);
    press('Bob Smit');
    expect(alertText()).toBeUndefined();
    expect(sent[1]!.attempt.request.createdBy).toBe(41);
    expect(sent[1]!.attempt.key).not.toBe(sent[0]!.attempt.key);
    await answer(refusedFor('not-cashier'));
    press('Back');
    expect(isPickingCashier()).toBe(false);
    expect(lines()).toHaveLength(1);
  });

  it('not-cashier still names the cashier after they disappear from the list', async () => {
    show();
    sellCola();
    api.cashiers.mockReturnValue({
      associates: associates([[41, 'Bob', 'Smit', 1]]),
      failed: false,
      reload: vi.fn(),
    });
    await answer(refusedFor('not-cashier'));
    expect(alertText()).toBe(
      'This sale was not allowed for Alice Jansen or for who opened the till.',
    );
  });

  it.each(['not-cashier', 'terms', 'sign-in'] as const)(
    'still shows %s when the workspace was covered during the request',
    async (reason) => {
      show();
      sellCola();
      show({ covered: true });
      show({ person: personOf('alice-token') });
      await answer(refusedFor(reason));
      expect(alertText()).toBeDefined();
      expect(isPickingCashier()).toBe(reason === 'not-cashier');
    },
  );

  it('clears a maintenance refusal once the maintenance cover ends', async () => {
    show();
    sellCola();
    await answer(refusedFor('maintenance'));
    expect(alertText()).toContain('SudoSOS is in maintenance');
    show({ covered: true });
    show();
    expect(alertText()).toBeUndefined();
  });

  it('invalid takes out what is gone and names it', async () => {
    let load!: (fresh: typeof till) => void;
    api.reloadPointOfSale.mockReturnValue(new Promise((resolve) => (load = resolve)));
    show();
    orderFor('Elias', 'Cola', 'Blond');
    chargeAs('Alice Jansen');
    await answer(refusedFor('invalid'));
    expect(alertText()).toContain('Checking what changed');
    expect(api.reloadBuyer).toHaveBeenCalledTimes(1);
    await act(async () => load(pointOfSale([container(1, 900, [cola])], 2)));
    expect(alertText()).toContain('No longer for sale, so taken out of the order: Blond');
    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toContain('Cola');
    expect(sent).toHaveLength(1);
    expect(lastWork()).toBe('order');
  });

  it('invalid names a line that is taken out after the notice was closed', async () => {
    let load!: (fresh: typeof till) => void;
    api.reloadPointOfSale.mockReturnValue(new Promise((resolve) => (load = resolve)));
    show();
    orderFor('Elias', 'Blond');
    chargeAs('Alice Jansen');
    await answer(refusedFor('invalid'));
    press('Back to the order');
    await act(async () => load(pointOfSale([container(1, 900, [cola])], 2)));
    expect(alertText()).toContain('taken out of the order: Blond');
    expect(lines()).toHaveLength(0);
    expect(lastWork()).toBe('none');
    expect(queryButton('Close')).toBeDefined();
  });

  it('invalid never changes an order that is being recorded', async () => {
    let load!: (fresh: typeof till) => void;
    api.reloadPointOfSale.mockReturnValue(new Promise((resolve) => (load = resolve)));
    show();
    orderFor('Elias', 'Cola', 'Blond');
    chargeAs('Alice Jansen');
    await answer(refusedFor('invalid'));
    chargeAs('Alice Jansen');
    await act(async () => load(pointOfSale([container(1, 900, [cola])], 2)));
    expect(lines()).toHaveLength(2);
    expect(lastWork()).toBe('sale');
  });

  it.each([
    ['nothing changed', till],
    ['the till cannot be loaded', null],
  ])('invalid gives the possible reasons when %s', async (_, fresh) => {
    api.reloadPointOfSale.mockResolvedValue(fresh);
    show();
    sellCola();
    await answer(refusedFor('invalid'));
    expect(alertText()).toContain(
      'This sale was refused. The buyer, the cashier or a seller may be inactive or may not have accepted the terms.',
    );
    expect(lines()).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });

  it('deleted clears the order, and the same order gets a new key', async () => {
    show();
    sellCola();
    await answer(refusedFor('deleted'));
    expect(alertText()).toContain('This transaction was completed and deleted since');
    expect(sounds).toEqual(['sale-failed.wav']);
    expect(lines()).toHaveLength(0);
    expect(lastWork()).toBe('none');
    press('Close');
    sellCola();
    expect(sent[1]!.attempt.key).not.toBe(sent[0]!.attempt.key);
  });
});

describe('a sale without an answer', () => {
  async function loseAnswer() {
    show();
    sellCola();
    await answer(noAnswer);
  }

  it('is sent again every 3 seconds after the last answer, one at a time', async () => {
    await loseAnswer();
    expect(text()).toContain('Checking whether the transaction was completed');
    expect(sounds).toEqual([]);
    expect(lastWork()).toBe('sale');
    await wait(2_999);
    expect(sent).toHaveLength(1);
    await wait(1);
    expect(sent).toHaveLength(2);
    await wait(9_000);
    expect(sent).toHaveLength(2);
    await answer(noAnswer);
    await wait(2_999);
    expect(sent).toHaveLength(2);
    await wait(1);
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map(({ attempt }) => attempt)).size).toBe(1);
    expect(sounds).toEqual([]);
    await answer(recorded);
    expect(sounds).toEqual(['sale-recorded.wav']);
    expect(lines()).toHaveLength(0);
    expect(buyer()).toBe('No one');
    await wait(60_000);
    expect(sent).toHaveLength(3);
  });

  it('goes on through maintenance, and can still be refused', async () => {
    await loseAnswer();
    await wait(3_000);
    await answer(refusedFor('maintenance'));
    expect(text()).toContain('Checking whether the transaction was completed');
    expect(sounds).toEqual([]);
    await wait(3_000);
    await answer(refusedFor('insufficient-balance'));
    expect(alertText()).toContain('does not have enough balance');
    expect(sounds).toEqual(['sale-failed.wav']);
    expect(lines()).toHaveLength(1);
  });

  it.each(['sign-in', 'terms'] as const)(
    '%s waits for a sign-in, and goes on with the same attempt for whoever that is',
    async (reason) => {
      await loseAnswer();
      await wait(3_000);
      await answer(refusedFor(reason));
      expect(text()).toContain('Sign in again to go on');
      expect(sounds).toEqual([]);
      await wait(30_000);
      expect(sent).toHaveLength(2);
      press('Sign in');
      expect(requestSignIn).toHaveBeenCalledTimes(1);
      show({ covered: true });
      await wait(30_000);
      expect(sent).toHaveLength(2);
      const alice = personOf('alice-token');
      show({ person: alice });
      expect(text()).not.toContain('Sign in again to go on');
      await wait(3_000);
      expect(sent).toHaveLength(3);
      expect(sent[2]!.attempt).toBe(sent[0]!.attempt);
      expect(sent[2]!.person).toBe(alice);
      await answer(recorded);
      expect(lines()).toHaveLength(0);
    },
  );

  it('says to look at the recent sales, and clears the order when the check is stopped', async () => {
    await loseAnswer();
    expect(text()).toContain('Look in the recent sales before you enter it again');
    await wait(3_000);
    press('Stop checking');
    expect(lines()).toHaveLength(0);
    expect(buyer()).toBe('No one');
    expect(lastWork()).toBe('none');
    expect(text()).toContain('Look in the recent sales first');
    expect(text()).toContain('Elias de Wit, €1.10');
    await wait(30_000);
    expect(sent).toHaveLength(2);
    sellCola();
    expect(sent[2]!.attempt.key).not.toBe(sent[0]!.attempt.key);
    finishClosingMessage();
    expect(text()).not.toContain('Look in the recent sales first');

    await answer(recorded, 1);
    expect(api.add).toHaveBeenCalledTimes(1);
    expect(sounds).toEqual([]);
    expect(lines()).toHaveLength(1);
    expect(lastWork()).toBe('sale');
    await answer(recorded, 2);
    expect(lines()).toHaveLength(0);
  });

  it('still asks for a sign-in when a checking repeat answers after an earlier cover', async () => {
    await loseAnswer();
    await wait(3_000);
    show({ covered: true });
    show({ person: personOf('alice-token') });
    await answer(refusedFor('sign-in'));
    expect(text()).toContain('Sign in again to go on');
    await wait(30_000);
    expect(sent).toHaveLength(2);
  });

  it('ignores a stale refusal after stopping and skips reloading when another buyer is picked', async () => {
    await loseAnswer();
    await wait(3_000);
    press('Stop checking');
    api.reloadBuyer.mockClear();

    pickBuyer('Mila');
    await answer(recorded, 1);
    expect(api.reloadBuyer).not.toHaveBeenCalled();

    orderFor('Elias', 'Cola');
    chargeAs('Alice Jansen');
    await answer(noAnswer);
    await wait(3_000);
    press('Stop checking');
    api.reloadBuyer.mockClear();
    await answer(refusedFor('insufficient-balance'));
    expect(api.reloadBuyer).not.toHaveBeenCalled();
  });

  it('reloads a locked buyer balance on a staffed till without showing a self-service balance banner', async () => {
    api.reloadBuyer.mockImplementation((onBalance?: (cents: number | undefined) => void) => {
      onBalance?.(1890);
    });
    show();
    orderFor('Elias', 'Cola');
    press('Keep this buyer after the sale');
    chargeAs('Alice Jansen');
    await answer(recorded);
    expect(api.reloadBuyer).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain('New balance');
  });

  it('starts no new order on the till', async () => {
    await loseAnswer();
    expect(host.querySelector('[data-testid="product-grid"]')!.closest('[inert]')).not.toBeNull();
    click(tile('Blond'));
    expect(lines()).toHaveLength(1);
    expect(button('Checkout').disabled).toBe(true);
  });
});

it('makes no sound for an answer after the workspace is gone', async () => {
  show();
  sellCola();
  act(() => root.render(null));
  await answer(recorded);
  expect(sounds).toEqual([]);
});

describe('the category of a large till', () => {
  const large = {
    ...pointOfSale([
      container(1, 900, [
        ...Array.from({ length: 15 }, (_, index) =>
          product(100 + index, `Beer ${index}`, 100, { category: { id: 4, name: 'Alcoholic' } }),
        ),
        product(200, 'Crisps', 90, { category: { id: 5, name: 'Snacks' } }),
      ]),
    ]),
    openingCategories: { beforeAlcoholTimeId: 4, fromAlcoholTimeId: 4 },
  };
  const isOpen = (name: string) => button(name).getAttribute('aria-pressed') === 'true';

  beforeEach(() => {
    show({ current: large });
    expect(isOpen('Alcoholic')).toBe(true);
    press('Snacks');
    orderFor('Elias', 'Crisps');
    chargeAs('Alice Jansen');
  });

  it('goes back to the opening category after a sale', async () => {
    await answer(recorded);
    expect(isOpen('Alcoholic')).toBe(true);
  });

  it('stays where it was when the sale is refused', async () => {
    await answer(refusedFor('insufficient-balance'));
    press('Back to the order');
    expect(isOpen('Snacks')).toBe(true);
  });
});
