// @vitest-environment happy-dom
import type {
  PosSale,
  SaleAttempt,
  SaleOutcome,
  SaleRefusal,
  TillParting,
  TillPerson,
  TillWork,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { container, pointOfSale, product } from './checkout.fixtures';
import en from './locales/en.json';
import nl from './locales/nl.json';
import { TillWorkspace } from './workspace';

const api = vi.hoisted(() => ({
  setWork: vi.fn<(work: TillWork) => void>(),
  add: vi.fn(),
  buyer: vi.fn(),
  reloadBuyer: vi.fn<(onBalance?: (cents: number | undefined) => void) => void>(),
  reloadPointOfSale: vi.fn(),
  record: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useTill: () => ({ work: 'none' }),
  useTillWork: () => api.setWork,
  usePosSales: () => ({ sales: [], failed: false, live: true, updatedAt: 0, add: api.add }),
  useBuyerSales: () => ({ sales: [], failed: false }),
  useTillBuyer: api.buyer,
  useReloadPointOfSale: () => api.reloadPointOfSale,
  useRecordSale: () => api.record,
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
} as TillPerson;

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

function show({ selfService = true }: { selfService?: boolean } = {}) {
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <TillWorkspace
          leave={leave}
          openLinkCard={vi.fn()}
          openSettings={vi.fn()}
          person={mila}
          pointOfSale={selfService ? selfServiceTill : staffedTill}
          requestSignIn={vi.fn()}
        />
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
  api.buyer.mockReturnValue({
    balanceCents: 1000,
    canGoIntoDebt: true,
    failed: false,
    reload: api.reloadBuyer,
  });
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
    expect(text()).toContain('Sale recorded: Mila Visser, €2.20');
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
    expect(text()).toContain('Checking whether the sale was saved');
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
