// @vitest-environment happy-dom
import type { PosSession, TillPairingState } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { TillView } from './TillView';

const hooks = vi.hoisted(() => ({
  token: vi.fn<() => string | null>(),
  posSession: vi.fn(),
  pairing: vi.fn(),
  pairingStarted: vi.fn(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: () => ({ token: hooks.token() }),
  usePosSession: hooks.posSession,
  useTillPairingSession: () => {
    useState(() => hooks.pairingStarted());
    return hooks.pairing() as TillPairingState;
  },
}));

const i18n = createSudososI18n({ en: { 'till-pairing': en }, nl: { 'till-pairing': nl } });
const ready: TillPairingState = {
  state: 'ready',
  code: 'K7M4PX',
  pairUrl: 'https://sudosos.test/pair?session=s1',
};
const unpaired: PosSession = { state: 'unpaired', lostPairing: false };

function pairedWith(till: {
  useAuthentication: boolean;
  owner: { firstName: string; lastName: string };
}): PosSession {
  return { state: 'paired', pointOfSale: { id: 5, name: 'Borrel', ...till } } as PosSession;
}

let host: HTMLDivElement;
let root: Root;

function show(token: string | null, posSession: PosSession, pairing: TillPairingState = ready): string {
  hooks.token.mockReturnValue(token);
  hooks.posSession.mockReturnValue({ posSession, unpair: () => undefined });
  hooks.pairing.mockReturnValue(pairing);
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <TillView />
      </I18nextProvider>,
    );
  });
  return host.textContent ?? '';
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

describe('a till without a token', () => {
  it('shows its code, and says so only when it lost its pairing', () => {
    expect(show(null, unpaired)).toContain('K7M-4PX');
    expect(host.textContent).not.toContain('This till is no longer paired.');
    expect(show(null, { state: 'unpaired', lostPairing: true })).toContain(
      'This till is no longer paired.',
    );
  });

  it('shows no code while it waits for one, and says when it cannot get one', () => {
    expect(show(null, unpaired, { state: 'loading' })).toContain('Pair this till');
    expect(host.querySelector('[role="img"]')).toBeNull();
    expect(show(null, unpaired, { state: 'failed' })).toContain('Something went wrong');
  });

  it.each([
    ['offline', 'No connection'],
    ['maintenance', 'SudoSOS is in maintenance'],
  ] as const)('keeps its pairing session while it is %s', (state, title) => {
    show(null, unpaired);
    expect(show(null, { state })).toContain(title);
    expect(host.textContent).not.toContain('K7M-4PX');
    expect(show(null, unpaired)).toContain('K7M-4PX');
    expect(hooks.pairingStarted).toHaveBeenCalledTimes(1);
  });
});

describe('a till with a token', () => {
  it.each([
    ['offline', 'No connection'],
    ['maintenance', 'SudoSOS is in maintenance'],
    ['failed', 'Something went wrong'],
  ] as const)('asks for no code while it is %s', (state, title) => {
    expect(show('token', { state })).toContain(title);
    expect(hooks.pairingStarted).not.toHaveBeenCalled();
  });

  it('shows whose till it is and how people buy there', () => {
    const committee = { firstName: 'Borrelcommissie', lastName: '' };
    const staffed = show('token', pairedWith({ useAuthentication: false, owner: committee }));
    expect(staffed).toContain('Borrel');
    expect(staffed).toContain('Borrelcommissie');
    expect(staffed).toContain('A cashier rings up');

    const person = { firstName: 'Anna', lastName: 'Member' };
    const selfService = show('token', pairedWith({ useAuthentication: true, owner: person }));
    expect(selfService).toContain('Anna Member');
    expect(selfService).toContain('Members sign in themselves');
  });

  it('stops pairing once it is paired', () => {
    show(null, unpaired);
    hooks.pairing.mockClear();
    show('token', { state: 'checking' });
    expect(hooks.pairing).not.toHaveBeenCalled();
  });
});
