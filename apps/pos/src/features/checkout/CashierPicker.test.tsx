// @vitest-environment happy-dom
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { associates } from './checkout.fixtures';
import { CashierPicker, type CashierPickerProps } from './components/CashierPicker';
import { cashierPlaces } from './hooks/cashier-slots.pure';
import en from './locales/en.json';
import nl from './locales/nl.json';

const i18n = createSudososI18n({ en: { checkout: en }, nl: { checkout: nl } });
const actions = { onPick: vi.fn(), onClose: vi.fn(), onSignIn: vi.fn(), reload: vi.fn() };
const places = cashierPlaces(
  associates(
    [
      [40, 'Alice', 'Jansen', 2],
      [41, 'Bob', 'Smit', 3],
    ],
    [
      [43, 'Zeno', 'Bos'],
      [42, 'Cleo', 'Vos'],
      [40, 'Alice', 'Jansen'],
    ],
  ),
);

let host: HTMLDivElement;
let root: Root;

function show(props: Partial<CashierPickerProps> = {}) {
  act(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <CashierPicker
          failed={false}
          places={places}
          recordingAs={null}
          refusedFor={null}
          {...actions}
          {...props}
        />
      </I18nextProvider>,
    ),
  );
}

const names = () =>
  [...host.querySelectorAll('[data-testid="cashier"]')].map((each) => each.textContent);
const cashier = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('[data-testid="cashier"]')].find(
    (each) => each.firstElementChild!.textContent === name,
  )!;
const button = (name: string) =>
  [...host.querySelectorAll('button')].find(
    (each) => (each.getAttribute('aria-label') ?? each.textContent) === name,
  )!;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('CashierPicker', () => {
  it('shows members at their place, and other cashiers once under a heading', () => {
    show();
    expect(names()).toEqual(['Alice Jansen', 'Bob Smit', 'Cleo Vos', 'Zeno Bos']);
    expect(host.querySelector('h3')!.textContent).toBe('Other cashiers');
    act(() => button('Zeno Bos').click());
    expect(actions.onPick).toHaveBeenCalledExactlyOnceWith(43);
  });

  it('has no heading without other cashiers', () => {
    show({ places: places.slice(0, 2) });
    expect(host.querySelector('h3')).toBeNull();
  });

  it('shows nicknames in First "Nickname" Last order, also when first or last name is empty', () => {
    show({
      places: cashierPlaces({
        owner: { id: 900, firstName: 'Borrelcommissie', lastName: '' },
        ownerMembers: [
          { id: 40, firstName: 'Elias', lastName: 'de Wit', nickname: 'Eli', index: 0 },
          { id: 41, firstName: 'Bob', lastName: 'Smit', index: 1 },
          { id: 44, firstName: '', lastName: 'Jansen', nickname: 'Jan', index: 2 },
        ],
        cashiers: [
          { id: 42, firstName: 'Cleo', lastName: 'Vos', nickname: 'Cee' },
          { id: 45, firstName: 'Mila', lastName: '', nickname: 'Mi' },
        ],
      }),
    });
    expect(names()).toEqual([
      'Elias "Eli" de Wit',
      'Bob Smit',
      '"Jan" Jansen',
      'Cleo "Cee" Vos',
      'Mila "Mi"',
    ]);
    act(() => button('Elias "Eli" de Wit').click());
    expect(actions.onPick).toHaveBeenCalledExactlyOnceWith(40);
  });

  it('shows loading skeletons while names are loading', () => {
    show({ places: undefined, failed: false });
    expect(host.querySelector('[role="status"]')!.textContent).toBe('Loading names');
    expect(host.querySelectorAll('[data-testid="cashier-skeleton"]')).toHaveLength(9);
  });

  it('shows only other cashiers when no owner members have slots', () => {
    show({
      places: cashierPlaces(
        associates(
          [],
          [
            [43, 'Zeno', 'Bos'],
            [42, 'Cleo', 'Vos'],
          ],
        ),
      ),
    });
    expect(host.querySelector('h3')!.textContent).toBe('Other cashiers');
    expect(names()).toEqual(['Cleo Vos', 'Zeno Bos']);
  });

  it('shows a refusal banner with Sign in when a cashier is refused', () => {
    show({ refusedFor: 'Bob Smit' });
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('Bob Smit');
    expect(host.querySelector('h2')).toBeNull();
    act(() => button('Sign in').click());
    expect(actions.onSignIn).toHaveBeenCalledTimes(1);
  });

  it('shows which name was tapped while the sale is recorded', () => {
    show({ recordingAs: 41 });
    expect(host.querySelector('[role="status"]')!.textContent).toBe('Completing transaction');
    expect(cashier('Bob Smit').getAttribute('aria-busy')).toBe('true');
    expect(cashier('Bob Smit').textContent).toContain('Completing transaction');
    expect(cashier('Alice Jansen').getAttribute('aria-disabled')).toBe('true');
    expect(button('Back').disabled).toBe(true);
  });

  it.each([
    ['nobody may sell', { places: [] }, 'Nobody can sell on this till.'],
    ['loading failed', { places: undefined, failed: true }, 'Could not load the names.'],
  ])('says so and can load again when %s', (_, props, message) => {
    show(props);
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(message);
    act(() => button('Try again').click());
    expect(actions.reload).toHaveBeenCalledTimes(1);
    expect(button('Back').disabled).toBe(false);
  });

  it('keeps the names when loading them again fails', () => {
    show({ failed: true });
    expect(names()).toHaveLength(4);
  });

  it('has the focus on Back, closes with Escape, and ignores other keys', () => {
    show();
    expect(document.activeElement).toBe(button('Back'));
    act(() => {
      button('Back').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(actions.onClose).not.toHaveBeenCalled();
    act(() => {
      button('Back').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(actions.onClose).toHaveBeenCalledTimes(1);
  });
});
