// @vitest-environment happy-dom
import {
  ApiError,
  type PointOfSaleAssociateUsersResponse,
  type PosSession,
  type TillCredentials,
  type TillParting,
  type TillPerson,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Coverable } from '../../../layouts/covered';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { LockedView } from './LockedView';

const hooks = vi.hoisted(() => ({
  posSession: vi.fn<() => unknown>(),
  enter: vi.fn<(person: unknown) => void>(),
  parting: vi.fn<() => TillParting | null>(),
  clearParting: vi.fn<() => void>(),
  signIn: vi.fn<(posId: number, credentials: unknown) => Promise<unknown>>(),
  associates: vi.fn<(posId: number) => Promise<unknown>>(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useTill: () => {
    const posSession = hooks.posSession() as PosSession;
    return {
      posSession,
      pointOfSale: posSession.state === 'paired' ? posSession.pointOfSale : null,
      enter: hooks.enter,
      parting: hooks.parting() ?? null,
      clearParting: hooks.clearParting,
      person: null,
    };
  },
  useTillSignIn: (posId: number) => ({
    signIn: (credentials: TillCredentials) => hooks.signIn(posId, credentials),
  }),
  useTillAssociates: (posId: number) => ({ load: () => hooks.associates(posId) }),
  usePublicBanners: () => ({ data: undefined }),
}));

const i18n = createSudososI18n({ en: { 'operator-unlock': en }, nl: { 'operator-unlock': nl } });
const NOW = new Date('2026-12-24T12:00:00Z');
const WRONG = 'Number or PIN is wrong';

function person(input: { active?: boolean; acceptedToS?: string } = {}): TillPerson {
  const { active = true, acceptedToS = 'ACCEPTED' } = input;
  return {
    token: 'secret-token',
    user: { id: 9, firstName: 'Anna', active },
    organs: [],
    permissions: [],
    acceptedToS,
    endsAt: NOW.getTime() + 3_600_000,
  } as unknown as TillPerson;
}

function associatesWith(...cashierIds: number[]): PointOfSaleAssociateUsersResponse {
  const named = (id: number) => ({ id, firstName: 'Test', lastName: 'Person' });
  return { owner: named(1), ownerMembers: [], cashiers: cashierIds.map(named) };
}

function failure(status: number, code?: string): ApiError {
  return new ApiError(status, 'failed', code === undefined ? undefined : { code });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

let host: HTMLDivElement;
let root: Root;

function show({ selfService = true, posId = 5 } = {}) {
  hooks.posSession.mockReturnValue({
    state: 'paired',
    pointOfSale: { id: posId, name: `Bar ${posId}`, useAuthentication: selfService },
  } as PosSession);
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <LockedView />
      </I18nextProvider>,
    );
  });
}

function button(name: string): HTMLButtonElement {
  const match = [...document.querySelectorAll('button')].find(
    (each) => (each.getAttribute('aria-label') ?? each.textContent) === name,
  );
  if (!match) throw new Error(`No button "${name}"`);
  return match;
}

const field = (name: 'number' | 'pin') =>
  host.querySelector<HTMLElement>(`[data-testid="${name}-field"]`)!;
const numberShown = () => host.querySelector('[data-testid="number-value"]')!.textContent;
const dots = () => host.querySelectorAll('[data-testid="pin-dot"]').length;
const page = () => document.body.textContent ?? '';

async function click(target: HTMLElement) {
  await act(async () => {
    target.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
    target.click();
  });
}

async function tap(keys: string) {
  for (const key of keys) await click(button(key));
}

async function type(...keys: string[]) {
  for (const key of keys) {
    await act(async () => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      const target = document.activeElement ?? document.body;
      const goesOn = target.dispatchEvent(event);
      if (goesOn && key === 'Enter' && target instanceof HTMLButtonElement) target.click();
    });
  }
}

async function typeWith(modifiers: KeyboardEventInit, key: string) {
  await act(async () => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...modifiers }));
  });
}

