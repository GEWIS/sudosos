// @vitest-environment happy-dom
import type { PermissionEntry, UserResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { ProfileView } from './ProfileView';

const hooks = vi.hoisted(() => ({ session: vi.fn(), profile: vi.fn(), tos: vi.fn() }));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: hooks.session,
  useProfile: hooks.profile,
  useTosStatus: hooks.tos,
  useSaveBetaPreference: () => ({ save: vi.fn(), pending: false, failed: false }),
}));
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Link: ({ to, children, className }: { to: string; children?: ReactNode; className?: string }) => (
    <a className={className} href={to}>{children}</a>
  ),
}));

const i18n = createSudososI18n({ en: { profile: en }, nl: { profile: nl } });

const buyer: PermissionEntry[] = [
  { action: 'get', relation: 'own', resource: 'User', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'Authenticator', attributes: ['pin'] },
];

const MEMBER_ID = 4242;
const member: UserResponse = {
  id: MEMBER_ID,
  firstName: 'Anna',
  lastName: 'Jansen',
  type: 'MEMBER',
  memberId: 7001,
  email: 'anna@example.test',
  active: true,
  deleted: false,
  canGoIntoDebt: true,
  ofAge: true,
  tosRequired: true,
  acceptedToS: 'ACCEPTED',
};
const local: UserResponse = {
  ...member,
  id: 42,
  type: 'LOCAL_USER',
  memberId: undefined,
  firstName: 'Lars',
  lastName: 'Lokaal',
  canGoIntoDebt: false,
  ofAge: false,
  expiryDate: '2027-03-03T12:00:00Z',
};
const accepted = {
  status: 'ACCEPTED',
  currentVersion: '1.0',
  acceptances: [{ versionNumber: '1.0', acceptedAt: '2026-09-02T10:00:00Z' }],
};

let host: HTMLDivElement;
let root: Root;

function signIn(user: Pick<UserResponse, 'id' | 'type'>) {
  hooks.session.mockReturnValue({
    user: { id: user.id, type: user.type },
    token: 'e30.e30.sig',
    status: 'authenticated',
    hydrated: true,
    permissions: buyer,
  });
}

function loaded(user: UserResponse) {
  signIn(user);
  hooks.profile.mockReturnValue({ data: user, isError: false, isFetching: false, refetch: vi.fn() });
  hooks.tos.mockReturnValue({ data: accepted, isPending: false, isError: false, refetch: vi.fn() });
}

function render() {
  act(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <ProfileView />
      </I18nextProvider>,
    ),
  );
}

const text = () => host.textContent ?? '';
const mailto = (address: string) => host.querySelector(`a[href="mailto:${address}"]`);

beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.clearAllMocks();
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

it('S1: shows a member their details and names the GEWIS secretary as the one who changes them', () => {
  loaded(member);
  render();
  expect(text()).toContain('Anna Jansen');
  expect(text()).toContain('GEWIS member account');
  expect(text()).toContain('anna@example.test');
  expect(text()).toContain('Number7001');
  expect(text()).toContain('Allowed');
  expect(text()).toContain('18 or older');
  expect(text()).toContain('This comes from the GEWIS member administration.');
  expect(text()).toContain('contact the GEWIS secretary at secretary@gewis.nl');
  expect(mailto('secretary@gewis.nl')).not.toBeNull();
  expect(text()).toContain('You sign in with your GEWIS account.');
  expect(text()).toContain('Terms of Service: version 1.0, accepted on September 2, 2026.');
  expect(host.querySelector('a[href="/terms"]')?.textContent).toBe('Read the terms');
  expect(mailto('privacy@gewis.nl')).not.toBeNull();
  expect(text()).not.toContain('Account valid until');
  expect(host.querySelectorAll('input, textarea, select')).toHaveLength(0);
});

it('never puts a member’s SudoSOS id in the page text or attributes', () => {
  loaded({ ...member, nickname: 'Annie' });
  render();
  expect(text()).toContain('Anna “Annie” Jansen');
  expect(host.innerHTML).not.toContain(`E${MEMBER_ID}`);
  expect(host.innerHTML).not.toContain(String(MEMBER_ID));
});

it('S2: shows a local account holder what only the administration can change and until when', () => {
  loaded(local);
  render();
  expect(text()).toContain('Local account');
  expect(text()).toContain('NumberE42');
  expect(text()).toContain('Account valid until');
  expect(text()).toContain('March 3, 2027');
  expect(text()).toContain('To extend it, email bacpm@gewis.nl.');
  expect(text()).toContain('Not allowed');
  expect(text()).toContain('Not confirmed');
  expect(text()).toContain('Only the SudoSOS administration can change these details. Email bacpm@gewis.nl.');
  expect(text()).not.toContain('GEWIS member administration');
  expect(text()).not.toContain('Sign-in');
  expect(host.querySelectorAll('a[href="mailto:bacpm@gewis.nl"]')).toHaveLength(2);
});

