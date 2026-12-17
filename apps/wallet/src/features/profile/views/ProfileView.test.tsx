// @vitest-environment happy-dom
import { SudososApiProvider, type EmailPreferences, type PermissionEntry, type UserResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { ProfileView } from './ProfileView';

const hooks = vi.hoisted(() => ({ session: vi.fn(), profile: vi.fn(), tos: vi.fn(), emails: vi.fn() }));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: hooks.session,
  useProfile: hooks.profile,
  useTosStatus: hooks.tos,
  useEmailPreferences: hooks.emails,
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
  { action: 'delete', relation: 'own', resource: 'Authenticator', attributes: ['nfcCode'] },
  { action: 'get', relation: 'own', resource: 'UserNotificationPreference', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'UserNotificationPreference', attributes: ['*'] },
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

const preference = (id: number, type: string, enabled = false) => ({ id, type, channel: 'EMAIL', enabled, isMandatory: false });
const bothEmails: EmailPreferences = {
  own: preference(11, 'TransactionNotificationSelf'),
  chargedByOther: preference(12, 'TransactionNotificationChargedByOther'),
};

let host: HTMLDivElement;
let root: Root;
const api = vi.fn<(request: Request) => Promise<Response>>();

function signIn(user: Pick<UserResponse, 'id' | 'type'>, permissions = buyer) {
  hooks.session.mockReturnValue({
    user: { id: user.id, type: user.type },
    token: 'e30.e30.sig',
    status: 'authenticated',
    hydrated: true,
    permissions,
  });
}

function loaded(user: UserResponse, permissions = buyer) {
  signIn(user, permissions);
  hooks.profile.mockReturnValue({ data: user, dataUpdatedAt: 1, isError: false, isFetching: false, refetch: vi.fn() });
  hooks.tos.mockReturnValue({ data: accepted, isPending: false, isError: false, refetch: vi.fn() });
}

function render() {
  act(() =>
    root.render(
      <SudososApiProvider baseUrl="http://api.test">
        <I18nextProvider i18n={i18n}>
          <ProfileView />
        </I18nextProvider>
      </SudososApiProvider>,
    ),
  );
}

const text = () => host.textContent ?? '';
const mailto = (address: string) => host.querySelector(`a[href="mailto:${address}"]`);
const buttonIn = (scope: ParentNode, name: string) =>
  [...scope.querySelectorAll('button')].find((item) => item.textContent === name);
const dialog = () => document.querySelector<HTMLElement>('[role=dialog]');
const requests = (method: string, path: string) =>
  api.mock.calls.map(([request]) => request).filter((request) => request.method === method && new URL(request.url).pathname === path);
const pinInputs = () => [...(dialog()?.querySelectorAll('input') ?? [])];
const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;

function typeInto(input: HTMLInputElement | undefined, value: string) {
  act(() => {
    valueSetter.call(input, value);
    input?.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function submitPin(pin: string, repeat = pin) {
  const [first, second] = pinInputs();
  typeInto(first, pin);
  typeInto(second, repeat);
  await act(async () => dialog()?.querySelector('form')?.requestSubmit());
}

function openPinDialog() {
  act(() => buttonIn(host, 'Change PIN')?.click());
  expect(dialog()?.querySelector('h2')?.textContent).toBe('Change PIN');
}

const respond = (status: number, body?: unknown) =>
  body === undefined ? new Response(null, { status }) : Response.json(body, { status });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  api.mockReset();
  api.mockImplementation(async () => respond(204));
  vi.stubGlobal('fetch', api);
  hooks.emails.mockReturnValue({ data: bothEmails, dataUpdatedAt: 1, isError: false, isFetching: false, refetch: vi.fn() });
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
  expect(text().split('Your details')[0]).toBe('ProfileGEWIS member account');
  expect(text()).toContain('GEWIS member account');
  expect(text()).toContain('anna@example.test');
  expect(text()).toContain('Number7001');
  expect(text()).toContain('Allowed');
  expect(text()).toContain('18 or older');
  expect(text()).toContain('This comes from the GEWIS member administration.');
  expect(text()).toContain('contact the GEWIS secretary at secretary@gewis.nl');
  expect(mailto('secretary@gewis.nl')).not.toBeNull();
  expect(text()).not.toContain('Sign-in');
  expect(text()).toContain('Terms of Service: version 1.0, accepted on September 2, 2026.');
  expect(host.querySelector('a[href="/terms"]')?.textContent).toBe('Read the terms');
  expect(mailto('privacy@gewis.nl')).not.toBeNull();
  expect(text()).not.toContain('Account valid until');
  expect(host.querySelectorAll('input, textarea, select')).toHaveLength(0);
});

it('never puts a member’s SudoSOS id in the page text or attributes', () => {
  loaded({ ...member, nickname: 'Annie' });
  render();
  expect(text()).toContain('NicknameAnnie');
  expect(text()).not.toContain('Anna “Annie” Jansen');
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

function privacyCard() {
  return [...host.querySelectorAll('h2')].find((heading) => heading.textContent === 'Privacy')?.parentElement;
}

function follows(earlier: Node | null | undefined, later: Node | null | undefined) {
  return !!earlier && !!later && !!(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
}

const paragraphWith = (scope: ParentNode | null | undefined, start: string) =>
  [...(scope?.querySelectorAll('p') ?? [])].find((item) => item.textContent?.startsWith(start));

it('puts the consent switch first, then the export and closure copy, and the terms line last', () => {
  loaded({ ...member, extensiveDataProcessing: true }, [...buyer, consentGrant]);
  render();
  const card = privacyCard();
  const consent = card?.querySelector('[role=switch]');
  const data = paragraphWith(card, 'Want a copy of your data');
  const terms = paragraphWith(card, 'Terms of Service: version 1.0');
  const readTerms = card?.querySelector('a[href="/terms"]');
  expect(follows(consent, data)).toBe(true);
  expect(follows(data, terms)).toBe(true);
  expect(follows(terms, readTerms)).toBe(true);
  expect(card?.lastElementChild?.contains(readTerms!)).toBe(true);
  expect(terms?.parentElement?.className).toContain('text-muted-foreground');
  expect(terms?.parentElement?.className).toContain('text-sm');
  expect(data?.className).not.toContain('text-muted-foreground');
});

it('keeps a failed terms read in the terms line at the bottom of the privacy card', () => {
  loaded(member);
  hooks.tos.mockReturnValue({ data: undefined, isPending: true, isError: true, isFetching: false, refetch: vi.fn() });
  render();
  const card = privacyCard();
  const failed = paragraphWith(card, 'The terms could not be loaded.');
  expect(follows(paragraphWith(card, 'Want a copy of your data'), failed)).toBe(true);
  expect(card?.lastElementChild?.contains(failed!)).toBe(true);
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
  for (const label of ['Profile', 'Your details', 'Name', 'Email', 'Number', 'Age check', 'Privacy', 'Appearance']) {
    expect(text()).toContain(label);
  }
  expect(text()).not.toContain('Sign-in');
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

it('S1: tells a member to type their member number at the till, never their SudoSOS id', () => {
  loaded(member);
  render();
  expect(text()).toContain('Paying at the till');
  expect(text()).toContain('At the till, type your number 7001 and your PIN.');
  openPinDialog();
  expect(document.body.innerHTML).not.toContain(String(MEMBER_ID));
});

it('tells everyone else to press E before their number', () => {
  loaded(local);
  render();
  expect(text()).toContain('At the till, type your number E42 (press E first) and your PIN.');
});

it('S3: changes the PIN, closes the dialog, says so and returns focus to Change PIN', async () => {
  loaded(member);
  render();
  openPinDialog();
  const [first, second] = pinInputs();
  expect(first?.labels?.[0]?.textContent).toBe('New PIN');
  expect(second?.labels?.[0]?.textContent).toBe('Repeat new PIN');
  for (const input of [first, second]) {
    expect(input?.getAttribute('inputmode')).toBe('numeric');
    expect(input?.getAttribute('autocomplete')).toBe('new-password');
  }
  await submitPin('1357');
  const [request] = requests('PUT', `/users/${MEMBER_ID}/authenticator/pin`);
  expect(await request?.json()).toEqual({ pin: '1357' });
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(host.querySelector('[role=status]')?.textContent).toBe('Your PIN has changed. Use it at the till from now on.');
  await vi.waitFor(() => expect(document.activeElement).toBe(buttonIn(host, 'Change PIN')));
});

it('S4: refuses a PIN that is not four digits, and a repeat that differs, without sending anything', async () => {
  loaded(member);
  render();
  openPinDialog();
  for (const pin of ['12a4', '123', ' 123', '-123', '0x1F', '１２３４']) {
    await submitPin(pin);
    const errors = pinInputs().map((input) => document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent);
    expect(errors, pin).toEqual(['Use exactly 4 digits.', 'Use exactly 4 digits.']);
  }
  await submitPin('1357', '1358');
  expect(dialog()?.textContent).toContain('The PINs do not match.');
  expect(dialog()?.textContent).not.toContain('Use exactly 4 digits.');
  expect(requests('PUT', `/users/${MEMBER_ID}/authenticator/pin`)).toHaveLength(0);
});

it('S14: keeps both PINs typed when the save fails, and a second try succeeds', async () => {
  loaded(member);
  api.mockImplementationOnce(async () => respond(500, { message: 'Internal server error' }));
  render();
  openPinDialog();
  await submitPin('1357');
  await vi.waitFor(() =>
    expect(dialog()?.querySelector('[role=alert]')?.textContent).toBe('That did not save. Check your connection and try again.'),
  );
  expect(pinInputs().map((input) => input.value)).toEqual(['1357', '1357']);
  await act(async () => dialog()?.querySelector('form')?.requestSubmit());
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(requests('PUT', `/users/${MEMBER_ID}/authenticator/pin`)).toHaveLength(2);
  expect(host.querySelector('[role=status]')?.textContent).toContain('Your PIN has changed.');
});

it('S9: unlinks a card after confirming, then says no card is linked on a second try', async () => {
  loaded(member);
  api.mockImplementationOnce(async () => respond(204));
  api.mockImplementationOnce(async () => respond(403, 'No saved nfc'));
  render();
  act(() => buttonIn(host, 'Unlink card')?.click());
  expect(dialog()?.textContent).toContain(
    'Unlink your NFC card? You can no longer pay by tapping it until you link a card again at the till.',
  );
  expect(buttonIn(dialog()!, 'Cancel')).toBeDefined();
  await act(async () => buttonIn(dialog()!, 'Unlink')?.click());
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(host.querySelector('[role=status]')?.textContent).toBe('Card unlinked.');
  act(() => buttonIn(host, 'Unlink card')?.click());
  await act(async () => buttonIn(dialog()!, 'Unlink')?.click());
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(host.querySelector('[role=status]')?.textContent).toBe('No card is linked to your account.');
  expect(requests('DELETE', `/users/${MEMBER_ID}/authenticator/nfc`)).toHaveLength(2);
});

it('keeps the unlink dialog open with the save-failure copy when unlinking fails otherwise', async () => {
  loaded(member);
  api.mockImplementationOnce(async () => respond(403, 'Forbidden'));
  render();
  act(() => buttonIn(host, 'Unlink card')?.click());
  await act(async () => buttonIn(dialog()!, 'Unlink')?.click());
  await vi.waitFor(() =>
    expect(dialog()?.querySelector('[role=alert]')?.textContent).toBe('That did not save. Check your connection and try again.'),
  );
  expect(host.querySelector('[role=status]')?.textContent).toBe('');
});

it('offers no unlink without the grant to delete the card', () => {
  loaded(member, buyer.filter((entry) => entry.action !== 'delete'));
  render();
  expect(buttonIn(host, 'Change PIN')).toBeDefined();
  expect(buttonIn(host, 'Unlink card')).toBeUndefined();
});

const switches = () => [...host.querySelectorAll<HTMLButtonElement>('[role=switch]')];
const switchLabel = (item: HTMLButtonElement) => host.querySelector(`label[for="${item.id}"]`)?.textContent;

it('S7: gives a switch only to the optional receipts that exist, and lists what is always sent', () => {
  loaded(member);
  hooks.emails.mockReturnValue({ data: { own: bothEmails.own }, dataUpdatedAt: 1, isError: false, isFetching: false, refetch: vi.fn() });
  render();
  expect(switches().map(switchLabel)).toEqual(['Email me a receipt when I buy something']);
  expect(text()).not.toContain('Email me when someone else puts a purchase on my account');
  expect(text()).toContain(
    'We always email you about debt, fines, inactivity costs, account expiry and sign-in changes.',
  );
});

it('S7: saves a receipt choice as soon as it is switched', async () => {
  loaded(member);
  api.mockImplementation(async () => respond(200, { ...bothEmails.own, enabled: true }));
  render();
  expect(switches().map(switchLabel)).toEqual([
    'Email me a receipt when I buy something',
    'Email me when someone else puts a purchase on my account',
  ]);
  await act(async () => switches()[0]?.click());
  await vi.waitFor(() => expect(switches()[0]?.getAttribute('aria-busy')).toBeNull());
  const [request] = requests('PATCH', '/user-notification-preferences/11');
  expect(await request?.json()).toEqual({ enabled: true });
  expect(switches().map((item) => item.getAttribute('aria-checked'))).toEqual(['true', 'false']);
  expect(host.querySelector('[role=alert]')).toBeNull();
});

it('puts a switch back and says so when its save fails', async () => {
  loaded(member);
  let fail!: () => void;
  api.mockImplementation(
    () => new Promise((resolve) => { fail = () => resolve(respond(500, { message: 'Internal server error' })); }),
  );
  render();
  await act(async () => switches()[1]?.click());
  expect(switches()[1]?.getAttribute('aria-checked')).toBe('true');
  expect(switches()[1]?.getAttribute('aria-busy')).toBe('true');
  await act(async () => fail());
  await vi.waitFor(() => expect(switches()[1]?.getAttribute('aria-checked')).toBe('false'));
  const alert = host.querySelector('[role=alert]');
  expect(alert?.textContent).toBe('That did not save. Check your connection and try again.');
  expect(switches()[1]?.getAttribute('aria-describedby')).toBe(alert?.id);
});

it('does not ask for the email choices of an account that may not read them', () => {
  loaded(member, buyer.filter((entry) => entry.resource !== 'UserNotificationPreference'));
  render();
  expect(text()).not.toContain('Emails');
  expect(hooks.emails).toHaveBeenCalledWith(MEMBER_ID, { enabled: false });
});

it('asks for the email choices when the card shows', () => {
  loaded(member);
  render();
  expect(hooks.emails).toHaveBeenCalledWith(MEMBER_ID, { enabled: true });
});

it('rolls a failed second change back to what the first change saved', async () => {
  loaded(member);
  api.mockImplementationOnce(async () => respond(200, { ...bothEmails.own, enabled: true }));
  api.mockImplementationOnce(async () => respond(500, { message: 'Internal server error' }));
  render();
  await act(async () => switches()[0]?.click());
  await vi.waitFor(() => expect(switches()[0]?.getAttribute('aria-busy')).toBeNull());
  expect(switches()[0]?.getAttribute('aria-checked')).toBe('true');
  await act(async () => switches()[0]?.click());
  await vi.waitFor(() => expect(host.querySelector('[role=alert]')).not.toBeNull());
  expect(switches()[0]?.getAttribute('aria-checked')).toBe('true');
  expect(requests('PATCH', '/user-notification-preferences/11')).toHaveLength(2);
});

it('shows the receipt choices read-only without the grant to change them', () => {
  loaded(member, buyer.filter((entry) => !(entry.resource === 'UserNotificationPreference' && entry.action === 'update')));
  render();
  expect(switches()).toHaveLength(2);
  expect(switches().every((item) => item.disabled)).toBe(true);
});

it('offers another try when the email choices cannot be loaded', () => {
  loaded(member);
  const refetch = vi.fn();
  hooks.emails.mockReturnValue({ data: undefined, dataUpdatedAt: 0, isError: true, isFetching: false, refetch });
  render();
  expect(text()).toContain('Your email choices could not be loaded.');
  expect(text()).toContain('We always email you about debt');
  const card = [...host.querySelectorAll('h2')].find((heading) => heading.textContent === 'Emails')?.parentElement;
  act(() => buttonIn(card!, 'Try again')?.click());
  expect(refetch).toHaveBeenCalledOnce();
});

it('shows the till and emails cards in Dutch', async () => {
  loaded(local);
  await i18n.changeLanguage('nl');
  render();
  expect(text()).toContain('Typ aan de kassa je nummer E42 (druk eerst op E) en je pincode.');
  expect(text()).toContain('Mail me een bon als ik iets koop');
  expect(buttonIn(host, 'Pincode wijzigen')).toBeDefined();
});

const localGrants: PermissionEntry[] = [
  ...buyer,
  { action: 'update', relation: 'own', resource: 'Authenticator', attributes: ['password'] },
  { action: 'update', relation: 'own', resource: 'User', attributes: ['email'] },
];
const consentGrant: PermissionEntry = {
  action: 'update',
  relation: 'own',
  resource: 'User',
  attributes: ['extensiveDataProcessing'],
};
const dialogInputs = () => [...(dialog()?.querySelectorAll('input') ?? [])];
const describedBy = (input: HTMLInputElement) =>
  (input.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .filter(Boolean);
const RULE = 'At least 8 characters, with a lowercase letter, an uppercase letter, a number and a symbol.';

async function submitPassword(password: string, repeat = password) {
  const [first, second] = dialogInputs();
  typeInto(first, password);
  typeInto(second, repeat);
  await act(async () => dialog()?.querySelector('form')?.requestSubmit());
}

function openPasswordDialog() {
  act(() => buttonIn(host, 'Change password')?.click());
  expect(dialog()?.querySelector('h2')?.textContent).toBe('Change password');
}

it('S5: gives a local account with the grant a password form with two fields and the rule line', () => {
  loaded(local, localGrants);
  render();
  expect(text()).toContain('Sign-in');
  openPasswordDialog();
  const [first, second] = dialogInputs();
  expect(dialogInputs()).toHaveLength(2);
  expect(first?.labels?.[0]?.textContent).toBe('New password');
  expect(second?.labels?.[0]?.textContent).toBe('Repeat new password');
  for (const input of [first, second]) {
    expect(input?.type).toBe('password');
    expect(input?.getAttribute('autocomplete')).toBe('new-password');
  }
  expect(describedBy(first!)).toEqual([RULE]);
  expect(dialog()?.textContent).not.toContain('Current password');
});

it('S5: refuses a weak password and a repeat that differs without sending anything, keeping what was typed', async () => {
  loaded(local, localGrants);
  render();
  openPasswordDialog();
  await submitPassword('password');
  const [first, second] = dialogInputs();
  expect(first?.getAttribute('aria-invalid')).toBe('true');
  expect(describedBy(first!)).toEqual([RULE]);
  expect(first?.value).toBe('password');
  await submitPassword('Str0ng!Pass', 'Str0ng!Pas');
  expect(describedBy(second!)).toEqual(['The passwords do not match.']);
  expect(first?.getAttribute('aria-invalid')).toBeNull();
  expect(requests('PUT', `/users/42/authenticator/local`)).toHaveLength(0);
});

it('S5: changes the password, closes the dialog, says so and returns focus to Change password', async () => {
  loaded(local, localGrants);
  render();
  openPasswordDialog();
  await submitPassword('Str0ng!Pass');
  const [request] = requests('PUT', '/users/42/authenticator/local');
  expect(await request?.json()).toEqual({ password: 'Str0ng!Pass' });
  await vi.waitFor(() => expect(dialog()).toBeNull());
  const card = [...host.querySelectorAll('h2')].find((heading) => heading.textContent === 'Sign-in')?.parentElement;
  expect(card?.querySelector('[role=status]')?.textContent).toBe('Your password has changed.');
  await vi.waitFor(() => expect(document.activeElement).toBe(buttonIn(host, 'Change password')));
});

it('S5: keeps both passwords typed when the save fails, and a second try succeeds', async () => {
  loaded(local, localGrants);
  api.mockImplementationOnce(async () => respond(500, { message: 'Internal server error' }));
  render();
  openPasswordDialog();
  await submitPassword('Str0ng!Pass');
  await vi.waitFor(() =>
    expect(dialog()?.querySelector('[role=alert]')?.textContent).toBe('That did not save. Check your connection and try again.'),
  );
  expect(dialogInputs().map((input) => input.value)).toEqual(['Str0ng!Pass', 'Str0ng!Pass']);
  await act(async () => dialog()?.querySelector('form')?.requestSubmit());
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(requests('PUT', '/users/42/authenticator/local')).toHaveLength(2);
});

it('S6: A GEWIS member sees no sign-in section', () => {
  loaded(member, localGrants);
  render();
  expect(text()).not.toContain('Sign-in');
  expect(buttonIn(host, 'Change password')).toBeUndefined();
  expect(host.querySelectorAll('input[type=password]')).toHaveLength(0);
});

const consentSwitch = () =>
  switches().find((item) => switchLabel(item)?.startsWith('Allow SudoSOS to use my purchase history'));

it('S8: gives a member with the grant the consent switch with the terms wording', () => {
  loaded({ ...member, extensiveDataProcessing: true }, [...buyer, consentGrant]);
  render();
  expect(switchLabel(consentSwitch()!)).toBe(
    'Allow SudoSOS to use my purchase history for statistics, such as SudoSOS Wrapped and organ rankings.',
  );
  expect(consentSwitch()?.getAttribute('aria-checked')).toBe('true');
});

it.each(['INVOICE', 'VOUCHER', 'ORGAN'])('S11: gives a %s account no consent switch, even with the grant', (type) => {
  loaded({ ...local, type, tosRequired: false, acceptedToS: 'NOT_REQUIRED', expiryDate: null }, [...buyer, consentGrant]);
  render();
  expect(consentSwitch()).toBeUndefined();
  expect(text()).toContain('Want a copy of your data, or close your account?');
});

it('offers no consent switch without the grant', () => {
  loaded({ ...member, extensiveDataProcessing: true });
  render();
  expect(consentSwitch()).toBeUndefined();
});

it('S8: asks before withdrawing consent; Keep leaves it on and sends nothing', async () => {
  loaded({ ...member, extensiveDataProcessing: true }, [...buyer, consentGrant]);
  render();
  await act(async () => consentSwitch()?.click());
  expect(dialog()?.querySelector('h2')?.textContent).toBe('Stop using your purchase history?');
  expect(dialog()?.textContent).toContain('Your SudoSOS Wrapped will be deleted. You can turn this on again later.');
  await act(async () => buttonIn(dialog()!, 'Keep')?.click());
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(consentSwitch()?.getAttribute('aria-checked')).toBe('true');
  expect(requests('PATCH', `/users/${MEMBER_ID}`)).toHaveLength(0);
  await vi.waitFor(() => expect(document.activeElement).toBe(consentSwitch()));
});

it('S8: withdraws consent after Stop, and gives it again without asking', async () => {
  loaded({ ...member, extensiveDataProcessing: true }, [...buyer, consentGrant]);
  api.mockImplementation(async () => respond(200, member));
  render();
  await act(async () => consentSwitch()?.click());
  await act(async () => buttonIn(dialog()!, 'Stop')?.click());
  await vi.waitFor(() => expect(dialog()).toBeNull());
  await vi.waitFor(() => expect(consentSwitch()?.getAttribute('aria-busy')).toBeNull());
  expect(consentSwitch()?.getAttribute('aria-checked')).toBe('false');
  await vi.waitFor(() => expect(document.activeElement).toBe(consentSwitch()));

  await act(async () => consentSwitch()?.click());
  expect(dialog()).toBeNull();
  await vi.waitFor(() => expect(consentSwitch()?.getAttribute('aria-busy')).toBeNull());
  expect(consentSwitch()?.getAttribute('aria-checked')).toBe('true');
  const bodies = await Promise.all(requests('PATCH', `/users/${MEMBER_ID}`).map((request) => request.json()));
  expect(bodies).toEqual([{ extensiveDataProcessing: false }, { extensiveDataProcessing: true }]);
});

it('S8: puts the consent switch back on and says so when withdrawing fails', async () => {
  loaded({ ...member, extensiveDataProcessing: true }, [...buyer, consentGrant]);
  let fail!: () => void;
  api.mockImplementation(
    () => new Promise((resolve) => { fail = () => resolve(respond(500, { message: 'Internal server error' })); }),
  );
  render();
  await act(async () => consentSwitch()?.click());
  await act(async () => buttonIn(dialog()!, 'Stop')?.click());
  expect(consentSwitch()?.getAttribute('aria-checked')).toBe('false');
  expect(consentSwitch()?.getAttribute('aria-busy')).toBe('true');
  await act(async () => fail());
  await vi.waitFor(() => expect(consentSwitch()?.getAttribute('aria-checked')).toBe('true'));
  const alert = host.querySelector('[role=alert]');
  expect(alert?.textContent).toBe('That did not save. Check your connection and try again.');
  expect(consentSwitch()?.getAttribute('aria-describedby')).toBe(alert?.id);
});

it('keeps room for the consent switch and the password button while a local account loads', () => {
  signIn(local, [...localGrants, consentGrant]);
  hooks.profile.mockReturnValue({ data: undefined, isError: false, isFetching: true, isPending: true });
  hooks.tos.mockReturnValue({ data: undefined, isPending: true, isError: false });
  render();
  expect(text()).toContain('Allow SudoSOS to use my purchase history');
  expect(consentSwitch()).toBeUndefined();
  expect(buttonIn(host, 'Change password')).toBeDefined();
  expect(host.querySelectorAll('[role=status]')).toHaveLength(1);
});

it('shows the password form and the consent switch in Dutch', async () => {
  loaded({ ...local, extensiveDataProcessing: true }, [...localGrants, consentGrant]);
  await i18n.changeLanguage('nl');
  render();
  expect(text()).toContain('SudoSOS mag mijn aankoopgeschiedenis gebruiken voor statistieken');
  act(() => buttonIn(host, 'Wachtwoord wijzigen')?.click());
  expect(dialog()?.textContent).toContain('Herhaal nieuw wachtwoord');
});
