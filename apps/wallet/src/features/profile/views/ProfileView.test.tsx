// @vitest-environment happy-dom
import {
  can,
  SudososApiProvider,
  type EmailPreferences,
  type OrganBrandingResponse,
  type PermissionEntry,
  type SessionOrgan,
  type UserResponse,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { ProfileView } from './ProfileView';

const hooks = vi.hoisted(() => ({ session: vi.fn(), profile: vi.fn(), tos: vi.fn(), emails: vi.fn() }));

vi.mock('@sudosos/api', async (original) => {
  const actual = await original<typeof import('@sudosos/api')>();
  return {
    ...actual,
    useSession: hooks.session,
    useProfile: hooks.profile,
    useTosStatus: hooks.tos,
    useEmailPreferences: hooks.emails,
    useSaveBetaPreference: () => ({ save: vi.fn(), pending: false, failed: false }),
    useSessionTheme: <T extends string>(defaultTheme: T, isKnownTheme: (value: string) => value is T) => {
      const session = hooks.session() as {
        user: { id: number } | null;
        token: string | null;
        status: string;
        hydrated: boolean;
        organs: readonly SessionOrgan[];
        organBranding: readonly OrganBrandingResponse[];
        can: (action: string, relation: string | readonly string[], resource: string, attribute?: string) => boolean;
      };
      const unlocked = actual.unlockedOrganThemes(session.organBranding, session.organs, isKnownTheme);
      const options = actual.buildUnlockedThemeOptions(unlocked, defaultTheme);
      const hasUnlockedThemes = options.length > 1;
      const canReadSettings = session.can('get', 'own', 'User', 'settings');
      const canEdit = session.can('update', 'own', 'User', 'settings');
      const shouldFetchSettings =
        session.status === 'authenticated' &&
        session.hydrated &&
        session.user !== null &&
        hasUnlockedThemes &&
        canReadSettings;
      const settings = actual.useUserSettings(session.user?.id, { enabled: shouldFetchSettings });
      const resolved = actual.resolveThemeChoice({
        unlocked,
        choice: shouldFetchSettings ? settings.data?.themeChoice : undefined,
        defaultTheme,
      });
      const resolvedTheme: T | null = !session.token
        ? defaultTheme
        : !session.hydrated
          ? null
          : !hasUnlockedThemes
            ? defaultTheme
            : shouldFetchSettings && settings.isPending
              ? null
              : resolved.theme;
      const settingsState: 'loading' | 'failed' | 'ready' = !shouldFetchSettings
        ? 'ready'
        : settings.data !== undefined
          ? 'ready'
          : settings.isError && !settings.isFetching
            ? 'failed'
            : 'loading';
      return {
        resolvedTheme,
        theme: resolved.theme,
        autoTheme: resolved.autoTheme,
        isAuto: resolved.isAuto,
        unlocked,
        options,
        hasUnlockedThemes,
        settingsState,
        canEdit,
        refetch: () => void settings.refetch(),
      };
    },
  };
});
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Link: ({ to, children, className }: { to: string; children?: ReactNode; className?: string }) => (
    <a className={className} href={to}>{children}</a>
  ),
}));

const i18n = createSudososI18n({ en: { profile: en }, nl: { profile: nl } });

const buyer: PermissionEntry[] = [
  { action: 'get', relation: 'own', resource: 'User', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'UserDataExport', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'User', attributes: ['settings'] },
  { action: 'update', relation: 'own', resource: 'Authenticator', attributes: ['pin'] },
  { action: 'delete', relation: 'own', resource: 'Authenticator', attributes: ['nfcCode'] },
  { action: 'get', relation: 'own', resource: 'UserNotificationPreference', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'UserNotificationPreference', attributes: ['*'] },
];

const twoOrgansBranding: OrganBrandingResponse[] = [
  { organId: 10, theme: 'grolsch-green', themeTier: 'committee' },
  { organId: 20, theme: 'gepwnage-yellow', themeTier: 'fraternity' },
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
let wide = true;
const widthListeners = new Set<() => void>();

function signIn(
  user: Pick<UserResponse, 'id' | 'type'>,
  permissions = buyer,
  organBranding: OrganBrandingResponse[] = [],
  organs: SessionOrgan[] = [],
) {
  hooks.session.mockReturnValue({
    user: { id: user.id, type: user.type },
    token: 'e30.e30.sig',
    status: 'authenticated',
    hydrated: true,
    permissions,
    organs,
    organBranding,
    can: (action: string, relation: string | readonly string[], resource: string, attribute?: string) =>
      can(permissions, action as never, relation as never, resource, attribute),
  });
}

function loaded(
  user: UserResponse,
  permissions = buyer,
  organBranding: OrganBrandingResponse[] = [],
  organs: SessionOrgan[] = [],
) {
  signIn(user, permissions, organBranding, organs);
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
  openSecurity();
  act(() => actionButton('Change PIN')?.click());
  expect(dialog()?.querySelector('h2')?.textContent).toBe('Change PIN');
}

const respond = (status: number, body?: unknown) =>
  body === undefined ? new Response(null, { status }) : Response.json(body, { status });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  api.mockReset();
  api.mockImplementation(async (request: Request) => {
    const pathname = new URL(request.url).pathname;
    if (pathname.endsWith('/settings')) {
      if (request.method === 'GET') {
        return respond(200, { betaEnabled: false, dashboardTheme: null, themeChoice: { mode: 'auto' } });
      }
      if (request.method === 'PATCH') {
        const body = (await request.json()) as { themeChoice?: unknown };
        return respond(200, {
          betaEnabled: false,
          dashboardTheme: null,
          themeChoice: body.themeChoice ?? { mode: 'auto' },
        });
      }
    }
    return respond(204);
  });
  vi.stubGlobal('fetch', api);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide,
    media: query,
    addEventListener: (_type: string, listener: () => void) => widthListeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => widthListeners.delete(listener),
  }));
  wide = true;
  widthListeners.clear();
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


const rowButton = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button[aria-expanded], button[aria-haspopup]')].find((item) =>
    item.textContent?.startsWith(name),
  );
const rowValue = (name: string) => rowButton(name)?.textContent?.slice(name.length);
function openRow(name: string) {
  const button = rowButton(name);
  expect(button, name).toBeDefined();
  act(() => button?.click());
  expect(button?.getAttribute('aria-expanded')).toBe('true');
  return document.getElementById(button?.getAttribute('aria-controls') ?? '') ?? dialog();
}
const actionButton = (name: string) =>
  [...(securityPanel()?.querySelectorAll('button') ?? [])].find((item) => item.textContent?.startsWith(name));
