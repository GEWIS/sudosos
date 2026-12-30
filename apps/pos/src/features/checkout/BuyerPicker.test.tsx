// @vitest-environment happy-dom
import type { TillPerson, UserSearchResponse } from '@sudosos/api';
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
  search: vi.fn(),
  selfServiceSearch: vi.fn(),
  mayChargeOthers: vi.fn(),
  buyer: vi.fn(),
  reload: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useTill: () => ({ posSession: { state: 'paired' }, work: 'none', idleMsLeft: () => null }),
  useAlcoholTime: () => ({ startsAt: '16:30', answer: null }),
  useTillWork: () => () => undefined,
  useQuickBuy: () => ({ quickBuy: undefined, failed: false }),
  usePosSales: () => ({ sales: [], failed: false, live: true, updatedAt: 0, add: () => undefined }),
  useBuyerSales: () => ({ sales: [], failed: false }),
  useTillBuyer: api.buyer,
  useReloadPointOfSale: () => vi.fn(),
  useRecordSale: () => vi.fn(),
  useBuyerSearch: api.search,
  useSelfServiceBuyerSearch: api.selfServiceSearch,
  mayChargeOthers: api.mayChargeOthers,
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
const NOW = new Date(2026, 11, 24, 21, 0).getTime();
const till = pointOfSale([container(1, 900, [product(10, 'Cola', 110)])]);
const alice = { token: 'alice-token', user: { id: 40, firstName: 'Alice', lastName: 'Jansen' } } as TillPerson;

const elias = foundBuyer(20, 'Elias', 'de Wit', { minutesAgo: 2, now: NOW, nickname: 'Eli', memberId: 13 });
const robin = foundBuyer(21, 'Robin', 'Smit', { minutesAgo: 25, now: NOW, ofAge: false });
const tess = foundBuyer(22, 'Tess', 'Vos', { acceptedToS: 'NOT_ACCEPTED' });

let host: HTMLDivElement;
let root: Root;

function show({ covered = false, selfService = false } = {}) {
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <Coverable covered={covered}>
          <TillWorkspace
            leave={vi.fn()}
            openLinkCard={vi.fn()}
            openSettings={vi.fn()}
            person={covered ? null : alice}
            pointOfSale={{ ...till, useAuthentication: selfService }}
            requestSignIn={vi.fn()}
          />
        </Coverable>
      </I18nextProvider>,
    );
  });
}

function answer(buyers: UserSearchResponse[] | undefined, more: object = {}) {
  api.search.mockImplementation((_posId: number, search: string) => ({
    buyers,
    searched: buyers && search.trim(),
    failed: false,
    reload: api.reload,
    ...more,
  }));
}

const picker = () => host.querySelector('[role="dialog"]');
const field = () => picker()!.querySelector('input')!;
const rows = () => [...host.querySelectorAll<HTMLButtonElement>('[data-testid="buyer-row"]')];
const names = () => rows().map((row) => row.querySelector('[data-testid="buyer-name"]')!.textContent);
const buyer = () => host.querySelector<HTMLButtonElement>('[data-testid="buyer"]')!;
const total = () => host.querySelector('[data-testid="order-total"]')!.textContent;
const count = () => host.querySelector('[data-testid="line-count"]')?.textContent;
const cola = () => host.querySelector<HTMLButtonElement>('[data-product="Cola"]')!;
const click = (target: HTMLElement) => act(() => target.click());

function button(name: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find(
    (each) => (each.getAttribute('aria-label') ?? each.textContent) === name,
  );
  if (!found) throw new Error(`No button "${name}"`);
  return found;
}

function press(key: string, init: KeyboardEventInit = {}) {
  act(() => {
    field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });
}