const tapCard = (code: string) => type('n', 'f', 'c', ...code, 'Enter');

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ now: NOW });
  hooks.signIn.mockResolvedValue(person());
  hooks.associates.mockResolvedValue(associatesWith(9));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a locked self-service till', () => {
  beforeEach(() => show());

  it('signs a member in with nine taps', async () => {
    await tap('123452468');
    expect(hooks.signIn).toHaveBeenCalledTimes(1);
    expect(hooks.signIn).toHaveBeenCalledWith(5, {
      method: 'member-pin',
      memberId: 12345,
      pin: '2468',
    });
    expect(hooks.enter).toHaveBeenCalledTimes(1);
    expect(hooks.enter).toHaveBeenCalledWith(person());
    expect(hooks.associates).not.toHaveBeenCalled();
    expect(numberShown()).toBe('');
    expect(dots()).toBe(0);
  });

  it('signs a member with a four-digit number above 4000 in with eight taps', async () => {
    hooks.signIn.mockReturnValueOnce(deferred<TillPerson>().promise);
    await tap('4567');
    for (const digit of '2468') {
      await tap(digit);
      expect(numberShown()).toBe('4567');
    }
    expect(hooks.signIn).toHaveBeenCalledTimes(1);
    expect(hooks.signIn).toHaveBeenCalledWith(5, {
      method: 'member-pin',
      memberId: 4567,
      pin: '2468',
    });
  });

  it('signs someone in with E, their number, the PIN field and their PIN', async () => {
    await tap('E12');
    await click(field('pin'));
    await tap('2468');
    expect(hooks.signIn).toHaveBeenCalledWith(5, { method: 'user-pin', userId: 12, pin: '2468' });
  });

  it('works with a keyboard', async () => {
    await type('e', '1', '3', 'Backspace', '2', 'Enter', '2', '4', '6', '8');
    expect(hooks.signIn).toHaveBeenCalledWith(5, { method: 'user-pin', userId: 12, pin: '2468' });
  });

  it('presses the focused key once on Enter', async () => {
    button('5').focus();
    await type('Enter');
    expect(numberShown()).toBe('5');
    expect(field('number').getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the number after a wrong PIN, so four taps are enough', async () => {
    hooks.signIn.mockRejectedValueOnce(failure(401, 'INVALID_CREDENTIALS'));
    await tap('123451111');
    expect(page()).toContain(WRONG);
    expect(page()).toContain('No PIN yet? Set one on the website, under Profile.');
    expect(numberShown()).toBe('12345');
    expect(dots()).toBe(0);
    await tap('2');
    expect(page()).not.toContain(WRONG);
    await tap('468');
    expect(hooks.signIn).toHaveBeenCalledTimes(2);
    expect(hooks.enter).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['no connection', failure(0), 'No connection. Try again.'],
    ['maintenance', failure(503), 'SudoSOS is in maintenance. Try again later.'],
    ['any other failure', failure(500), 'Something went wrong. Try again.'],
  ])('says what is wrong after %s', async (_, error, text) => {
    hooks.signIn.mockRejectedValueOnce(error);
    await tap('123452468');
    expect(page()).toContain(text);
    expect(numberShown()).toBe('12345');
    expect(hooks.enter).not.toHaveBeenCalled();
  });

  it('ignores taps, keys and cards while it checks', async () => {
    const answer = deferred<TillPerson>();
    hooks.signIn.mockReturnValueOnce(answer.promise);
    await tap('1234524689');
    await click(field('number'));
    await type('7', 'Backspace');
    await tapCard('04e1');
    expect(hooks.signIn).toHaveBeenCalledTimes(1);
    expect(dots()).toBe(4);
    await act(async () => answer.reject(failure(401, 'INVALID_CREDENTIALS')));
    expect(page()).toContain(WRONG);
    expect(numberShown()).toBe('12345');
    expect(dots()).toBe(0);
  });

  it('never shows the PIN', async () => {
    hooks.signIn.mockReturnValueOnce(deferred<TillPerson>().promise);
    await tap('123452468');
    expect(dots()).toBe(4);
    expect(document.documentElement.outerHTML).not.toContain('2468');
    expect(page().replace(/\D/g, '')).not.toContain('2468');
  });

  it('forgets a half-typed number after 30 seconds without activity', async () => {
    await tap('123');
    await wait(29_999);
    expect(numberShown()).toBe('123');
    await wait(1);
    expect(numberShown()).toBe('');
    await tap('4');
    await wait(29_999);
    expect(numberShown()).toBe('4');
    await wait(1);
    expect(numberShown()).toBe('');
  });

  it.each([
    ['key', () => type('4')],
    ['tap', () => tap('4')],
  ])('starts a new number with a %s after the deadline', async (_, press) => {
    await tap('123');
    vi.setSystemTime(NOW.getTime() + 30_000);
    await press();
    expect(numberShown()).toBe('4');
    await wait(29_999);
    expect(numberShown()).toBe('4');
    await wait(1);
    expect(numberShown()).toBe('');
  });

  it('sends no old PIN with a key after the deadline', async () => {
    await type(...'12345246');
    vi.setSystemTime(NOW.getTime() + 30_000);
    await type('8');
    expect(hooks.signIn).not.toHaveBeenCalled();
    expect(numberShown()).toBe('8');
  });
});