function securityPanel() {
  const id = (rowButton('Security') ?? rowButton('Beveiliging'))?.getAttribute('aria-controls');
  return id ? document.getElementById(id) : null;
}
function openSecurity() {
  const button = rowButton('Security');
  expect(button).toBeDefined();
  if (button?.getAttribute('aria-expanded') !== 'true') act(() => button?.click());
  expect(button?.getAttribute('aria-expanded')).toBe('true');
  return securityPanel();
}
const securityStatus = () => securityPanel()?.querySelector('[role=status]');
function openAccountDetails() {
  const more = buttonIn(host, 'View account details');
  act(() => more?.click());
  expect(more?.getAttribute('aria-expanded')).toBe('true');
}
const till = () =>
  [...host.querySelectorAll('h2')].find((heading) => ['Paying at the till', 'Betalen aan de kassa'].includes(heading.textContent ?? ''))
    ?.parentElement;
const tillButton = (name: string) =>
  [...(till()?.querySelectorAll('button') ?? [])].find((item) => item.textContent === name);
const tillStatus = () => till()?.querySelector('[role=status]');
const tillNumber = () => ({
  label: till()?.querySelector('dt')?.textContent,
  value: till()?.querySelector('dd')?.textContent,
});

it('S1: shows a member whose account this is, and the number to type at the till, before any click', () => {
  loaded(member);
  render();
  expect(text().split('Paying at the till')[0]).toBe('Profile');
  expect(text()).toContain('Anna Jansen');
  expect(host.querySelector('p')?.className).toContain('text-4xl leading-10 font-semibold tracking-tight');
  expect(text()).not.toContain('anna@example.test');
  expect(tillNumber()).toEqual({ label: 'Member number', value: '7001' });
  expect(tillButton('Change PIN')).toBeDefined();
  expect(tillButton('Unlink card')).toBeDefined();
  expect(text().match(/7001/g)).toHaveLength(1);
  expect(text()).not.toContain('Valid until');
  expect(text()).not.toContain('Balance below');
  expect(rowValue('Email receipts')).toBe('Never');
  expect(rowValue('Security')).toBe('PIN and NFC card');
  expect(rowButton('Password')).toBeUndefined();
  expect(host.querySelectorAll('input, textarea, select')).toHaveLength(0);
});

it('S1: names the GEWIS secretary as the one who changes the details, behind View account details', () => {
  loaded(member, [...buyer, consentGrant]);
  render();
  openAccountDetails();
  expect(text()).toContain('Emailanna@example.test');
  expect(text()).toContain('Balance below €0.00Allowed');
  expect(text()).toContain('18 or older');
  const link = mailto('secretary@gewis.nl');
  expect(link?.textContent).toBe('Wrong name, email or age?');
  expect(text()).not.toContain('extend your account');
  const panel = openRow('Data use');
  expect(panel?.querySelector('a[href="/terms"]')?.textContent).toBe('Terms of Service 1.0, accepted on September 2, 2026');
  expect(mailto('privacy@gewis.nl')).not.toBeNull();
});

it('never puts a member’s SudoSOS id in the page text or attributes', () => {
  loaded({ ...member, nickname: 'Annie' });
  render();
  openAccountDetails();
  expect(text()).toContain('NicknameAnnie');
  expect(text()).not.toContain('Anna “Annie” Jansen');
  openPinDialog();
  expect(document.body.innerHTML).not.toContain(`E${MEMBER_ID}`);
  expect(document.body.innerHTML).not.toContain(String(MEMBER_ID));
});

it('S2: shows a local account holder until when the account is valid, and who to contact about the details', () => {
  loaded(local);
  render();
  expect(text()).toContain('Valid until March 3, 2027');
  expect(tillNumber()).toEqual({ label: 'Number', value: 'E42' });
  expect(tillButton('Change PIN')).toBeDefined();
  openAccountDetails();
  expect(text()).toContain('Email');
  expect(text()).toContain('Not allowed');
  expect(text()).toContain('Not confirmed');
  expect(text()).not.toContain('Wrong name, email or age?');
  expect(mailto('bacpm@gewis.nl')?.textContent).toBe('Wrong details, or extend your account?');
});

it('tells a local account holder without an email address what they miss inside View account details', () => {
  loaded({ ...local, email: '' });
  render();
  expect(text()).not.toContain('No email address on file');
  openAccountDetails();
  expect(text()).toContain('EmailNo email address on file. You will not get receipts or reminders until one is added.');
});

it('S11: gives an invoice account a Privacy row without consent, data export, terms or password', () => {
  loaded({ ...local, type: 'INVOICE', tosRequired: false, acceptedToS: 'NOT_REQUIRED', expiryDate: null });
  hooks.tos.mockReturnValue({ data: { ...accepted, status: 'NOT_REQUIRED' }, isPending: false, isError: false });
  render();
  expect(rowButton('Data use')).toBeUndefined();
  expect(rowValue('Security')).toBe('PIN and NFC card');
  expect(rowButton('Password')).toBeUndefined();
  openAccountDetails();
  expect(mailto('bacpm@gewis.nl')?.textContent).toBe('Wrong details?');
  expect(rowValue('Privacy')).toBe('Request your data or close your account');
  const panel = openRow('Privacy');
  expect(panel?.textContent).toContain('Want a copy of your data, or close your account?');
  expect(buttonIn(panel!, 'Download my data')).toBeUndefined();
  expect(panel?.textContent).not.toContain('Terms of Service');
  expect(panel?.querySelector('[role=switch]')).toBeNull();
});

