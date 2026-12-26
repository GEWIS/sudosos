import { expect, type Page, type Response } from '@playwright/test';
import { saveProof, settlePage } from '../fixtures/proof';
import { getVerifyEnv, runScenario, scenario, type ArrangedUserResult } from '../fixtures/scenario';
import { WalletSessionDriver } from './session-drivers';

export type ProfileUserType = 'MEMBER' | 'LOCAL_USER' | 'INVOICE';

export interface ProfileUser {
  id: number;
  email: string;
  password: string;
  type: ProfileUserType;
}

export interface CredentialCheck {
  ok: true;
  pinMatches?: boolean;
  passwordMatches?: boolean;
  hasNfc: boolean;
  nfcCode: string | null;
}

export interface PreferenceRow {
  type: string;
  channel: string;
  enabled: boolean;
}

export const SECRETARY = 'secretary+wallet@example.test';
export const FINANCIAL = 'treasurer+wallet@example.test';
export const NEVER = 'Never';
export const CHARGED_BY_OTHER_ONLY = 'Only when someone else charges me';
export const OWN_ONLY = 'Only for my own purchases';
export const ALWAYS = 'Always';
export const ALWAYS_SENT =
  'We always email you about debt, fines, inactivity costs, account expiry and sign-in changes.';
export const PIN_FORMAT = 'Use exactly 4 digits.';
export const PIN_MISMATCH = 'The PINs do not match.';
export const PIN_CHANGED = 'Your PIN has changed. Use it at the till from now on.';
export const SAVE_FAILED = 'That did not save. Check your connection and try again.';
export const PASSWORD_RULE =
  'At least 8 characters, with a lowercase letter, an uppercase letter, a number and a symbol.';
export const PASSWORD_MISMATCH = 'The passwords do not match.';
export const PASSWORD_CHANGED = 'Your password has changed.';
export const EMAIL_HELP = 'You sign in with this address and we send your receipts and reminders to it.';
export const EMAIL_INVALID = 'Enter a valid email address.';
export const EMAIL_TAKEN = 'This email address is already in use by another account.';
export const CONSENT =
  'Allow SudoSOS to use my purchase history for statistics, such as SudoSOS Wrapped and organ rankings.';
export const STOP_CONSENT = 'Stop using your purchase history?';
export const DOWNLOAD_DATA = 'Download my data';
export const EXPORT_DOWNLOADED = 'Your data has been downloaded.';
export const EXPORT_FAILED = 'Your data could not be downloaded. Check your connection and try again.';

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function longDate(iso: string, locale = 'en') {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'Europe/Amsterdam' }).format(new Date(iso));
}

export class ProfileDriver extends WalletSessionDriver {
  constructor(readonly tab: Page) {
    super(tab);
  }

  async arrange(
    email: string,
    { type = 'MEMBER', firstName = 'Anna', lastName = 'Jansen', inactive = false }: {
      type?: ProfileUserType;
      firstName?: string;
      lastName?: string;
      inactive?: boolean;
    } = {},
  ): Promise<ProfileUser> {
    const args = ['arrange-user', '--email', email, '--type', type, '--first-name', firstName, '--last-name', lastName];
    if (inactive) args.push('--inactive');
    const result = await runScenario<ArrangedUserResult>(args);
    return { id: result.user.id, email, password: result.credentials.password, type };
  }

  memberNumber(email: string, memberId: number) {
    return runScenario<{ ok: true; memberId: number }>(['profile-member', '--email', email, '--member-id', String(memberId)]);
  }

  expiresIn(email: string, days: number, now?: string) {
    const args = ['profile-local', '--email', email, '--expires-in-days', String(days)];
    if (now) args.push('--now', now);
    return runScenario<{ ok: true; expiryDate: string }>(args);
  }

  linkCard(email: string, code: string) {
    return scenario.profileNfc({ email, code });
  }

  createPreferences(email: string) {
    return runScenario<{ ok: true; preferences: PreferenceRow[] }>(['profile-preferences', '--email', email]);
  }

  arrangeOrganMember(email: string, organName: string) {
    return runScenario<{ ok: true; organ: { id: number; firstName: string } }>([
      'arrange-organ-member',
      '--email',
      email,
      '--organ-name',
      organName,
    ]);
  }

  setOrganTheme(organName: string, theme: string, tier: 'committee' | 'fraternity' = 'committee') {
    return runScenario<{ ok: true; organ: { id: number; firstName: string } }>([
      'profile-organ-theme',
      '--organ-name',
      organName,
      '--theme',
      theme,
      '--tier',
      tier,
    ]);
  }

  credentials(email: string, { pin, password }: { pin?: string; password?: string } = {}) {
    const args = ['inspect-credentials', '--email', email];
    if (pin !== undefined) args.push('--pin', pin);
    if (password !== undefined) args.push('--password', password);
    return runScenario<CredentialCheck>(args);
  }