describe('keys that are no typing', () => {
  beforeEach(() => show());

  it.each([
    ['a repeated key', { repeat: true }],
    ['a key with Ctrl', { ctrlKey: true }],
    ['a key with Alt', { altKey: true }],
    ['a key with Meta', { metaKey: true }],
  ])('ignores %s', async (_, modifiers) => {
    await tap('1');
    for (const key of ['2', 'Backspace', 'Enter']) await typeWith(modifiers, key);
    expect(numberShown()).toBe('1');
    expect(field('number').getAttribute('aria-pressed')).toBe('true');
  });

  it('ignores non-keypad keys', async () => {
    await tap('1');
    await type('x', 'Escape', 'Tab');
    expect(numberShown()).toBe('1');
  });

  it('still reads a card that sends them', async () => {
    await type('n', 'f', 'c', '0');
    await typeWith({ repeat: true }, '0');
    await typeWith({ altKey: true }, '4');
    await type('Enter');
    expect(hooks.signIn).toHaveBeenCalledWith(5, { method: 'card', code: '004' });
  });
});

describe('how long a failure shows', () => {
  beforeEach(() => show());

  it('is 30 seconds from when it appears', async () => {
    const answer = deferred<TillPerson>();
    hooks.signIn.mockReturnValueOnce(answer.promise);
    await tap('123451111');
    await wait(28_000);
    await act(async () => answer.reject(failure(401, 'INVALID_CREDENTIALS')));
    await wait(29_999);
    expect(page()).toContain(WRONG);
    expect(numberShown()).toBe('12345');
    await wait(1);
    expect(page()).not.toContain(WRONG);
    expect(numberShown()).toBe('');
  });

  it('starts again for the same failure', async () => {
    hooks.signIn.mockRejectedValueOnce(failure(401, 'INVALID_CREDENTIALS'));
    await tap('123451111');
    const answer = deferred<TillPerson>();
    hooks.signIn.mockReturnValueOnce(answer.promise);
    await tap('1111');
    await wait(28_000);
    await act(async () => answer.reject(failure(401, 'INVALID_CREDENTIALS')));
    await wait(29_999);
    expect(page()).toContain(WRONG);
    await wait(1);
    expect(page()).not.toContain(WRONG);
  });

  it('says that there is no connection when no answer came within 30 seconds', async () => {
    const answer = deferred<TillPerson>();
    hooks.signIn.mockReturnValueOnce(answer.promise);
    await tap('123452468');
    await wait(29_999);
    expect(page()).toContain('One moment.');
    await wait(1);
    expect(page()).toContain('No connection. Try again.');
    expect(numberShown()).toBe('');
    expect(dots()).toBe(0);
    await act(async () => answer.resolve(person()));
    expect(hooks.enter).not.toHaveBeenCalled();
    await wait(29_999);
    expect(page()).toContain('No connection. Try again.');
    await wait(1);
    expect(page()).not.toContain('No connection. Try again.');
  });
});

it('does not take an error of the next screen for a failed sign-in', async () => {
  const listeners = process.listeners('unhandledRejection');
  const onRejection = vi.fn<(error: unknown) => void>();
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', onRejection);
  try {
    show();
    const error = new Error('enter failed');
    hooks.enter.mockImplementation(() => {
      throw error;
    });
    await tap('123452468');
    vi.useRealTimers();
    await vi.waitFor(() => expect(onRejection).toHaveBeenCalledWith(error, expect.anything()));
    expect(page()).not.toContain('Something went wrong. Try again.');
  } finally {
    process.removeAllListeners('unhandledRejection');
    for (const listener of listeners) process.on('unhandledRejection', listener);
  }
});

