import path from 'node:path';
import { expect, type Page, type Response } from '@playwright/test';
import { getVerifyEnv, runScenario, type ArrangedUserResult } from '../fixtures/scenario';
import { WalletSessionDriver } from './session-drivers';

export type ProfileUserType = 'MEMBER' | 'LOCAL_USER' | 'INVOICE';

export interface ProfileUser {
  id: number;
  email: string;
  password: string;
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
export const OWN_RECEIPTS = 'Email me a receipt when I buy something';
export const CHARGED_BY_OTHER = 'Email me when someone else puts a purchase on my account';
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
export const CONSENT =
  'Allow SudoSOS to use my purchase history for statistics, such as SudoSOS Wrapped and organ rankings.';
export const STOP_CONSENT = 'Stop using your purchase history?';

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
    const args = ['arrange-user', '--email', email, '--type', type, '--first-name', firstName, '--last-name', lastName, '--test-login'];
    if (inactive) args.push('--inactive');
    const result = await runScenario<ArrangedUserResult>(args);
    return { id: result.user.id, email, password: result.credentials.password };
  }

  memberNumber(email: string, memberId: number) {
    return runScenario<{ ok: true; memberId: number }>(['profile-member', '--email', email, '--member-id', String(memberId)]);
  }

  expiresIn(email: string, days: number) {
    return runScenario<{ ok: true; expiryDate: string }>([
      'profile-local',
      '--email',
      email,
      '--expires-in-days',
      String(days),
    ]);
  }

  linkCard(email: string, code: string) {
    return runScenario<{ ok: true; nfcCode: string }>(['profile-nfc', '--email', email, '--code', code]);
  }

  createPreferences(email: string) {
    return runScenario<{ ok: true; preferences: PreferenceRow[] }>(['profile-preferences', '--email', email]);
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
    await this.open('/login');
    expect((await this.loginLocally(user.email, user.password)).ok()).toBeTruthy();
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

  card(title: string) {
    return this.tab.getByRole('heading', { name: title, level: 2, exact: true }).locator('xpath=..');
  }

  cardTitles() {
    return this.tab.getByRole('heading', { level: 2 });
  }

  detail(term: string) {
    const details = this.card('Your details');
    return details
      .getByRole('term')
      .filter({ hasText: new RegExp(`^${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) })
      .locator('xpath=following-sibling::dd[1]');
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
      this.tab.waitForResponse((res) => res.request().method() === 'PUT' && res.url().endsWith('/authenticator/pin')),
      this.submitPin(),
    ]);
    return response;
  }

  async unlink(): Promise<Response> {
    await this.card('Paying at the till').getByRole('button', { name: 'Unlink card', exact: true }).click();
    const dialog = this.dialog('Unlink card');
    await expect(dialog).toBeVisible();
    const [response] = await Promise.all([
      this.tab.waitForResponse((res) => res.request().method() === 'DELETE' && res.url().endsWith('/authenticator/nfc')),
      dialog.getByRole('button', { name: 'Unlink', exact: true }).click(),
    ]);
    return response;
  }

  passwordField(label: 'New password' | 'Repeat new password') {
    return this.dialog('Change password').getByLabel(label, { exact: true });
  }

  changePasswordButton() {
    return this.card('Sign-in').getByRole('button', { name: 'Change password', exact: true });
  }

  async openPasswordDialog() {
    await this.changePasswordButton().click();
    await expect(this.dialog('Change password')).toBeVisible();
  }

  async enterPasswords(password: string, repeat = password) {
    await this.passwordField('New password').fill(password);
    await this.passwordField('Repeat new password').fill(repeat);
  }

  submitPassword() {
    return this.dialog('Change password').getByRole('button', { name: 'Change password', exact: true }).click();
  }

  async savePassword(): Promise<Response> {
    const [response] = await Promise.all([
      this.tab.waitForResponse((res) => res.request().method() === 'PUT' && res.url().endsWith('/authenticator/local')),
      this.submitPassword(),
    ]);
    return response;
  }

  signInStatus() {
    return this.card('Sign-in').getByRole('status');
  }

  consentSwitch() {
    return this.card('Privacy').getByRole('switch', { name: CONSENT, exact: true });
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

  emailSwitch(label: string) {
    return this.card('Emails').getByRole('switch', { name: label, exact: true });
  }

  swatch(name: string) {
    return this.card('Appearance').getByRole('radio', { name, exact: true });
  }

  async settle() {
    await this.tab.waitForFunction(() =>
      document
        .getAnimations()
        .every((animation) => animation.playState !== 'running' || animation.effect?.getComputedTiming().iterations === Infinity),
    );
  }

  async proof(name: string, { currentWidthOnly = false, fullPage = true } = {}) {
    await this.settle();
    const screenshots = path.join(getVerifyEnv().proofDir, 'screenshots');
    await this.tab.screenshot({ path: path.join(screenshots, `${name}.png`), animations: 'disabled', fullPage });
    if (currentWidthOnly) return;
    const viewport = this.tab.viewportSize();
    await this.tab.setViewportSize({ width: 390, height: 844 });
    try {
      await this.tab.screenshot({ path: path.join(screenshots, `${name}-phone.png`), animations: 'disabled', fullPage });
    } finally {
      if (viewport) await this.tab.setViewportSize(viewport);
    }
  }
}