  async preference(email: string, type: string) {
    const { preferences } = await runScenario<{ ok: true; preferences: PreferenceRow[] }>([
      'inspect-preferences',
      '--email',
      email,
    ]);
    return preferences.find((row) => row.type === type && row.channel === 'EMAIL');
  }

  async signIn(user: ProfileUser) {
    if (user.type === 'LOCAL_USER') {
      await this.open('/login');
      expect((await this.loginLocally(user.email, user.password)).ok()).toBeTruthy();
    } else {
      await this.signInMock(user.id);
    }
    await expect(this.tab.getByTestId('balance')).toBeVisible();
  }

  async openProfile() {
    await this.open('/profile');
    await expect(this.tab.getByRole('heading', { name: 'Profile', level: 1 })).toBeVisible();
  }

  async loaded() {
    await expect(this.tab.getByRole('status').filter({ hasText: 'Loading profile' })).toHaveCount(0);
    await expect(this.tab.locator('[aria-busy="true"]')).toHaveCount(0);
  }

  async preferenceIds(user: ProfileUser): Promise<Record<string, number>> {
    const headers = { Authorization: `Bearer ${await this.storedToken()}` };
    const res = await this.tab.request.get(`${getVerifyEnv().backendUrl}/user-notification-preferences?userId=${user.id}`, {
      headers,
    });
    expect(res.ok()).toBe(true);
    const { records } = (await res.json()) as { records: { id: number; type: string; channel: string }[] };
    return Object.fromEntries(records.filter((row) => row.channel === 'EMAIL').map((row) => [row.type, row.id]));
  }

  async enablePreference(id: number) {
    const headers = { Authorization: `Bearer ${await this.storedToken()}` };
    const res = await this.tab.request.patch(`${getVerifyEnv().backendUrl}/user-notification-preferences/${id}`, {
      headers,
      data: { enabled: true },
    });
    expect(res.ok()).toBe(true);
  }

  card(title: string) {
    return this.tab.getByRole('heading', { name: title, level: 2, exact: true }).locator('xpath=..');
  }

  cardTitles() {
    return this.tab.getByRole('heading', { level: 2 });
  }

  detail(term: string) {
    return this.card('Your details')
      .getByRole('term')
      .filter({ hasText: new RegExp(`^${escapeRegExp(term)}$`) })
      .locator('xpath=..');
  }

  async openAccountDetails() {
    const more = this.card('Your details').getByRole('button', { name: 'View account details', exact: true });
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
  }

  tillNumber() {
    return this.card('Paying at the till').getByRole('definition');
  }

  tillNumberLabel() {
    return this.card('Paying at the till').getByRole('term');
  }

  settingsRow(name: string) {
    return this.card('My settings').getByRole('button', { name: new RegExp(`^${escapeRegExp(name)}`) });
  }

  async expectSetting(name: string, value: string) {
    await expect(this.settingsRow(name)).toHaveText(new RegExp(`^${escapeRegExp(name)}\\s*${escapeRegExp(value)}$`));
  }

  async openSetting(name: string) {
    const row = this.settingsRow(name);
    await row.click();
    await expect(row).toHaveAttribute('aria-expanded', 'true');
  }

  dialog(name?: string) {
    return this.tab.getByRole('dialog', name === undefined ? undefined : { name, exact: true });
  }

  pinField(label: 'New PIN' | 'Repeat new PIN') {
    return this.dialog('Change PIN').getByLabel(label, { exact: true });
  }

  async openPinDialog() {
    await this.card('Paying at the till').getByRole('button', { name: 'Change PIN', exact: true }).click();
    await expect(this.dialog('Change PIN')).toBeVisible();
  }

  async enterPins(pin: string, repeat = pin) {
    await this.pinField('New PIN').fill(pin);
    await this.pinField('Repeat new PIN').fill(repeat);
  }

  submitPin() {
    return this.dialog('Change PIN').getByRole('button', { name: 'Change PIN', exact: true }).click();
  }

  async savePin(): Promise<Response> {
    const [response] = await Promise.all([
      this.tab.waitForResponse((res) => res.request().method() === 'PUT' && res.url().endsWith('/authenticators/pin')),
      this.submitPin(),
    ]);
    return response;
  }

  async unlink(): Promise<Response> {
    await this.card('Paying at the till').getByRole('button', { name: 'Unlink card', exact: true }).click();
    const dialog = this.dialog('Unlink card');
    await expect(dialog).toBeVisible();
    const [response] = await Promise.all([
      this.tab.waitForResponse((res) => res.request().method() === 'DELETE' && res.url().endsWith('/authenticators/nfc')),
      dialog.getByRole('button', { name: 'Unlink', exact: true }).click(),
    ]);
    return response;
  }

  passwordField(label: 'Current password' | 'New password' | 'Repeat new password') {
    return this.dialog('Change password').getByLabel(label, { exact: true });
  }

  changePasswordButton() {
    return this.settingsRow('Password');
  }