describe('an answer that comes too late', () => {
  it.each([
    ['the till went idle', () => wait(30_000)],
    ['the till changed', async () => show({ posId: 6 })],
    ['the till became staffed', async () => show({ selfService: false })],
    ['the screen went away', async () => act(() => root.render(null))],
  ])('signs nobody in after %s', async (_, interrupt) => {
    show();
    const answer = deferred<TillPerson>();
    hooks.signIn.mockReturnValueOnce(answer.promise);
    await tap('123452468');
    await interrupt();
    await act(async () => answer.resolve(person()));
    expect(hooks.enter).not.toHaveBeenCalled();
    expect(hooks.associates).not.toHaveBeenCalled();
  });

  it.each([
    ['half-typed digits', '1234524'],
    ['a sign-in that was under way', '123452468'],
  ])('forgets %s when the till changes and changes back', async (_, keys) => {
    show();
    hooks.signIn.mockReturnValueOnce(deferred<TillPerson>().promise);
    await tap(keys);
    show({ posId: 6 });
    show({ posId: 5 });
    expect(numberShown()).toBe('');
    expect(dots()).toBe(0);
    expect(page()).not.toContain('One moment.');
    await tap('7');
    expect(numberShown()).toBe('7');
  });

  it('does not disturb what someone types on the next till', async () => {
    show();
    const answer = deferred<TillPerson>();
    hooks.signIn.mockReturnValueOnce(answer.promise);
    await tap('123452468');
    show({ posId: 6 });
    expect(numberShown()).toBe('');
    await tap('12');
    await act(async () => answer.reject(failure(401, 'INVALID_CREDENTIALS')));
    expect(numberShown()).toBe('12');
    expect(page()).not.toContain(WRONG);
    await tap('3452468');
    expect(hooks.signIn).toHaveBeenLastCalledWith(6, {
      method: 'member-pin',
      memberId: 12345,
      pin: '2468',
    });
    expect(hooks.enter).toHaveBeenCalledTimes(1);
  });

  it('signs nobody in when the associates come after the lock', async () => {
    show({ selfService: false });
    const answer = deferred<PointOfSaleAssociateUsersResponse>();
    hooks.associates.mockReturnValueOnce(answer.promise);
    await tap('123452468');
    expect(hooks.associates).toHaveBeenCalledTimes(1);
    await wait(30_000);
    await act(async () => answer.resolve(associatesWith(9)));
    expect(hooks.enter).not.toHaveBeenCalled();
  });
});

describe('a card', () => {
  it('signs in with its code unchanged, and puts no digit in the field', async () => {
    show();
    hooks.signIn.mockReturnValueOnce(deferred<TillPerson>().promise);
    await tapCard('04eA12');
    expect(hooks.signIn).toHaveBeenCalledWith(5, { method: 'card', code: '04eA12' });
    expect(numberShown()).toBe('');
    expect(document.documentElement.outerHTML).not.toContain('04eA12');
  });

  it('replaces a number that someone left behind', async () => {
    show();
    hooks.signIn.mockRejectedValueOnce(failure(401, 'INVALID_CREDENTIALS'));
    await tap('123');
    await tapCard('04e1');
    expect(numberShown()).toBe('');
  });

  it.each([
    [true, 'Sign in with your PIN, then link it with the card button.'],
    [false, 'Sign in with your PIN, then link it at a till where you sign in yourself.'],
  ])('says how to link it (self-service: %s)', async (selfService, text) => {
    show({ selfService });
    hooks.signIn.mockRejectedValueOnce(failure(401, 'INVALID_CREDENTIALS'));
    await tapCard('04e1');
    expect(page()).toContain(`This card is not linked. ${text}`);
    expect(page()).not.toContain(WRONG);
    await wait(30_000);
    expect(page()).not.toContain('This card is not linked.');
  });

  it('does not press the last key again', async () => {
    show();
    hooks.signIn.mockRejectedValueOnce(failure(401, 'INVALID_CREDENTIALS'));
    button('5').focus();
    await tap('5');
    await tapCard('04e1');
    expect(numberShown()).toBe('');
    expect(hooks.signIn).toHaveBeenCalledTimes(1);
  });

  it('is read right after a stray n', async () => {
    show();
    await type('n');
    await tapCard('04e1');
    expect(hooks.signIn).toHaveBeenCalledWith(5, { method: 'card', code: '04e1' });
  });
});