it('tells a local account holder without an email address what they miss', () => {
  loaded({ ...local, email: '' });
  render();
  expect(text()).toContain('No email address on file. You will not get receipts or reminders until one is added.');
});

it('S11: gives an invoice account its details without the sign-in card or the terms row', () => {
  loaded({ ...local, type: 'INVOICE', tosRequired: false, acceptedToS: 'NOT_REQUIRED', expiryDate: null });
  hooks.tos.mockReturnValue({ data: { ...accepted, status: 'NOT_REQUIRED' }, isPending: false, isError: false });
  render();
  expect(text()).toContain('Invoice account');
  expect(text()).not.toContain('Sign-in');
  expect(text()).not.toContain('Terms of Service');
  expect(text()).toContain('Want a copy of your data, or close your account?');
});

it.each([
  [member, 'Your account is inactive. You can still top up and see your history, but you cannot buy at the till. If this is wrong, email bacpm@gewis.nl.'],
  [
    { ...local, expiryDate: '2026-11-30T12:00:00Z' },
    'Your account is inactive since November 30, 2026. You can still top up and see your history, but you cannot buy at the till. To reactivate it, email bacpm@gewis.nl.',
  ],
])('S10: explains an inactive %s account under the heading', (user, notice) => {
  loaded({ ...user, active: false });
  render();
  const status = [...host.querySelectorAll('[role=status]')].find((item) => item.textContent?.includes('inactive'));
  expect(status?.textContent).toBe(notice);
  expect(text()).toContain('Your details');
});

it('offers another try when the profile cannot be loaded', () => {
  signIn(member);
  const refetch = vi.fn();
  hooks.profile.mockReturnValue({ data: undefined, isError: true, isFetching: false, refetch });
  hooks.tos.mockReturnValue({ data: undefined, isPending: true, isError: false });
  render();
  expect(host.querySelector('[role=alert]')?.textContent).toContain('Your profile could not be loaded.');
  const retry = [...host.querySelectorAll('button')].find((item) => item.textContent === 'Try again');
  act(() => retry?.click());
  expect(refetch).toHaveBeenCalledOnce();
  expect(text()).not.toContain('Sign-in');
});

it('S13: keeps titles and labels real while the profile loads, with one loading status', () => {
  signIn(member);
  hooks.profile.mockReturnValue({ data: undefined, isError: false, isFetching: true, isPending: true });
  hooks.tos.mockReturnValue({ data: undefined, isPending: true, isError: false });
  render();
  const statuses = host.querySelectorAll('[role=status]');
  expect(statuses).toHaveLength(1);
  expect(statuses[0]?.textContent).toBe('Loading profile');
  for (const label of ['Profile', 'Your details', 'Name', 'Email', 'Number', 'Age check', 'Sign-in', 'Privacy', 'Appearance']) {
    expect(text()).toContain(label);
  }
  expect(text()).not.toContain('7001');
  expect(host.innerHTML).not.toContain(String(MEMBER_ID));
});

it('keeps room for the validity row while a local account loads', () => {
  signIn(local);
  hooks.profile.mockReturnValue({ data: undefined, isError: false, isFetching: true, isPending: true });
  hooks.tos.mockReturnValue({ data: undefined, isPending: true, isError: false });
  render();
  expect(text()).toContain('Account valid until');
  expect(text()).toContain('To extend it, email bacpm@gewis.nl.');
  expect(text()).not.toContain('E42');
});

it('tells a failed terms read apart from terms that are not required, and retries only the terms', () => {
  loaded(member);
  const profileRefetch = vi.fn();
  const termsRefetch = vi.fn();
  hooks.profile.mockReturnValue({ data: member, isError: false, isFetching: false, refetch: profileRefetch });
  hooks.tos.mockReturnValue({ data: undefined, isPending: true, isError: true, isFetching: false, refetch: termsRefetch });
  render();
  expect(text()).toContain('The terms could not be loaded.');
  expect(host.querySelector('a[href="/terms"]')?.textContent).toBe('Read the terms');
  const retry = [...host.querySelectorAll('button')].find((item) => item.textContent === 'Try again');
  act(() => retry?.click());
  expect(termsRefetch).toHaveBeenCalledOnce();
  expect(profileRefetch).not.toHaveBeenCalled();
});

it('shows the Dutch profile in natural Dutch', async () => {
  loaded(member);
  await i18n.changeLanguage('nl');
  render();
  expect(text()).toContain('GEWIS-lidaccount');
  expect(text()).toContain('Je gegevens');
  expect(text()).toContain('Algemene voorwaarden: versie 1.0, geaccepteerd op 2 september 2026.');
});