function follows(earlier: Node | null | undefined, later: Node | null | undefined) {
  return !!earlier && !!later && !!(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
}

const paragraphWith = (scope: ParentNode | null | undefined, start: string) =>
  [...(scope?.querySelectorAll('p') ?? [])].find((item) => item.textContent?.startsWith(start));

it('puts the consent switch first in Data use, then the data export and closure copy, and the terms line last', () => {
  loaded({ ...member, extensiveDataProcessing: true }, [...buyer, consentGrant]);
  render();
  expect(rowValue('Data use')).toBe('Wrapped, statistics and suggestions on');
  const panel = openRow('Data use');
  const consent = panel?.querySelector('[role=switch]');
  const downloadButton = buttonIn(panel!, 'Download my data');
  const closeCopy = paragraphWith(panel, 'Want to close your account?');
  const terms = panel?.querySelector('a[href="/terms"]');
  expect(follows(consent, downloadButton)).toBe(true);
  expect(follows(downloadButton, closeCopy)).toBe(true);
  expect(follows(closeCopy, terms)).toBe(true);
  expect(terms?.closest('.text-muted-foreground')).not.toBeNull();
  expect(closeCopy?.className).not.toContain('text-muted-foreground');
});

it('keeps a failed terms read inside the Data use row, and retries only the terms', () => {
  loaded(member, [...buyer, consentGrant]);
  const profileRefetch = vi.fn();
  const termsRefetch = vi.fn();
  hooks.profile.mockReturnValue({ data: member, isError: false, isFetching: false, refetch: profileRefetch });
  hooks.tos.mockReturnValue({ data: undefined, isPending: true, isError: true, isFetching: false, refetch: termsRefetch });
  render();
  const panel = openRow('Data use');
  const failed = paragraphWith(panel, 'The terms could not be loaded.');
  expect(follows(paragraphWith(panel, 'Want to close your account?'), failed)).toBe(true);
  expect(panel?.querySelector('a[href="/terms"]')?.textContent).toBe('Read the terms');
  act(() => buttonIn(panel!, 'Try again')?.click());
  expect(termsRefetch).toHaveBeenCalledOnce();
  expect(profileRefetch).not.toHaveBeenCalled();
});

it.each([
  [member, 'Your account is inactive. You can see your history and pay off a debt, but you cannot buy at the till or add money. If this is wrong, email bacpm@gewis.nl.'],
  [
    { ...local, expiryDate: '2026-11-30T12:00:00Z' },
    'Your account is inactive since November 30, 2026. You can see your history and pay off a debt, but you cannot buy at the till or add money. To reactivate it, email bacpm@gewis.nl.',
  ],
])('S10: explains an inactive %s account under the heading', (user, notice) => {
  loaded({ ...user, active: false });
  render();
  const status = [...host.querySelectorAll('[role=status]')].find((item) => item.textContent?.includes('inactive'));
  expect(status?.textContent).toBe(notice);
  expect(text()).toContain('Your details');
});

const payoutGrants: PermissionEntry[] = [
  { action: 'get', relation: 'own', resource: 'PayoutRequest', attributes: ['*'] },
  { action: 'get', relation: 'own', resource: 'Balance', attributes: ['*'] },
];
const withoutExport = buyer.filter((entry) => entry.resource !== 'UserDataExport');

it.each([
  ['with the data export', buyer],
  ['without the data export', withoutExport],
])('links to payouts beside the €0.00 rule for closing an account, %s', (_name, grants) => {
  loaded(member, [...grants, ...payoutGrants]);
  render();
  const link = openRow('Privacy')?.querySelector('a[href="/payouts"]');
  expect(link?.textContent).toBe('Request a payout');
  expect(link?.closest('p')?.textContent).toMatch(/only be closed when its balance is €0\.00\. Request a payout$/);
});

it.each([
  ['a member without the payout grant', member, buyer],
  ['an invoice account', { ...local, type: 'INVOICE' }, [...buyer, ...payoutGrants]],
])('shows no payout link to %s', (_name, user, grants) => {
  loaded(user, grants);
  render();
  const panel = openRow('Privacy');
  expect(panel?.textContent).toContain('An account can only be closed when its balance is €0.00.');
  expect(panel?.querySelector('a[href="/payouts"]')).toBeNull();
});

it('offers another try when the profile cannot be loaded, and keeps only the rows that do not depend on it', async () => {
  signIn(member, buyer, twoOrgansBranding);
  const refetch = vi.fn();
  hooks.profile.mockReturnValue({ data: undefined, isError: true, isFetching: false, refetch });
  hooks.tos.mockReturnValue({ data: undefined, isPending: true, isError: false });
  render();
  expect(host.querySelector('[role=alert]')?.textContent).toContain('Your profile could not be loaded.');
  act(() => buttonIn(host, 'Try again')?.click());
  expect(refetch).toHaveBeenCalledOnce();
  expect(text()).not.toContain('Paying at the till');
  expect(rowButton('Email receipts')).toBeUndefined();
  expect(rowValue('Privacy')).toBe('Request your data or close your account');
  await vi.waitFor(() => expect(rowValue('Colour theme')).toBe('GEPWNAGE yellow'));
});

it('S13: keeps titles and row names real while the profile loads, with one loading status', () => {
  signIn(member, [...buyer, consentGrant], twoOrgansBranding);
  hooks.profile.mockReturnValue({ data: undefined, isError: false, isFetching: true, isPending: true });
  hooks.tos.mockReturnValue({ data: undefined, isPending: true, isError: false });
  render();
  const statuses = host.querySelectorAll('[role=status]');
  expect(statuses).toHaveLength(1);
  expect(statuses[0]?.textContent).toBe('Loading profile');
  for (const label of ['Profile', 'Your details', 'View account details', 'Paying at the till', 'My settings', 'Email receipts', 'Data use', 'Colour theme']) {
    expect(text()).toContain(label);
  }
  expect(rowButton('Data use')?.disabled).toBe(true);
  expect(buttonIn(host, 'View account details')?.disabled).toBe(true);
  expect(rowValue('Security')).toBe('PIN and NFC card');
  expect(rowButton('Password')).toBeUndefined();
  expect(text()).not.toContain('7001');
  expect(host.innerHTML).not.toContain(String(MEMBER_ID));
});

it('never shows a local account’s number while it loads, and keeps the Security row', () => {
  signIn(local, [...localGrants, consentGrant]);
  hooks.profile.mockReturnValue({ data: undefined, isError: false, isFetching: true, isPending: true });
  hooks.tos.mockReturnValue({ data: undefined, isPending: true, isError: false });
  render();
  expect(text()).not.toContain('E42');
  expect(tillNumber().label).toBe('Number');
  expect(rowValue('Security')).toBe('PIN, password, email and NFC card');
  expect(rowButton('Password')).toBeUndefined();
  expect(rowButton('Data use')?.disabled).toBe(true);
  expect(host.querySelectorAll('[role=status]')).toHaveLength(1);
});

it('shows the Dutch profile in natural Dutch', async () => {
  loaded(local);
  await i18n.changeLanguage('nl');
  render();
  expect(text()).toContain('Je gegevens');
  expect(text()).toContain('Geldig tot 3 maart 2027');
  expect(buttonIn(host, 'Accountgegevens bekijken')).toBeDefined();
  expect(tillNumber()).toEqual({ label: 'Nummer', value: 'E42' });
  expect(rowValue('Beveiliging')).toBe('Pincode en NFC-pas');
  openRow('Beveiliging');
  expect(actionButton('Pincode wijzigen')).toBeDefined();
  expect(actionButton('Wachtwoord wijzigen')).toBeUndefined();
  expect(text()).toContain('Mijn instellingen');
  expect(rowValue('Bonnen per e-mail')).toBe('Nooit');
  const panel = openRow('Privacy');
  expect(panel?.textContent).toContain('Algemene voorwaarden 1.0, geaccepteerd op 2 september 2026');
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
  const [request] = requests('PUT', `/users/${MEMBER_ID}/authenticators/pin`);
  expect(await request?.json()).toEqual({ pin: '1357' });
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(securityStatus()?.textContent).toBe('Your PIN has changed. Use it at the till from now on.');
  await vi.waitFor(() => expect(document.activeElement).toBe(actionButton('Change PIN')));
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
  expect(requests('PUT', `/users/${MEMBER_ID}/authenticators/pin`)).toHaveLength(0);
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
  expect(requests('PUT', `/users/${MEMBER_ID}/authenticators/pin`)).toHaveLength(2);
  expect(securityStatus()?.textContent).toContain('Your PIN has changed.');
});

it('S9: unlinks a card after confirming, then says no card is linked on a second try', async () => {
  loaded(member);
  api.mockImplementationOnce(async () => respond(204));
  api.mockImplementationOnce(async () =>
    respond(403, { code: 'NO_SAVED_NFC', message: 'No saved NFC.' }),
  );
  render();
  openSecurity();
  act(() => actionButton('Unlink card')?.click());
  expect(dialog()?.textContent).toContain(
    'Unlink your NFC card? You can no longer pay by tapping it until you link a card again at the till.',
  );
  expect(buttonIn(dialog()!, 'Cancel')).toBeDefined();
  await act(async () => buttonIn(dialog()!, 'Unlink')?.click());
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(securityStatus()?.textContent).toBe('Card unlinked.');
  act(() => actionButton('Unlink card')?.click());
  await act(async () => buttonIn(dialog()!, 'Unlink')?.click());
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(securityStatus()?.textContent).toBe('No card is linked to your account.');
  expect(requests('DELETE', `/users/${MEMBER_ID}/authenticators/nfc`)).toHaveLength(2);
});

it('keeps the unlink dialog open with the save-failure copy when unlinking fails otherwise', async () => {
  loaded(member);
  api.mockImplementationOnce(async () => respond(403, 'Forbidden'));
  render();
  openSecurity();
  act(() => actionButton('Unlink card')?.click());
  await act(async () => buttonIn(dialog()!, 'Unlink')?.click());
  await vi.waitFor(() =>
    expect(dialog()?.querySelector('[role=alert]')?.textContent).toBe('That did not save. Check your connection and try again.'),
  );
  expect(securityStatus()?.textContent).toBe('');
});

it('offers no unlink without the grant to delete the card', () => {
  loaded(member, buyer.filter((entry) => entry.action !== 'delete'));
  render();
  openSecurity();
  expect(rowValue('Security')).toBe('PIN');
  expect(actionButton('Change PIN')).toBeDefined();
  expect(actionButton('Unlink card')).toBeUndefined();
  expect(tillButton('Change PIN')).toBeDefined();
  expect(tillButton('Unlink card')).toBeUndefined();
});

it('changes the PIN from Paying at the till, shows the status in the card, and returns focus', async () => {
  loaded(member);
  render();
  const trigger = tillButton('Change PIN');
  expect(trigger).toBeDefined();
  act(() => trigger?.click());
  expect(document.querySelectorAll('[role=dialog]')).toHaveLength(1);
  expect(dialog()?.querySelector('h2')?.textContent).toBe('Change PIN');
  await submitPin('1357');
  const [request] = requests('PUT', `/users/${MEMBER_ID}/authenticators/pin`);
  expect(await request?.json()).toEqual({ pin: '1357' });
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(tillStatus()?.textContent).toBe('Your PIN has changed. Use it at the till from now on.');
  await vi.waitFor(() => expect(document.activeElement).toBe(tillButton('Change PIN')));
});

it('unlinks a card from Paying at the till, shows the status in the card, and returns focus', async () => {
  loaded(member);
  api.mockImplementationOnce(async () => respond(204));
  render();
  const trigger = tillButton('Unlink card');
  expect(trigger).toBeDefined();
  act(() => trigger?.click());
  expect(document.querySelectorAll('[role=dialog]')).toHaveLength(1);
  expect(dialog()?.querySelector('h2')?.textContent).toBe('Unlink card');
  await act(async () => buttonIn(dialog()!, 'Unlink')?.click());
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(tillStatus()?.textContent).toBe('Card unlinked.');
  await vi.waitFor(() => expect(document.activeElement).toBe(tillButton('Unlink card')));
});

const radios = () => [...host.querySelectorAll<HTMLButtonElement>('[role=radio]')];
const radioLabel = (item: HTMLButtonElement) => item.closest('label')?.textContent;
const chosen = () => radios().filter((item) => item.getAttribute('aria-checked') === 'true').map(radioLabel);
const choose = (label: string) => act(async () => radios().find((item) => radioLabel(item) === label)?.click());

it('S7: offers only the receipts answers whose rows exist, and says what is always sent', () => {
  loaded(member);
  hooks.emails.mockReturnValue({ data: { own: bothEmails.own }, dataUpdatedAt: 1, isError: false, isFetching: false, refetch: vi.fn() });
  render();
  const panel = openRow('Email receipts');
  expect(radios().map(radioLabel)).toEqual(['Never', 'Only for my own purchases']);
  expect(panel?.textContent).toContain(
    'We always email you about debt, fines, inactivity costs, account expiry and sign-in changes.',
  );
});

it('S16: reads the receipts answer from both preference rows before the row is opened', () => {
  loaded(member);
  hooks.emails.mockReturnValue({
    data: { own: preference(11, 'TransactionNotificationSelf', true), chargedByOther: bothEmails.chargedByOther },
    dataUpdatedAt: 1,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  render();
  expect(rowButton('Email receipts')?.getAttribute('aria-expanded')).toBe('false');
  expect(rowValue('Email receipts')).toBe('Only for my own purchases');
});

it('S7: saves a receipts answer at once, patching only the row that changes', async () => {
  loaded(member);
  api.mockImplementation(async () => respond(200, { ...bothEmails.own, enabled: true }));
  render();
  openRow('Email receipts');
  expect(radios().map(radioLabel)).toEqual(['Never', 'Only when someone else charges me', 'Only for my own purchases', 'Always']);
  expect(chosen()).toEqual(['Never']);
  await choose('Only for my own purchases');
  await vi.waitFor(() => expect(host.querySelector('[role=radiogroup]')?.getAttribute('aria-busy')).toBeNull());
  const [request] = requests('PATCH', '/user-notification-preferences/11');
  expect(await request?.json()).toEqual({ enabled: true });
  expect(requests('PATCH', '/user-notification-preferences/12')).toHaveLength(0);
  expect(chosen()).toEqual(['Only for my own purchases']);
  expect(rowValue('Email receipts')).toBe('Only for my own purchases');
  expect(host.querySelector('[role=alert]')).toBeNull();
});

it('S17: shows the in-between answer the server holds when one of two saves fails', async () => {
  loaded(member);
  let failOther!: () => void;
  api.mockImplementation((request) =>
    new URL(request.url).pathname.endsWith('/12')
      ? new Promise((resolve) => { failOther = () => resolve(respond(500, { message: 'Internal server error' })); })
      : Promise.resolve(respond(200, { ...bothEmails.own, enabled: true })),
  );
  render();
  openRow('Email receipts');
  await choose('Always');
  expect(host.querySelector('[role=radiogroup]')?.getAttribute('aria-busy')).toBe('true');
  expect(chosen()).toEqual(['Always']);
  await act(async () => failOther());
  await vi.waitFor(() => expect(host.querySelector('[role=radiogroup]')?.getAttribute('aria-busy')).toBeNull());
  expect(chosen()).toEqual(['Only for my own purchases']);
  expect(rowValue('Email receipts')).toBe('Only for my own purchases');
  const alert = host.querySelector('[role=alert]');
  expect(alert?.textContent).toBe('That did not save. Check your connection and try again.');
  expect(host.querySelector('[role=radiogroup]')?.getAttribute('aria-describedby')).toBe(alert?.id);
  expect(requests('PATCH', '/user-notification-preferences/11')).toHaveLength(1);
  expect(requests('PATCH', '/user-notification-preferences/12')).toHaveLength(1);
});

it('ignores another answer while a choice saves', async () => {
  loaded(member);
  api.mockImplementation(() => new Promise(() => {}));
  render();
  openRow('Email receipts');
  await choose('Always');
  await choose('Never');
  expect(chosen()).toEqual(['Always']);
  expect(api).toHaveBeenCalledTimes(2);
});

it('goes back to what the first choice saved when a second choice fails, and clears the error on the next choice', async () => {
  loaded(member);
  api.mockImplementationOnce(async () => respond(200, { ...bothEmails.own, enabled: true }));
  api.mockImplementationOnce(async () => respond(500, { message: 'Internal server error' }));
  api.mockImplementationOnce(async () => respond(200, { ...bothEmails.chargedByOther, enabled: true }));
  render();
  openRow('Email receipts');
  await choose('Only for my own purchases');
  await vi.waitFor(() => expect(chosen()).toEqual(['Only for my own purchases']));
  await choose('Never');
  await vi.waitFor(() => expect(host.querySelector('[role=alert]')).not.toBeNull());
  expect(chosen()).toEqual(['Only for my own purchases']);
  await choose('Always');
  await vi.waitFor(() => expect(host.querySelector('[role=radiogroup]')?.getAttribute('aria-busy')).toBeNull());
  expect(chosen()).toEqual(['Always']);
  expect(host.querySelector('[role=alert]')).toBeNull();
});

it('does not ask for the email choices of an account that may not read them', () => {
  loaded(member, buyer.filter((entry) => entry.resource !== 'UserNotificationPreference'));
  render();
  expect(rowButton('Email receipts')).toBeUndefined();
  expect(hooks.emails).toHaveBeenCalledWith(MEMBER_ID, { enabled: false });
});

it('asks for the email choices when the row shows', () => {
  loaded(member);
  render();
  expect(hooks.emails).toHaveBeenCalledWith(MEMBER_ID, { enabled: true });
});

it('shows the receipts answers read-only without the grant to change them', () => {
  loaded(member, buyer.filter((entry) => !(entry.resource === 'UserNotificationPreference' && entry.action === 'update')));
  render();
  openRow('Email receipts');
  expect(radios()).toHaveLength(4);
  expect(radios().every((item) => item.disabled)).toBe(true);
});

it('puts a failed email read in the row value, with another try', () => {
  loaded(member);
  const refetch = vi.fn();
  hooks.emails.mockReturnValue({ data: undefined, dataUpdatedAt: 0, isError: true, isFetching: false, refetch });
  render();
  expect(rowButton('Email receipts')).toBeUndefined();
  expect(text()).toContain('Email receiptsCould not loadTry again');
  act(() => buttonIn(host, 'Try again')?.click());
  expect(refetch).toHaveBeenCalledOnce();
});

it('opens a setting in a sheet titled with its name on a phone, and returns focus to the row', async () => {
  wide = false;
  loaded(member);
  render();
  const button = rowButton('Email receipts');
  act(() => button?.click());
  expect(button?.getAttribute('aria-expanded')).toBe('true');
  expect(dialog()?.querySelector('h2')?.textContent).toBe('Email receipts');
  expect(dialog()?.querySelectorAll('[role=radio]')).toHaveLength(4);
  act(() => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await vi.waitFor(() => expect(dialog()).toBeNull());
  await vi.waitFor(() => expect(document.activeElement).toBe(rowButton('Email receipts')));
});

it('moves focus to the open row when a phone sheet becomes an inline panel', async () => {
  wide = false;
  loaded(member);
  render();
  act(() => rowButton('Email receipts')?.click());
  await vi.waitFor(() => expect(dialog()?.contains(document.activeElement)).toBe(true));
  wide = true;
  act(() => widthListeners.forEach((listener) => listener()));
  expect(dialog()).toBeNull();
  expect(rowButton('Email receipts')?.getAttribute('aria-expanded')).toBe('true');
  expect(host.querySelectorAll('[role=radiogroup]')).toHaveLength(1);
  expect(document.activeElement).toBe(rowButton('Email receipts'));
});

it('opens View account details in a sheet on a phone and returns focus', async () => {
  wide = false;
  loaded({ ...member, nickname: 'Annie' });
  render();
  const more = buttonIn(host, 'View account details');
  expect(more?.getAttribute('aria-haspopup')).toBe('dialog');
  act(() => more?.click());
  expect(more?.getAttribute('aria-expanded')).toBe('true');
  expect(dialog()?.querySelector('h2')?.textContent).toBe('Account details');
  expect(dialog()?.textContent).toContain('Emailanna@example.test');
  expect(dialog()?.textContent).toContain('NicknameAnnie');
  expect(dialog()?.textContent).toContain('Balance below €0.00Allowed');
  expect(dialog()?.textContent).toContain('18 or older');
  expect(dialog()?.querySelector('a[href="mailto:secretary@gewis.nl"]')?.textContent).toBe('Wrong name, email or age?');

  act(() => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await vi.waitFor(() => expect(dialog()).toBeNull());
  await vi.waitFor(() => expect(document.activeElement).toBe(buttonIn(host, 'View account details')));
});

it('moves focus to View account details when a phone sheet becomes an inline panel', async () => {
  wide = false;
  loaded(member);
  render();
  act(() => buttonIn(host, 'View account details')?.click());
  await vi.waitFor(() => expect(dialog()?.contains(document.activeElement)).toBe(true));
  wide = true;
  act(() => widthListeners.forEach((listener) => listener()));
  expect(dialog()).toBeNull();
  const more = buttonIn(host, 'View account details');
  expect(more?.getAttribute('aria-expanded')).toBe('true');
  expect(host.textContent).toContain('Balance below €0.00Allowed');
  expect(document.activeElement).toBe(more);
});

it('keeps one setting open at a time on a laptop', async () => {
  loaded(member, buyer, twoOrgansBranding);
  render();
  await vi.waitFor(() => expect(rowValue('Colour theme')).toBe('GEPWNAGE yellow'));
  openRow('Email receipts');
  openRow('Colour theme');
  expect(rowButton('Email receipts')?.getAttribute('aria-expanded')).toBe('false');
  const closing = host.querySelector('[data-collapse=closed]');
  expect(closing?.hasAttribute('inert')).toBe(true);
  act(() => closing?.dispatchEvent(new Event('transitionend', { bubbles: true })));
  expect(host.querySelectorAll('[role=radiogroup]')).toHaveLength(1);
});

it('hides the Colour theme row when the member has no unlocked organ themes', () => {
  loaded(member);
  render();
  expect(rowButton('Colour theme')).toBeUndefined();
  expect(requests('GET', `/users/${MEMBER_ID}/settings`)).toHaveLength(0);
});

it('S15: lists only unlocked organ themes, persists picks via PATCH /users/:id/settings, and resets to automatic', async () => {
  loaded(member, buyer, twoOrgansBranding);
  render();
  await vi.waitFor(() => expect(rowValue('Colour theme')).toBe('GEPWNAGE yellow'));
  openRow('Colour theme');
  expect(host.querySelectorAll('[role=radio]')).toHaveLength(3);
  expect(host.querySelector('[role=radio][aria-label="Beta blue"]')).toBeNull();
  expect(host.querySelector('[role=radio][aria-label="Boom mango"]')).toBeNull();

  const green = host.querySelector<HTMLButtonElement>('[role=radio][aria-label="Grolsch green"]');
  await act(async () => {
    green?.click();
  });
  await vi.waitFor(() => expect(rowValue('Colour theme')).toBe('Grolsch green'));
  const patchRequests = requests('PATCH', `/users/${MEMBER_ID}/settings`);
  expect(patchRequests).toHaveLength(1);
  expect(await patchRequests[0]!.clone().json()).toEqual({ themeChoice: { mode: 'organ', organId: 10 } });

  await act(async () => {
    buttonIn(host, 'Use automatic (GEPWNAGE yellow)')?.click();
  });
  await vi.waitFor(() => expect(rowValue('Colour theme')).toBe('GEPWNAGE yellow'));
  const afterReset = requests('PATCH', `/users/${MEMBER_ID}/settings`);
  expect(afterReset).toHaveLength(2);
  expect(await afterReset[1]!.clone().json()).toEqual({ themeChoice: { mode: 'auto' } });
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

async function submitPassword(password: string, repeat = password, currentPassword = 'Old!Pass1') {
  const [current, first, second] = dialogInputs();
  typeInto(current, currentPassword);
  typeInto(first, password);
  typeInto(second, repeat);
  await act(async () => dialog()?.querySelector('form')?.requestSubmit());
}

function openPasswordDialog() {
  openSecurity();
  act(() => actionButton('Change password')?.click());
  expect(dialog()?.querySelector('h2')?.textContent).toBe('Change password');
}

it('S5: gives a local account with the grant a Security row with a password action that opens a form with three fields and the rule line', () => {
  loaded(local, localGrants);
  render();
  expect(rowValue('Security')).toBe('PIN, password, email and NFC card');
  openPasswordDialog();
  const [current, first, second] = dialogInputs();
  expect(dialogInputs()).toHaveLength(3);
  expect(current?.labels?.[0]?.textContent).toBe('Current password');
  expect(current?.type).toBe('password');
  expect(current?.getAttribute('autocomplete')).toBe('current-password');
  expect(first?.labels?.[0]?.textContent).toBe('New password');
  expect(second?.labels?.[0]?.textContent).toBe('Repeat new password');
  for (const input of [first, second]) {
    expect(input?.type).toBe('password');
    expect(input?.getAttribute('autocomplete')).toBe('new-password');
  }
  expect(describedBy(first!)).toEqual([RULE]);
});

it('S5: refuses a weak password and a repeat that differs without sending anything, keeping what was typed', async () => {
  loaded(local, localGrants);
  render();
  openPasswordDialog();
  await submitPassword('password');
  const [, first, second] = dialogInputs();
  expect(first?.getAttribute('aria-invalid')).toBe('true');
  expect(describedBy(first!)).toEqual([RULE]);
  expect(first?.value).toBe('password');
  await submitPassword('Str0ng!Pass', 'Str0ng!Pas');
  expect(describedBy(second!)).toEqual(['The passwords do not match.']);
  expect(first?.getAttribute('aria-invalid')).toBeNull();
  expect(requests('PUT', `/users/42/authenticators/local`)).toHaveLength(0);
});

it('S5: changes the password, closes the dialog, says so and returns focus to the password action', async () => {
  loaded(local, localGrants);
  render();
  openPasswordDialog();
  await submitPassword('Str0ng!Pass');
  const [request] = requests('PUT', '/users/42/authenticators/local');
  expect(await request?.json()).toEqual({ currentPassword: 'Old!Pass1', password: 'Str0ng!Pass' });
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(securityStatus()?.textContent).toBe('Your password has changed.');
  await vi.waitFor(() => expect(document.activeElement).toBe(actionButton('Change password')));
});

it('S5: shows an incorrect-password alert on 403 INVALID_CURRENT_PASSWORD', async () => {
  loaded(local, localGrants);
  api.mockImplementationOnce(async () =>
    respond(403, { code: 'INVALID_CURRENT_PASSWORD', message: 'The current password is incorrect.' }),
  );
  render();
  openPasswordDialog();
  await submitPassword('Str0ng!Pass', 'Str0ng!Pass', 'Wr0ng!Pass');
  await vi.waitFor(() =>
    expect(dialog()?.querySelector('[role=alert]')?.textContent).toBe('Your current password is incorrect.'),
  );
});

it('S5: keeps all passwords typed when the save fails, and a second try succeeds', async () => {
  loaded(local, localGrants);
  api.mockImplementationOnce(async () => respond(500, { message: 'Internal server error' }));
  render();
  openPasswordDialog();
  await submitPassword('Str0ng!Pass');
  await vi.waitFor(() =>
    expect(dialog()?.querySelector('[role=alert]')?.textContent).toBe('That did not save. Check your connection and try again.'),
  );
  expect(dialogInputs().map((input) => input.value)).toEqual(['Old!Pass1', 'Str0ng!Pass', 'Str0ng!Pass']);
  await act(async () => dialog()?.querySelector('form')?.requestSubmit());
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(requests('PUT', '/users/42/authenticators/local')).toHaveLength(2);
});

async function submitEmail(email: string, currentPassword = 'Old!Pass1') {
  const [current, address] = dialogInputs();
  typeInto(current, currentPassword);
  typeInto(address, email);
  await act(async () => dialog()?.querySelector('form')?.requestSubmit());
}

function openEmailDialog() {
  openSecurity();
  act(() => actionButton('Change email')?.click());
  expect(dialog()?.querySelector('h2')?.textContent).toBe('Change email');
}

it('S12: offers the email change in Security only to a local account that may change its email', () => {
  loaded(local, localGrants);
  render();
  expect(rowValue('Security')).toBe('PIN, password, email and NFC card');
  openSecurity();
  expect(actionButton('Change email')?.disabled).toBe(false);
  for (const [user, permissions] of [
    [member, localGrants],
    [{ ...local, type: 'LOCAL_ADMIN' }, localGrants],
    [local, buyer],
  ] as const) {
    loaded(user, permissions);
    render();
    expect(actionButton('Change email')).toBeUndefined();
    openSecurity();
    expect(actionButton('Change email')).toBeUndefined();
  }
});

it('S12: keeps only one loading status in Security while the profile loads', () => {
  signIn(local, localGrants);
  hooks.profile.mockReturnValue({ data: undefined, isError: false, isFetching: true, isPending: true });
  hooks.tos.mockReturnValue({ data: undefined, isPending: true, isError: false });
  render();
  openEmailDialog();
  expect(host.querySelectorAll('[role=status]')).toHaveLength(1);
});

it('S12: refuses a malformed address without sending anything, keeping what was typed', async () => {
  loaded(local, localGrants);
  render();
  openEmailDialog();
  await submitEmail('lars@example');
  const [current, address] = dialogInputs();
  expect(current?.value).toBe('Old!Pass1');
  expect(describedBy(address!)).toEqual(['Enter a valid email address.']);
  expect(address?.value).toBe('lars@example');
  expect(requests('PATCH', '/users/42')).toHaveLength(0);
});

it('S12: changes the email, closes the dialog, names the new address and returns focus to Change email', async () => {
  loaded(local, localGrants);
  render();
  openEmailDialog();
  await submitEmail('new@example.test');
  const [request] = requests('PATCH', '/users/42');
  expect(await request?.json()).toEqual({ currentPassword: 'Old!Pass1', email: 'new@example.test' });
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(securityStatus()?.textContent).toBe('Your email has changed. Sign in with new@example.test from now on.');
  await vi.waitFor(() => expect(document.activeElement).toBe(actionButton('Change email')));
});

it.each([
  [403, { code: 'INVALID_CURRENT_PASSWORD', message: 'x' }, 'Your current password is incorrect.'],
  [409, { code: 'EMAIL_ALREADY_IN_USE', message: 'x' }, 'This email address is already in use by another account.'],
  [400, { code: 'INVALID_FIELD', message: 'x' }, 'Enter a valid email address.'],
  [500, { message: 'Internal server error' }, 'That did not save. Check your connection and try again.'],
])('S12: explains a %i, keeps the fields typed, and a second try succeeds', async (status, body, message) => {
  loaded(local, localGrants);
  api.mockImplementationOnce(async () => respond(status, body));
  render();
  openEmailDialog();
  await submitEmail('new@example.test');
  await vi.waitFor(() => expect(dialog()?.querySelector('[role=alert]')?.textContent).toBe(message));
  expect(dialogInputs().map((input) => input.value)).toEqual(['Old!Pass1', 'new@example.test']);
  await act(async () => dialog()?.querySelector('form')?.requestSubmit());
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(requests('PATCH', '/users/42')).toHaveLength(2);
});

it('S6: A GEWIS member sees no sign-in section', () => {
  loaded(member, localGrants);
  render();
  expect(rowButton('Password')).toBeUndefined();
  openSecurity();
  expect(actionButton('Change PIN')).toBeDefined();
  expect(actionButton('Change password')).toBeUndefined();
  expect(host.querySelectorAll('input[type=password]')).toHaveLength(0);
});

const switches = () => [...host.querySelectorAll<HTMLButtonElement>('[role=switch]')];
const switchLabel = (item: HTMLButtonElement) => host.querySelector(`label[for="${item.id}"]`)?.textContent;
const consentSwitch = () =>
  switches().find((item) => switchLabel(item)?.startsWith('Allow SudoSOS to use my purchase history'));

it('S8: gives a member with the grant the consent switch with the terms wording', () => {
  loaded({ ...member, extensiveDataProcessing: true }, [...buyer, consentGrant]);
  render();
  openRow('Data use');
  expect(switchLabel(consentSwitch()!)).toBe(
    'Allow SudoSOS to use my purchase history for statistics and suggestions at the till, such as SudoSOS Wrapped, organ rankings and my usual products.',
  );
  expect(consentSwitch()?.getAttribute('aria-checked')).toBe('true');
});

it.each(['INVOICE', 'ORGAN'])('S11: gives a %s account no consent switch or data export, even with the grant', (type) => {
  loaded({ ...local, type, tosRequired: false, acceptedToS: 'NOT_REQUIRED', expiryDate: null }, [...buyer, consentGrant]);
  render();
  const panel = openRow('Privacy');
  expect(consentSwitch()).toBeUndefined();
  expect(buttonIn(panel!, 'Download my data')).toBeUndefined();
  expect(panel?.textContent).toContain('Want a copy of your data, or close your account?');
});

it("S18: downloads the member's personal data as a JSON file, ignores repeat clicks while pending, and revokes the previous URL", async () => {
  loaded({ ...member, extensiveDataProcessing: true }, [...buyer, consentGrant]);
  const payload = { exportedAt: '2026-12-20T09:00:00.000Z', user: { id: MEMBER_ID, email: member.email } };
  let finishFirst!: () => void;
  api.mockImplementationOnce(
    () => new Promise((resolve) => { finishFirst = () => resolve(respond(200, payload)); }),
  );
  api.mockImplementationOnce(async () => respond(200, { ...payload, exportedAt: '2026-12-21T09:00:00.000Z' }));
  let blobIndex = 0;
  const blobs: Blob[] = [];
  const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    blobs.push(blob as Blob);
    return `blob:test-${++blobIndex}`;
  });
  const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const downloads: { href: string; download: string }[] = [];
  const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ href: this.href, download: this.download });
  });

  try {
    render();
    const panel = openRow('Data use')!;
    const downloadButton = () => buttonIn(panel, 'Download my data')!;
    act(() => downloadButton().click());
    expect(downloadButton().getAttribute('aria-busy')).toBe('true');
    expect(downloadButton().getAttribute('aria-disabled')).toBe('true');
    await vi.waitFor(() => expect(requests('GET', `/users/${MEMBER_ID}/export`)).toHaveLength(1));
    await act(async () => downloadButton().click());
    expect(requests('GET', `/users/${MEMBER_ID}/export`)).toHaveLength(1);

    await act(async () => finishFirst());
    await vi.waitFor(() => expect(panel.querySelector('[role=status]')?.textContent).toBe('Your data has been downloaded.'));
    expect(downloadButton().getAttribute('aria-busy')).toBeNull();
    expect(downloads).toEqual([{ href: 'blob:test-1', download: 'sudosos-personal-data-2026-12-20.json' }]);
    expect(JSON.parse(await blobs[0]!.text())).toEqual(payload);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    await act(async () => downloadButton().click());
    await vi.waitFor(() => expect(downloads).toHaveLength(2));
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test-1');
    expect(downloads[1]).toEqual({ href: 'blob:test-2', download: 'sudosos-personal-data-2026-12-21.json' });
  } finally {
    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
    anchorClick.mockRestore();
  }
});

it('S18: shows an error when downloading personal data fails, and clears it on a retry that succeeds', async () => {
  loaded({ ...member, extensiveDataProcessing: true }, [...buyer, consentGrant]);
  api.mockImplementationOnce(async () => respond(500, { message: 'Internal server error' }));
  api.mockImplementationOnce(async () => respond(200, { exportedAt: '2026-12-20T09:00:00.000Z', user: member }));
  const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:retry');
  const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

  try {
    render();
    const panel = openRow('Data use')!;
    await act(async () => buttonIn(panel, 'Download my data')?.click());
    await vi.waitFor(() =>
      expect(panel.querySelector('[role=alert]')?.textContent).toBe(
        'Your data could not be downloaded. Check your connection and try again.',
      ),
    );
    expect(panel.querySelector('[role=status]')?.textContent).toBe('');

    await act(async () => buttonIn(panel, 'Download my data')?.click());
    await vi.waitFor(() => expect(panel.querySelector('[role=status]')?.textContent).toBe('Your data has been downloaded.'));
    expect(panel.querySelector('[role=alert]')).toBeNull();
  } finally {
    createObjectURL.mockRestore();
    anchorClick.mockRestore();
  }
});

it('hides the personal data export button without the UserDataExport grant', () => {
  loaded(
    { ...member, extensiveDataProcessing: true },
    [...buyer.filter((entry) => entry.resource !== 'UserDataExport'), consentGrant],
  );
  render();
  const panel = openRow('Data use')!;
  expect(buttonIn(panel, 'Download my data')).toBeUndefined();
  expect(panel.textContent).toContain('Want a copy of your data, or close your account?');
});

it('shows the Privacy row with data export copy when consent is not granted but data export is', () => {
  loaded({ ...member, extensiveDataProcessing: true }, buyer);
  render();
  expect(rowValue('Privacy')).toBe('Download your data or close your account');
  const panel = openRow('Privacy')!;
  expect(consentSwitch()).toBeUndefined();
  expect(buttonIn(panel, 'Download my data')).toBeDefined();
});

it('offers no consent switch without the grant', () => {
  loaded({ ...member, extensiveDataProcessing: true });
  render();
  openRow('Privacy');
  expect(consentSwitch()).toBeUndefined();
});

it('S8: asks before withdrawing consent; Keep leaves it on and sends nothing', async () => {
  loaded({ ...member, extensiveDataProcessing: true }, [...buyer, consentGrant]);
  render();
  openRow('Data use');
  await act(async () => consentSwitch()?.click());
  expect(dialog()?.querySelector('h2')?.textContent).toBe('Stop using your purchase history?');
  expect(dialog()?.textContent).toContain('Your SudoSOS Wrapped and your usual products at the till will be deleted. You can turn this on again later.');
  await act(async () => buttonIn(dialog()!, 'Keep')?.click());
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(consentSwitch()?.getAttribute('aria-checked')).toBe('true');
  expect(requests('PATCH', `/users/${MEMBER_ID}`)).toHaveLength(0);
  await vi.waitFor(() => expect(document.activeElement).toBe(consentSwitch()));
});

it('S8: withdraws consent after Stop, says so in the row, and gives it again without asking', async () => {
  loaded({ ...member, extensiveDataProcessing: true }, [...buyer, consentGrant]);
  api.mockImplementation(async () => respond(200, member));
  render();
  openRow('Data use');
  await act(async () => consentSwitch()?.click());
  await act(async () => buttonIn(dialog()!, 'Stop')?.click());
  await vi.waitFor(() => expect(dialog()).toBeNull());
  await vi.waitFor(() => expect(consentSwitch()?.getAttribute('aria-busy')).toBeNull());
  expect(consentSwitch()?.getAttribute('aria-checked')).toBe('false');
  expect(rowValue('Data use')).toBe('Wrapped, statistics and suggestions off');
  await vi.waitFor(() => expect(document.activeElement).toBe(consentSwitch()));

  await act(async () => consentSwitch()?.click());
  expect(dialog()).toBeNull();
  await vi.waitFor(() => expect(consentSwitch()?.getAttribute('aria-busy')).toBeNull());
  expect(consentSwitch()?.getAttribute('aria-checked')).toBe('true');
  expect(rowValue('Data use')).toBe('Wrapped, statistics and suggestions on');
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
  openRow('Data use');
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

it('shows the security row and the consent switch in Dutch', async () => {
  loaded({ ...local, extensiveDataProcessing: true }, [...localGrants, consentGrant]);
  await i18n.changeLanguage('nl');
  render();
  expect(rowValue('Beveiliging')).toBe('Pincode, wachtwoord, e-mailadres en NFC-pas');
  expect(rowValue('Gegevensgebruik')).toBe('Wrapped, statistieken en suggesties aan');
  openRow('Gegevensgebruik');
  expect(text()).toContain('SudoSOS mag mijn aankoopgeschiedenis gebruiken voor statistieken');
  openRow('Beveiliging');
  act(() => actionButton('Wachtwoord wijzigen')?.click());
  expect(dialog()?.textContent).toContain('Herhaal nieuw wachtwoord');
});

it.each([
  ['true', 'true', 'Beta enabled'],
  ['true', '', 'Beta disabled'],
  ['false', 'true', undefined],
] as const)('reads the App version row for build %s and beta cookie %s', (build, cookie, value) => {
  vi.stubEnv('VITE_WALLET_TRIAL', build);
  document.cookie = `X-Beta-Enabled=${cookie}; Path=/`;
  try {
    loaded(member);
    render();
    expect(rowValue('App version')).toBe(value);
  } finally {
    document.cookie = 'X-Beta-Enabled=; Max-Age=0; Path=/';
    vi.unstubAllEnvs();
  }
});