function type(value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), value);
  act(() => {
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function pick(name: string) {
  click(buyer());
  click(rows()[names().indexOf(name)]!);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  answer([elias, robin, tess]);
  api.selfServiceSearch.mockReturnValue({
    buyers: [],
    searched: '',
    failed: false,
    reload: api.reload,
  });
  api.mayChargeOthers.mockReturnValue(false);
  api.buyer.mockReturnValue({ balanceCents: 2000, canGoIntoDebt: true, failed: false });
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

describe('the list of buyers', () => {
  it('opens with the focus in the search field, and gives it back to the buyer button', () => {
    show();
    buyer().focus();
    click(buyer());
    expect(document.activeElement).toBe(field());
    expect(api.search).toHaveBeenLastCalledWith(7, '');
    click(button('Back'));
    expect(picker()).toBeNull();
    expect(document.activeElement).toBe(buyer());
  });

  it('shows who someone is and what they last bought here', () => {
    show();
    click(buyer());
    const [row] = rows();
    for (const text of [
      'Elias "Eli" de Wit',
      '13',
      '2 min ago',
      '3x Cola Zero',
      'by Alice Jansen',
    ]) {
      expect(row!.textContent).toContain(text);
    }
  });

  it('changes the text of a row after a live sale, and not the order', () => {
    show();
    click(buyer());
    answer([elias, foundBuyer(21, 'Robin', 'Smit', { minutesAgo: 0, now: NOW, ofAge: false }), tess]);
    show();
    expect(names()).toEqual(['Elias "Eli" de Wit', 'Robin Smit', 'Tess Vos']);
    expect(rows()[1]!.textContent).toContain('now');
  });

  it('keeps saying how long ago a sale was', () => {
    show();
    click(buyer());
    act(() => {
      vi.advanceTimersByTime(3 * 60_000);
    });
    expect(rows()[0]!.textContent).toContain('5 min ago');
  });

  it('dims someone who did not accept the terms, says so and cannot pick them', () => {
    show();
    click(buyer());
    const row = rows()[2]!;
    expect(row.getAttribute('aria-disabled')).toBe('true');
    expect(row.textContent).toContain('Cannot buy: terms not accepted');
    click(row);
    expect(picker()).not.toBeNull();
    expect(buyer().textContent).toBe('No one');
  });

  it('shows no money, also not of the buyer who is picked', () => {
    show();
    pick('Elias "Eli" de Wit');
    click(buyer());
    expect(rows()).toHaveLength(3);
    expect(picker()!.textContent).not.toMatch(/€|20[.,]00/);
  });

  it('says what was searched when nobody is found', () => {
    show();
    click(buyer());
    answer([]);
    type('xyz');
    expect(picker()!.textContent).toContain('Nobody found for “xyz”');
  });

  it('delays the loading skeletons visually and keeps the results list mounted when recent buyers arrive', () => {
    answer(undefined, { searched: undefined });
    show();
    click(buyer());

    const resultsBefore = host.querySelector('[data-testid="buyer-results"]')!;
    const status = resultsBefore.querySelector('[role="status"]')!;
    expect(status.className).toContain('delay-150');
    expect(status.className).toContain('starting:opacity-0');
    expect(resultsBefore.querySelectorAll('[data-testid="buyer-skeleton"]')).toHaveLength(8);

    answer([elias, robin, tess], { searched: '' });
    show();

    const resultsAfterLoad = host.querySelector('[data-testid="buyer-results"]')!;
    expect(resultsAfterLoad).toBe(resultsBefore);
    expect(rows()).toHaveLength(3);

    answer([elias], { searched: 'eli' });
    type('eli');

    const resultsAfterSearch = host.querySelector('[data-testid="buyer-results"]')!;
    expect(resultsAfterSearch).not.toBe(resultsBefore);
  });

  it('formats nicknames when first or last name is empty', () => {
    answer([
      foundBuyer(25, '', 'Jansen', { nickname: 'Jan' }),
      foundBuyer(26, 'Mila', '', { nickname: 'Mi' }),
    ]);
    show();
    click(buyer());
    expect(names()).toEqual(['"Jan" Jansen', 'Mila "Mi"']);
  });

  it('offers another try after a failed search', () => {
    show();
    answer(undefined, { failed: true });
    click(buyer());
    expect(picker()!.textContent).toContain('Could not load the buyers');
    click(button('Try again'));
    expect(api.reload).toHaveBeenCalledTimes(1);
  });
});

describe('under 18', () => {
  const marks = (scope: Element) => scope.querySelectorAll('[aria-label="Under 18"]');

  it('is marked in the list and next to the picked buyer, and for nobody else', () => {
    show();
    click(buyer());
    expect(rows().map((row) => marks(row).length)).toEqual([0, 1, 0]);
    expect(marks(rows()[1]!)[0]!.textContent).toBe('-18');
    click(rows()[1]!);
    expect(buyer().textContent).toBe('Robin Smit-18');
    expect(marks(buyer())).toHaveLength(1);
    expect(marks(host)).toHaveLength(1);
    pick('Elias "Eli" de Wit');
    expect(marks(host)).toHaveLength(0);
  });

  it('is not shown on a self-service till', () => {
    api.buyer.mockReturnValue({ ofAge: false, balanceCents: 2000, failed: false });
    show({ selfService: true });
    expect(marks(host)).toHaveLength(0);
    expect(buyer().tagName).toBe('DIV');
  });
});

describe('picking', () => {
  it('shows the name and the balance after this sale', () => {
    show();
    click(cola());
    pick('Elias "Eli" de Wit');
    expect(picker()).toBeNull();
    expect(buyer().textContent).toBe('Elias de Wit');
    expect(api.buyer).toHaveBeenLastCalledWith(20);
    expect(total()).toContain('€18.90');
  });

  it.each(['Back', 'Escape'])('%s keeps the order and the buyer', (way) => {
    show();
    click(cola());
    pick('Elias "Eli" de Wit');
    click(buyer());
    if (way === 'Back') click(button('Back'));
    else press('Escape');
    expect(picker()).toBeNull();
    expect(buyer().textContent).toBe('Elias de Wit');
    expect(count()).toBe('1');
  });

  it('goes back to no one', () => {
    show();
    pick('Elias "Eli" de Wit');
    click(buyer());
    click(button('Clear buyer'));
    expect(picker()).toBeNull();
    expect(buyer().textContent).toBe('No one');
  });

  it('keeps the locked fallback when picking another buyer or clearing to no one, and returns on lock tap', () => {
    show();
    pick('Elias "Eli" de Wit');
    click(button('Keep this buyer after the sale'));
    pick('Elias "Eli" de Wit');
    expect(button('Keep this buyer after the sale').getAttribute('aria-pressed')).toBe('true');

    pick('Robin Smit');
    expect(buyer().textContent).toContain('Robin Smit');
    expect(buyer().textContent).toContain('Returns to Elias de Wit');
    expect(button('Return to locked buyer Elias de Wit').getAttribute('aria-pressed')).toBe(
      'false',
    );

    click(buyer());
    click(button('Clear buyer'));
    expect(buyer().textContent).toContain('No one');
    expect(buyer().textContent).toContain('Returns to Elias de Wit');

    click(button('Return to locked buyer Elias de Wit'));
    expect(buyer().textContent).toBe('Elias de Wit');
    expect(button('Keep this buyer after the sale').getAttribute('aria-pressed')).toBe('true');

    click(button('Keep this buyer after the sale'));
    expect(button('Keep this buyer after the sale').getAttribute('aria-pressed')).toBe('false');
  });

  it('keeps an order that is too expensive, and says how much is missing', () => {
    show();
    for (let tap = 0; tap < 4; tap += 1) click(cola());
    api.buyer.mockReturnValue({ balanceCents: 260, canGoIntoDebt: false, failed: false });
    pick('Elias "Eli" de Wit');
    expect(count()).toBe('4');
    expect(total()).toContain('€1.80 is missing');
    expect(cola().getAttribute('aria-disabled')).toBe('true');
    click(button('Remove one Cola'));
    click(button('Remove one Cola'));
    expect(total()).not.toContain('missing');
    expect(total()).toContain('€0.40');
  });

  it('keeps selling when the balance cannot be loaded, and says so', () => {
    api.buyer.mockReturnValue({ failed: true });
    show();
    pick('Elias "Eli" de Wit');
    click(cola());
    expect(count()).toBe('1');
    expect(total()).toContain('Balance unknown');
  });
});

describe('Enter in the search field', () => {
  it('picks the first person', () => {
    answer([robin, elias]);
    show();
    click(buyer());
    type('robin');
    press('Enter');
    expect(picker()).toBeNull();
    expect(buyer().textContent).toContain('Robin Smit');
  });

  it('does nothing while the results belong to an older text', () => {
    answer([elias], { searched: 'e' });
    show();
    click(buyer());
    type('robin');
    press('Enter');
    expect(picker()).not.toBeNull();
    expect(picker()!.textContent).toContain('Searching');
    expect(buyer().textContent).toBe('No one');
  });

  it('picks nobody when the first person may not buy, although the next one may', () => {
    answer([tess, foundBuyer(23, 'Tessa', 'Smit')]);
    show();
    click(buyer());
    type('tess');
    press('Enter');
    expect(picker()).not.toBeNull();
    expect(buyer().textContent).toBe('No one');
  });

  it.each(['', '  '])('picks nobody when the field holds "%s"', (typed) => {
    show();
    click(buyer());
    type(typed);
    press('Enter');
    expect(picker()).not.toBeNull();
    expect(buyer().textContent).toBe('No one');
  });

  it.each([
    ['nobody is found', [], {}],
    ['the key is held down', [elias], { repeat: true }],
    ['it ends a composed character', [elias], { isComposing: true }],
  ])('does nothing when %s', (_when, buyers, init) => {
    answer(buyers);
    show();
    click(buyer());
    type('eli');
    press('Enter', init);
    expect(picker()).not.toBeNull();
    expect(buyer().textContent).toBe('No one');
  });
});

it('closes when the checkout is covered, and stays closed after that', () => {
  show();
  click(cola());
  click(buyer());
  show({ covered: true });
  expect(picker()).toBeNull();
  show();
  expect(picker()).toBeNull();
  expect(count()).toBe('1');
});

it('leaves the product search as it was', () => {
  show();
  const productSearch = host.querySelector<HTMLInputElement>('input[aria-label="Product name"]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
    productSearch,
    'col',
  );
  act(() => {
    productSearch.dispatchEvent(new Event('input', { bubbles: true }));
  });
  click(buyer());
  click(button('Back'));
  expect(productSearch.value).toBe('col');
  expect(button('Close search').getAttribute('aria-hidden')).toBeNull();
});

describe('fast taps after picking a buyer', () => {
  const tapAt = (target: HTMLElement, timeStamp: number) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: 300, clientY: 250 });
    Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    act(() => {
      target.dispatchEvent(event);
    });
  };

  it('loses only the first of ten taps on the product under the row', () => {
    show();
    click(buyer());
    tapAt(rows()[0]!, 1_000);
    expect(picker()).toBeNull();
    for (let tap = 1; tap <= 10; tap += 1) tapAt(cola(), 1_000 + 100 * tap);
    expect(count()).toBe('9');
  });

  it('loses none after half a second', () => {
    show();
    click(buyer());
    tapAt(rows()[0]!, 1_000);
    for (let tap = 1; tap <= 10; tap += 1) tapAt(cola(), 1_501 + 100 * tap);
    expect(count()).toBe('10');
  });
});
