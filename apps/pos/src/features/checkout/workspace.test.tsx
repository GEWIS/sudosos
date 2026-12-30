// @vitest-environment happy-dom
import type { PosSale, TillPerson, TillWork } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Coverable } from '../../layouts/covered';
import { container, pointOfSale, product } from './checkout.fixtures';
import en from './locales/en.json';
import nl from './locales/nl.json';
import { TillWorkspace } from './workspace';

const api = vi.hoisted(() => ({
  work: vi.fn<() => TillWork>(),
  setWork: vi.fn<(work: TillWork) => void>(),
  posSales: vi.fn(),
  buyerSales: vi.fn(),
  buyer: vi.fn(),
  alcoholTime: vi.fn<() => string>(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useTill: () => ({ posSession: { state: 'paired' }, work: api.work(), idleMsLeft: () => null }),
  useAlcoholTime: () => ({ startsAt: api.alcoholTime(), answer: null }),
  useTillWork: () => api.setWork,
  useQuickBuy: () => ({ quickBuy: undefined, failed: false }),
  usePosSales: api.posSales,
  useBuyerSales: api.buyerSales,
  useTillBuyer: api.buyer,
  useReloadPointOfSale: () => vi.fn(),
  useRecordSale: () => vi.fn(),
  mayChargeOthers: () => false,
  useSelfServiceBuyerSearch: () => ({
    buyers: [],
    searched: '',
    failed: false,
    reload: vi.fn(),
  }),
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
const NOW = new Date(2026, 11, 24, 21, 0);

const cola = product(10, 'Cola', 110);
const juice = product(11, 'Apple Juice', 155);
const till = (priceCents = 110, revision = 1) =>
  pointOfSale(
    [container(1, 900, [{ ...cola, priceInclVat: { ...cola.priceInclVat, amount: priceCents } }, juice])],
    revision,
  );

const mila = {
  token: 'mila-token',
  user: { id: 9, firstName: 'Mila', lastName: 'Visser', active: true },
} as TillPerson;

function sale(id: number, buyer: PosSale['buyer'], overrides: Partial<PosSale> = {}): PosSale {
  return {
    id,
    version: 1,
    createdAt: NOW.toISOString(),
    buyer,
    cashier: { id: 40, name: 'Alice Jansen', firstName: 'Alice', lastName: 'Jansen' },
    totalCents: 330,
    products: [{ name: 'Cola Zero', amount: 3 }],
    ...overrides,
  };
}

const elias = { id: 20, name: 'Elias de Wit' };
const list = (sales: PosSale[] | undefined, more: object = {}) => ({
  sales,
  failed: false,
  live: true,
  updatedAt: NOW.getTime(),
  add: vi.fn(),
  ...more,
});

const props = {
  requestSignIn: vi.fn(),
  leave: vi.fn(),
  openSettings: vi.fn(),
  openLinkCard: vi.fn(),
  openDiagnostics: vi.fn(),
};

let host: HTMLDivElement;
let root: Root;

function show({
  selfService = false,
  current = till(),
  covered = false,
  withDiagnostics = true,
}: {
  selfService?: boolean;
  current?: ReturnType<typeof till>;
  covered?: boolean;
  withDiagnostics?: boolean;
} = {}) {
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <Coverable covered={covered}>
          <TillWorkspace
            {...props}
            openDiagnostics={withDiagnostics ? props.openDiagnostics : undefined}
            person={covered ? null : mila}
            pointOfSale={{ ...current, useAuthentication: selfService }}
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
  const found = queryButton(name);
  if (!found) throw new Error(`No button "${name}"`);
  return found;
}
const tile = (name: string) => host.querySelector<HTMLButtonElement>(`[data-product="${name}"]`)!;
const click = (target: HTMLElement) => act(() => target.click());
const lines = () =>
  [...host.querySelectorAll('[data-testid="order-line"]')].map(
    (line) => line.querySelector('[data-testid="line-count"]')!.textContent,
  );
const total = () => host.querySelector('[data-testid="order-total"]')!.textContent;
const text = () => host.textContent ?? '';

function type(target: Element, ...keys: string[]) {
  return keys.map((key) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  api.work.mockReturnValue('none');
  api.alcoholTime.mockReturnValue('16:30');
  api.posSales.mockReturnValue(list([sale(1, elias)]));
  api.buyerSales.mockReturnValue({ sales: [sale(2, { id: 9, name: 'Mila Visser' })], failed: false });
  api.buyer.mockReturnValue({ failed: false, reload: vi.fn() });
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

describe('the order', () => {
  it('counts ten fast taps on a product as ten', () => {
    show();
    act(() => {
      for (let tap = 0; tap < 10; tap += 1) tile('Cola').click();
    });
    expect(lines()).toEqual(['10']);
    expect(total()).toContain('€11.00');
  });

  it('changes with plus and minus, and is empty after the last one', () => {
    show();
    click(tile('Cola'));
    expect(api.setWork).toHaveBeenLastCalledWith('order');
    click(button('Add one Cola'));
    expect(lines()).toEqual(['2']);
    click(button('Remove one Cola'));
    click(button('Remove one Cola'));
    expect(lines()).toEqual([]);
    expect(api.setWork).toHaveBeenLastCalledWith('none');
  });

  it('keeps its prices, and takes the new ones when it is empty', () => {
    show();
    click(tile('Cola'));
    show({ current: till(200, 2) });
    expect(tile('Cola').textContent).toContain('€1.10');
    click(tile('Cola'));
    expect(total()).toContain('€2.20');
    click(button('Remove one Cola'));
    click(button('Remove one Cola'));
    expect(tile('Cola').textContent).toContain('€2.00');
  });

  it('refuses a product someone without debt cannot pay, and says why for a moment', () => {
    api.buyer.mockReturnValue({ balanceCents: 260, canGoIntoDebt: false, failed: false });
    show({ selfService: true });
    click(tile('Cola'));
    click(tile('Cola'));
    expect(tile('Cola').getAttribute('aria-disabled')).toBe('true');
    expect(button('Add one Cola').getAttribute('aria-disabled')).toBe('true');
    click(tile('Cola'));
    expect(lines()).toEqual(['2']);
    expect(text()).toContain('€0.40 left, Cola costs €1.10');
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    const closing = host.querySelector('[role="status"] p[data-state="closed"]');
    expect(closing?.getAttribute('aria-hidden')).toBe('true');
    act(() => closing?.dispatchEvent(new Event('transitionend', { bubbles: true })));
    expect(text()).not.toContain('€0.40 left');
    click(button('Remove one Cola'));
    expect(tile('Cola').getAttribute('aria-disabled')).toBe('false');
    click(tile('Cola'));
    expect(lines()).toEqual(['2']);
  });

  it('dims nothing while the balance is unknown', () => {
    api.buyer.mockReturnValue({ canGoIntoDebt: false, failed: true });
    show({ selfService: true });
    expect(tile('Cola').getAttribute('aria-disabled')).toBe('false');
    click(tile('Cola'));
    expect(lines()).toEqual(['1']);
    expect(text()).toContain('Balance unknown');
  });
});

describe('the panel', () => {
  it('shows the sales of a staffed till until the order has a product', () => {
    show();
    expect(text()).toContain('Recent sales');
    expect(text()).toContain('Elias de Wit');
    expect(text()).toContain('by Alice Jansen');
    expect(text()).toContain('3x Cola Zero');
    expect(text()).toContain('€3.30');
    click(tile('Cola'));
    expect(text()).not.toContain('Elias de Wit');
  });

  it('shows a member their own purchases, asked with their own token', () => {
    show({ selfService: true });
    expect(text()).toContain('Recent purchases');
    expect(text()).not.toContain('Elias de Wit');
    expect(api.buyerSales).toHaveBeenLastCalledWith({ posId: 7, buyerId: 9, person: mila });
    act(() => root.render(null));
    show();
    expect(api.buyerSales).toHaveBeenLastCalledWith({ posId: 7, buyerId: null, person: null });
  });

  it('calls a sale to the account of the till a card payment', () => {
    api.posSales.mockReturnValue(list([sale(1, { id: 901, name: 'Borrel' })]));
    show();
    expect(text()).toContain('Card payment');
  });

  it('keeps old sales after a failure and says it is not live', () => {
    api.posSales.mockReturnValue(list([sale(1, elias)], { failed: true, live: false }));
    show();
    expect(text()).toContain('Elias de Wit');
    expect(text()).toContain('Not live since 21:00');
    expect(text()).not.toContain('Could not load the sales');
  });

  describe('when the last update was yesterday', () => {
    const lastNight = new Date(2026, 11, 23, 23, 10);
    const old = [sale(1, elias, { createdAt: lastNight.toISOString() })];

    it('shows the date of a sale from yesterday, also while live', () => {
      api.posSales.mockReturnValue(list(old, { updatedAt: lastNight.getTime() }));
      show();
      expect(host.querySelector('time')!.textContent).toBe('23 Dec 23:10');
    });

    it('shows since when it is not live, with the date', () => {
      api.posSales.mockReturnValue(list(old, { updatedAt: lastNight.getTime(), live: false }));
      show();
      expect(text()).toMatch(/Not live[^0-9]*23 Dec 23:10/);
    });
  });

  it('adds the date to the sales when the day changes while the screen stays open', () => {
    show();
    expect(host.querySelector('time')!.textContent).toBe('21:00');
    act(() => {
      vi.advanceTimersByTime(3 * 3_600_000);
    });
    expect(host.querySelector('time')!.textContent).toBe('24 Dec 21:00');
  });

  it('names the cashier, also when they are the buyer', () => {
    api.posSales.mockReturnValue(list([sale(1, { id: 40, name: 'Alice Jansen' })]));
    show();
    expect(text()).toContain('by Alice Jansen');
  });

  it('says so when there are no sales to show because loading failed', () => {
    api.posSales.mockReturnValue(list(undefined, { failed: true, live: false, updatedAt: 0 }));
    show();
    expect(text()).toContain('Could not load the sales');
    expect(text()).not.toContain('Not live');
  });
});

describe('searching', () => {
  const tiles = () =>
    [...host.querySelectorAll<HTMLElement>('[data-product]')].map((each) => each.dataset.product);
  const search = (value: string) => {
    const field = host.querySelector('input')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    act(() => {
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it('shows fewer tiles for a name, and all of them after closing the search', () => {
    show();
    const field = host.querySelector<HTMLInputElement>('input[aria-label="Product name"]')!;
    expect(tiles()).toEqual(['Apple Juice', 'Cola']);
    act(() => field.focus());
    search('col');
    expect(tiles()).toEqual(['Cola']);
    click(button('Close search'));
    expect(tiles()).toEqual(['Apple Juice', 'Cola']);
    expect(field.value).toBe('');
    click(button('Close search'));
    expect(button('Close search').getAttribute('aria-hidden')).toBe('true');
  });

  describe('the category a large till opens on', () => {
    const large = {
      ...pointOfSale([
        container(1, 900, [
          ...Array.from({ length: 15 }, (_, index) =>
            product(100 + index, `Soda ${index}`, 100, { category: { id: 3, name: 'Non-alcoholic' } }),
          ),
          product(200, 'Blond', 225, { category: { id: 4, name: 'Alcoholic' } }),
        ]),
      ]),
      openingCategories: { beforeAlcoholTimeId: 3, fromAlcoholTimeId: 4 },
    };
    const isOpen = (name: string) => button(name).getAttribute('aria-pressed') === 'true';

    it('is the one for before alcohol time until then', () => {
      api.alcoholTime.mockReturnValue('21:30');
      show({ selfService: true, current: large });
      expect(isOpen('Non-alcoholic')).toBe(true);
    });

    it('is the one from alcohol time after that', () => {
      api.alcoholTime.mockReturnValue('20:30');
      show({ selfService: true, current: large });
      expect(isOpen('Alcoholic')).toBe(true);
    });

    it('does not change under someone when alcohol time starts', () => {
      api.alcoholTime.mockReturnValue('21:30');
      show({ selfService: true, current: large });
      api.alcoholTime.mockReturnValue('20:30');
      show({ selfService: true, current: large });
      expect(isOpen('Non-alcoholic')).toBe(true);
    });
  });

  it('filters on a category, and shows all tiles after a second tap', () => {
    const snack = product(12, 'Crisps', 90, { category: { id: 2, name: 'Snacks' } });
    show({ current: pointOfSale([container(1, 900, [cola, snack])]) });
    click(button('Snacks'));
    expect(tiles()).toEqual(['Crisps']);
    expect(button('Snacks').getAttribute('aria-pressed')).toBe('true');
    click(button('Snacks'));
    expect(tiles()).toEqual(['Cola', 'Crisps']);
  });
});

describe('the buttons around the order', () => {
  it('lets a member sign out, open Settings and link a card', () => {
    show({ selfService: true });
    expect(host.querySelector('[data-testid="buyer"]')!.textContent).toBe('Mila');
    click(button('Sign out'));
    click(button('Settings'));
    click(button('Link card'));
    expect(props.leave).toHaveBeenCalledTimes(1);
    expect(props.openSettings).toHaveBeenCalledTimes(1);
    expect(props.openLinkCard).toHaveBeenCalledTimes(1);
  });

  it('has no Sign out or Link card on a staffed till', () => {
    show();
    expect(text()).toContain('Borrel');
    expect(text()).toContain('No one');
    expect(queryButton('Settings')).toBeDefined();
    expect(queryButton('Sign out')).toBeUndefined();
    expect(queryButton('Link card')).toBeUndefined();
  });

  it('keeps Settings and Link card closed while a sale runs', () => {
    api.work.mockReturnValue('sale');
    show({ selfService: true });
    expect(button('Settings').disabled).toBe(true);
    expect(button('Link card').disabled).toBe(true);
  });

  it('shows no button that does nothing yet', () => {
    show({ selfService: true });
    click(tile('Cola'));
    expect(queryButton('Checkout')).toBeDefined();
    expect(queryButton('Mila')).toBeUndefined();
  });

  it('opens diagnostics on a 700 ms long-press on Settings without triggering Settings', () => {
    show();
    const settingsBtn = button('Settings');
    act(() => {
      settingsBtn.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }),
      );
      vi.advanceTimersByTime(700);
      settingsBtn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
      settingsBtn.click();
    });
    expect(props.openDiagnostics).toHaveBeenCalledTimes(1);
    expect(props.openSettings).not.toHaveBeenCalled();

    show({ withDiagnostics: false });
    act(() => {
      settingsBtn.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }),
      );
      vi.advanceTimersByTime(700);
      settingsBtn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
      settingsBtn.click();
    });
    expect(props.openSettings).not.toHaveBeenCalled();
  });
});

describe('a card held against the reader', () => {
  const tapCard = () => type(button('Settings'), 'n', 'f', 'c', '0', '4', 'Enter');

  it('presses nothing, also when a button has focus', () => {
    show();
    button('Settings').focus();
    expect(tapCard().at(-1)!.defaultPrevented).toBe(true);
  });

  it('is left to the keypad while the checkout is covered', () => {
    show({ covered: true });
    expect(tapCard().some((event) => event.defaultPrevented)).toBe(false);
  });
});

describe('view-transition markers', () => {
  it('marks card, pane, and rail only while the checkout is visible', () => {
    show({ covered: false });
    expect(host.querySelectorAll('[data-sudosos-till-card]').length).toBe(1);
    expect(host.querySelectorAll('[data-sudosos-till-pane]').length).toBe(1);
    expect(host.querySelectorAll('[data-sudosos-till-rail]').length).toBe(1);

    show({ covered: true });
    expect(host.querySelectorAll('[data-sudosos-till-card]').length).toBe(0);
    expect(host.querySelectorAll('[data-sudosos-till-pane]').length).toBe(0);
    expect(host.querySelectorAll('[data-sudosos-till-rail]').length).toBe(0);
  });
});