describe('someone who cannot buy', () => {
  const inactive =
    'Your account is not active, so you cannot buy here. Contact the board if this is wrong.';
  const terms = 'Accept the terms of service on the website first. Then sign in here again.';

  it.each([
    ['is inactive', { active: false }, inactive],
    ['has not accepted the terms', { acceptedToS: 'NOT_ACCEPTED' }, terms],
  ])('is told why when they are refused because their account %s', async (_, input, text) => {
    show();
    hooks.signIn.mockResolvedValue(person(input));
    await tap('123452468');
    expect(page()).toContain(text);
    expect(page()).not.toContain('secret-token');
    expect(numberShown()).toBe('');
    await click(button('Close'));
    expect(page()).not.toContain(text);

    await tap('123452468');
    expect(page()).toContain(text);
    await wait(29_999);
    expect(page()).toContain(text);
    await wait(1);
    expect(page()).not.toContain(text);
    expect(hooks.enter).not.toHaveBeenCalled();
  });

  it('can read the notice for 30 seconds, also after a slow answer', async () => {
    show();
    const answer = deferred<TillPerson>();
    hooks.signIn.mockReturnValueOnce(answer.promise);
    await tap('123452468');
    await wait(20_000);
    await act(async () => answer.resolve(person({ active: false })));
    await wait(29_999);
    expect(page()).toContain(inactive);
    await wait(1);
    expect(page()).not.toContain(inactive);
  });

  it('keeps the notice when keys are typed, and makes way for the next card', async () => {
    show();
    hooks.signIn.mockResolvedValueOnce(person({ active: false }));
    await tap('123452468');
    await type('1', '2');
    expect(page()).toContain(inactive);
    expect(numberShown()).toBe('');
    await tapCard('04e1');
    expect(page()).not.toContain(inactive);
    expect(hooks.enter).toHaveBeenCalledTimes(1);
  });
});

describe('a staffed till', () => {
  beforeEach(() => show({ selfService: false }));

  it('asks for a sign-in and opens for a cashier', async () => {
    expect(page()).toContain('Bar 5');
    await tap('123452468');
    expect(hooks.associates).toHaveBeenCalledWith(5);
    expect(hooks.enter).toHaveBeenCalledWith(person());
  });

  it('stays closed for a stranger', async () => {
    hooks.associates.mockResolvedValue(associatesWith(3));
    await tap('123452468');
    expect(page()).toContain('You cannot ring up sales on this till.');
    expect(hooks.enter).not.toHaveBeenCalled();
  });

  it('stays closed when it cannot check who may open it', async () => {
    hooks.associates.mockRejectedValue(failure(0));
    await tap('123452468');
    expect(page()).toContain('No connection. Try again.');
    expect(hooks.enter).not.toHaveBeenCalled();
  });
});

describe('a parting message after a self-service sale', () => {
  it('shows why the till locked and closes on Close', async () => {
    hooks.parting.mockReturnValue('unconfirmed');
    show();
    expect(page()).toContain(
      'We could not confirm your purchase. Look on the website before you try again.',
    );
    await click(button('Close'));
    expect(hooks.clearParting).toHaveBeenCalledTimes(1);
  });

  it('omits view-transition markers on the lock pad when covered', () => {
    hooks.posSession.mockReturnValue({
      state: 'paired',
      pointOfSale: { id: 5, name: 'Bar 5', useAuthentication: true },
    } as PosSession);
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <Coverable covered>
            <LockedView />
          </Coverable>
        </I18nextProvider>,
      );
    });
    expect(host.querySelector('[data-sudosos-till-lock-pad]')).toBeNull();
    expect(host.querySelector('[data-sudosos-till-card]')).toBeNull();
  });
});
