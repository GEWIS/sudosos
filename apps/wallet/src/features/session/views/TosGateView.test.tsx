// @vitest-environment happy-dom
import { createSudososQueryClient, SudososApiProvider } from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { collectFeatureLocales, createSudososI18n, type LocaleTree } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import walletEn from '../../../locales/en.json';
import walletNl from '../../../locales/nl.json';
import { TosGateView } from './TosGateView';

const hooks = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: hooks.session,
}));
vi.mock('@sudosos/auth', async (original) => ({
  ...(await original<typeof import('@sudosos/auth')>()),
  TermsOfServiceGate: ({ declineOptions }: { declineOptions?: React.ReactNode }) => (
    <div data-testid="terms">{declineOptions}</div>
  ),
}));

const i18n = createSudososI18n(
  authLocales,
  { en: walletEn, nl: walletNl },
  collectFeatureLocales(import.meta.glob<{ default: LocaleTree }>('/src/features/*/locales/*.json', { eager: true })),
);

let host: HTMLDivElement;
let root: Root;
let cents: number;
let waiting: { closeAccount: boolean } | null;
let requested: string[];

function answer(request: Request) {
  const path = new URL(request.url).pathname.replace('/api/v1', '');
  requested.push(`${request.method} ${path}`);
  if (path === '/balances') return Response.json({ id: 7, amount: { amount: cents, currency: 'EUR', precision: 2 } });
  if (path === '/payout-requests/12/cancel') {
    waiting = null;
    return Response.json({ id: 12 });
  }
  const records = waiting
    ? [{ id: 12, status: 'CREATED', amount: { amount: cents, currency: 'EUR', precision: 2 }, requestedBy: { id: 7 }, ...waiting }]
    : [];
  return Response.json({ _pagination: { take: 1, skip: 0, count: records.length }, records });
}

async function show(type = 'MEMBER', hydrated = true) {
  hooks.session.mockReturnValue({
    user: { id: 7, firstName: 'Carla', type, active: true },
    token: `e30.${btoa('{}')}.sig`,
    status: 'pre-tos',
    hydrated,
    can: () => hydrated,
  });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <SudososApiProvider initialSession={null} queryClient={createSudososQueryClient()}>
          <TosGateView />
        </SudososApiProvider>
      </I18nextProvider>,
    );
  });
}

const eventually = (check: () => void) =>
  vi.waitFor(async () => {
    await act(async () => undefined);
    check();
  });

const terms = () => document.querySelector('[data-testid=terms]');
const button = (label: string) => [...document.querySelectorAll('button')].find((item) => item.textContent === label);
const CLOSE = 'Disagree, request a payout and close my account';

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  cents = 1250;
  waiting = null;
  requested = [];
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => answer(request)));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('offers both choices beside the terms', async () => {
  await show();
  await eventually(() => expect(button(CLOSE)).toBeDefined());
  expect(terms()?.contains(button('Disagree and request a payout') ?? null)).toBe(true);
  act(() => button(CLOSE)?.click());
  await eventually(() =>
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('Your account closes once the treasurer approves.'),
  );
});

it('replaces the terms while a request that closes the account waits, until it is cancelled', async () => {
  waiting = { closeAccount: true };
  await show();
  await eventually(() => expect(button('Cancel request')).toBeDefined());
  expect(terms()).toBeNull();
  act(() => button('Cancel request')?.click());
  await eventually(() => expect(button('Yes, cancel request')).toBeDefined());
  act(() => button('Yes, cancel request')?.click());
  await eventually(() => expect(terms()).not.toBeNull());
  await eventually(() => expect(button(CLOSE)).toBeDefined());
});

it('shows a waiting request that keeps the account together with the terms, without the choices', async () => {
  waiting = { closeAccount: false };
  await show();
  await eventually(() => expect(button('Cancel request')).toBeDefined());
  expect(terms()).not.toBeNull();
  expect(button(CLOSE)).toBeUndefined();
});

it.each([
  ['MEMBER', 0, /To close your account, email/],
  ['MEMBER', -833, /Pay off your debt first/],
  ['LOCAL_ADMIN', 1000, /To close your account, email/],
])('tells a %s with %i cents whom to email instead', async (type, balance, text) => {
  cents = balance;
  await show(type);
  await eventually(() => expect(terms()?.textContent).toMatch(text));
  expect(button(CLOSE)).toBeUndefined();
  if (type === 'LOCAL_ADMIN') expect(requested).toEqual([]);
});

it('waits for the permissions before it says anything about payouts', async () => {
  await show('MEMBER', false);
  expect(terms()).toBeNull();
  expect(document.body.textContent).not.toContain('To close your account');
  expect(requested).toEqual([]);
});
