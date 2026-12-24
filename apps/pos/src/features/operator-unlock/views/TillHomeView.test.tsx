// @vitest-environment happy-dom
import type { PosSession, TillPerson } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { TillHomeView } from './TillHomeView';

const hooks = vi.hoisted(() => ({
  posSession: vi.fn<() => PosSession>(),
  person: vi.fn<() => TillPerson | null>(),
  enter: vi.fn(),
  leave: vi.fn(),
  signIn: vi.fn(),
  loadAssociates: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useTill: () => {
    const posSession = hooks.posSession();
    return {
      posSession,
      pointOfSale: posSession.state === 'paired' ? posSession.pointOfSale : null,
      unpair: () => undefined,
      person: hooks.person(),
      visitId: 'visit-1',
      enter: hooks.enter,
      leave: hooks.leave,
      work: 'none',
    };
  },
  useEndWorkOnUnmount: () => undefined,
  useTillSignIn: () => ({ signIn: hooks.signIn }),
  useTillAssociates: () => ({ load: hooks.loadAssociates }),
  usePublicBanners: () => ({ data: undefined }),
}));

const i18n = createSudososI18n({
  en: { 'operator-unlock': en },
  nl: { 'operator-unlock': nl },
});

const anna = {
  token: 'anna-token',
  user: { id: 9, firstName: 'Anna', lastName: 'Member', active: true },
  endsAt: Date.now() + 3_600_000,
} as TillPerson;

function pairedSession(useAuthentication: boolean): PosSession {
  return {
    state: 'paired',
    pointOfSale: {
      id: 5,
      name: useAuthentication ? 'Bar' : 'Borrel',
      useAuthentication,
      owner: { id: 1, firstName: 'Borrelcommissie', lastName: '' },
    },
  } as PosSession;
}

let host: HTMLDivElement;
let root: Root;

function renderHome(posSession: PosSession, person: TillPerson | null) {
  hooks.posSession.mockReturnValue(posSession);
  hooks.person.mockReturnValue(person);
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <TillHomeView />
      </I18nextProvider>,
    );
  });
}

function keyDown(target: EventTarget, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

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

describe('TillHomeView', () => {
  it('shows the keypad when locked and the name with Sign out, Settings and Link card when signed in on a self-service till', () => {
    renderHome(pairedSession(true), null);
    expect(host.querySelector('[data-testid="number-field"]')).not.toBeNull();

    renderHome(pairedSession(true), anna);
    expect(host.textContent).toContain('Anna Member');
    expect(host.querySelector('button[aria-label="Sign out"]')).not.toBeNull();
    expect(host.querySelector('button[aria-label="Settings"]')).not.toBeNull();
    expect(host.querySelector('button[aria-label="Link card"]')).not.toBeNull();

    act(() => {
      (host.querySelector('button[aria-label="Sign out"]') as HTMLButtonElement).click();
    });
    expect(hooks.leave).toHaveBeenCalledTimes(1);
  });

  it('shows the open screen without Sign out or Link card on a staffed till', () => {
    renderHome(pairedSession(false), anna);
    expect(host.textContent).toContain('Borrel');
    expect(host.textContent).toContain('This till is open');
    expect(host.querySelector('button[aria-label="Settings"]')).not.toBeNull();
    expect(host.querySelector('button[aria-label="Sign out"]')).toBeNull();
    expect(host.querySelector('button[aria-label="Link card"]')).toBeNull();
  });

  it('swallows a card tap ending with Enter even when Sign out has focus', () => {
    renderHome(pairedSession(true), anna);
    const signOut = host.querySelector('button[aria-label="Sign out"]') as HTMLButtonElement;
    signOut.focus();
    const clickSpy = vi.fn();
    signOut.addEventListener('click', clickSpy);

    act(() => {
      for (const key of ['n', 'f', 'c', '0', '4', 'e', '1']) {
        keyDown(signOut, key);
      }
      const enterEvent = keyDown(signOut, 'Enter');
      expect(enterEvent.defaultPrevented).toBe(true);
      if (!enterEvent.defaultPrevented) signOut.click();
    });

    expect(clickSpy).not.toHaveBeenCalled();
    expect(hooks.leave).not.toHaveBeenCalled();
    expect(hooks.signIn).not.toHaveBeenCalled();
  });
});