  async openPasswordDialog() {
    await this.changePasswordButton().click();
    await expect(this.dialog('Change password')).toBeVisible();
  }

  async enterPasswords(currentPassword: string, password: string, repeat = password) {
    await this.passwordField('Current password').fill(currentPassword);
    await this.passwordField('New password').fill(password);
    await this.passwordField('Repeat new password').fill(repeat);
  }

  submitPassword() {
    return this.dialog('Change password').getByRole('button', { name: 'Change password', exact: true }).click();
  }

  async savePassword(): Promise<Response> {
    const [response] = await Promise.all([
      this.tab.waitForResponse((res) => res.request().method() === 'PUT' && res.url().endsWith('/authenticators/local')),
      this.submitPassword(),
    ]);
    return response;
  }

  passwordStatus() {
    return this.card('My settings').getByRole('status');
  }

  changeEmailButton() {
    return this.card('Your details').getByRole('button', { name: 'Change email', exact: true });
  }

  emailField() {
    return this.dialog('Change email').getByLabel('New email', { exact: true });
  }

  submitEmail() {
    return this.dialog('Change email').getByRole('button', { name: 'Change email', exact: true }).click();
  }

  async saveEmail(email: string): Promise<Response> {
    await this.emailField().fill(email);
    const [response] = await Promise.all([
      this.tab.waitForResponse(
        (res) => res.request().method() === 'PATCH' && /\/api\/v1\/users\/\d+$/.test(new URL(res.url()).pathname),
      ),
      this.submitEmail(),
    ]);
    return response;
  }

  async patchEmail(user: ProfileUser, email: string) {
    return this.tab.request.patch(`${getVerifyEnv().backendUrl}/users/${user.id}`, {
      headers: { Authorization: `Bearer ${await this.storedToken()}` },
      data: { email },
    });
  }

  emailStatus() {
    return this.card('Your details').getByRole('status');
  }

  consentSwitch() {
    return this.tab.getByRole('switch', { name: CONSENT, exact: true });
  }

  consentDialog() {
    return this.dialog(STOP_CONSENT);
  }

  async saveConsent(action: () => Promise<void>): Promise<Response> {
    const [response] = await Promise.all([
      this.tab.waitForResponse(
        (res) => res.request().method() === 'PATCH' && /\/api\/v1\/users\/\d+$/.test(new URL(res.url()).pathname),
      ),
      action(),
    ]);
    await expect(this.consentSwitch()).not.toHaveAttribute('aria-busy');
    return response;
  }

  tillStatus() {
    return this.card('Paying at the till').getByRole('status');
  }

  receiptsAnswer(label: string) {
    return this.tab.getByRole('radiogroup', { name: 'Email receipts' }).getByRole('radio', { name: label, exact: true });
  }

  async chooseReceipts(label: string, patches: number): Promise<Response[]> {
    const responses: Response[] = [];
    const collect = (res: Response) => {
      if (res.request().method() === 'PATCH' && new URL(res.url()).pathname.includes('/user-notification-preferences/')) {
        responses.push(res);
      }
    };
    this.tab.on('response', collect);
    try {
      await this.receiptsAnswer(label).click();
      await expect.poll(() => responses.length).toBe(patches);
      await expect(this.tab.getByRole('radiogroup', { name: 'Email receipts' })).not.toHaveAttribute('aria-busy');
    } finally {
      this.tab.off('response', collect);
    }
    return responses;
  }

  swatch(name: string) {
    return this.tab.getByRole('radio', { name, exact: true });
  }

  async saveThemeAction(action: () => Promise<void>): Promise<Response> {
    const [response] = await Promise.all([
      this.tab.waitForResponse(
        (res) => res.request().method() === 'PATCH' && /\/api\/v1\/users\/\d+\/settings$/.test(new URL(res.url()).pathname),
      ),
      action(),
    ]);
    await expect(this.tab.getByRole('radiogroup', { name: 'Colour theme' })).not.toHaveAttribute('aria-busy');
    return response;
  }

  downloadDataButton() {
    return this.card('My settings').getByRole('button', { name: DOWNLOAD_DATA, exact: true });
  }

  async triggerDataExport(): Promise<Response> {
    const [response] = await Promise.all([
      this.tab.waitForResponse(
        (res) => res.request().method() === 'GET' && /\/api\/v1\/users\/\d+\/export$/.test(new URL(res.url()).pathname),
      ),
      this.downloadDataButton().click(),
    ]);
    await expect(this.downloadDataButton()).not.toHaveAttribute('aria-busy');
    return response;
  }

  async settle() {
    await settlePage(this.tab);
  }

  async proof(
    name: string,
    {
      currentWidthOnly = false,
      fullPage = true,
      maskTimestamps = false,
    }: { currentWidthOnly?: boolean; fullPage?: boolean; maskTimestamps?: boolean } = {},
  ) {
    await saveProof(this.tab, name, { fullPage, phone: !currentWidthOnly, maskTimestamps });
  }
}
