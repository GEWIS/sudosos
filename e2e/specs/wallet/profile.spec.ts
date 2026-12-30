import fs from 'node:fs/promises';
import { test as base, expect } from '@playwright/test';
import {
  ALWAYS,
  ALWAYS_SENT,
  CONSENT,
  EMAIL_INVALID,
  EMAIL_TAKEN,
  EXPORT_DOWNLOADED,
  EXPORT_FAILED,
  FINANCIAL,
  longDate,
  NEVER,
  OWN_ONLY,
  PASSWORD_CHANGED,
  PASSWORD_MISMATCH,
  PASSWORD_RULE,
  PIN_CHANGED,
  PIN_FORMAT,
  PIN_MISMATCH,
  ProfileDriver,
  SAVE_FAILED,
  SECRETARY,
} from '../../drivers/profile-driver';
import { PROOF_TIME } from '../../fixtures/proof';
import { scenario } from '../../fixtures/scenario';

const test = base.extend<{ profile: ProfileDriver }>({
  profile: async ({ page }, run) => {
    await scenario.reset();
    await run(new ProfileDriver(page));
  },
});
test.use({ trace: 'off', video: 'off' });
test.setTimeout(90_000);

const anna = 'anna@example.test';
const MEMBER_NUMBER = 7001;

async function member(p: ProfileDriver, options: { inactive?: boolean } = {}) {
  const user = await p.arrange(anna, options);
  await p.memberNumber(anna, MEMBER_NUMBER);
  return user;
}

test('S1: A GEWIS member sees their details and learns where to change them', async ({ profile: p, page }) => {
  const user = await member(p);
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();
  await expect(page).toHaveTitle('Profile | SudoSOS');

  const details = p.card('Your details');
  await expect(details.getByText('Anna Jansen', { exact: true })).toBeVisible();
  await expect(details.getByText(anna, { exact: true })).toHaveCount(0);
  await expect(p.tillNumberLabel()).toHaveText('Member number');
  await expect(p.tillNumber()).toHaveText(String(MEMBER_NUMBER));
  await expect(p.card('Paying at the till').getByRole('button', { name: 'Change PIN', exact: true })).toBeVisible();
  await expect(p.card('Paying at the till').getByRole('button', { name: 'Unlink card', exact: true })).toBeVisible();
  await expect(page.getByText(String(MEMBER_NUMBER), { exact: true })).toHaveCount(1);
  await p.expectSetting('Security', 'PIN and NFC card');
  await expect(details.getByRole('term')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await p.proof('profile-s1-member');

  await p.openAccountDetails();
  await expect(p.detail('Email')).toContainText(anna);
  await expect(details.getByRole('link', { name: 'Wrong name, email or age?', exact: true })).toHaveAttribute(
    'href',
    `mailto:${SECRETARY}`,
  );

  await page.setViewportSize({ width: 390, height: 844 });
  const detailsSheet = p.dialog('Account details');
  await expect(detailsSheet).toBeVisible();
  await p.settle();
  const sheetBox = (await detailsSheet.boundingBox())!;
  expect(sheetBox.x).toBe(0);
  expect(sheetBox.width).toBe(390);
  expect(sheetBox.y + sheetBox.height).toBeCloseTo(844, 0);
  await expect(detailsSheet.getByText(anna, { exact: true })).toBeVisible();
  await expect(detailsSheet.getByRole('link', { name: 'Wrong name, email or age?', exact: true })).toHaveAttribute(
    'href',
    `mailto:${SECRETARY}`,
  );
  await detailsSheet.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(detailsSheet).toHaveCount(0);
  await expect(details.getByRole('button', { name: 'View account details', exact: true })).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 720 });

  const text = await page.locator('body').innerText();
  expect(text).not.toContain(`E${user.id}`);
  expect(text.match(/\d+/g) ?? []).not.toContain(String(user.id));

  const firstName = 'Maximiliaan-Alexander';
  const lastName = 'van Oranje-Nassau tot Studievereniging';
  await scenario.updateUser({ email: anna, firstName, lastName });
  await page.context().addCookies([{ name: 'sudosos_locale', value: 'nl', url: page.url() }]);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Profiel', level: 1 })).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await expect(page.getByRole('heading', { name: 'Je gegevens', level: 2 })).toBeVisible();
  const longName = page.getByText(`${firstName} ${lastName}`, { exact: true }).filter({ visible: true });
  await expect(longName).toHaveCount(1);
  await expect(page.getByRole('status').filter({ hasText: 'Profiel wordt geladen' })).toHaveCount(0);
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBe(320);
  await p.proof('profile-s1-member-nl-dark-320', { currentWidthOnly: true });
});

test('S2: A local account holder sees until when the account is valid and learns who to contact', async ({ profile: p, page }) => {
  await page.clock.setFixedTime(new Date(PROOF_TIME));
  const email = 'local@example.test';
  const user = await p.arrange(email, { type: 'LOCAL_USER', firstName: 'Lotte', lastName: 'Lokaal' });
  const { expiryDate } = await p.expiresIn(email, 40, PROOF_TIME);
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  await expect(p.card('Your details').getByText(`Valid until ${longDate(expiryDate)}`, { exact: true })).toBeVisible();
  await expect(p.tillNumberLabel()).toHaveText('Number');
  await expect(p.tillNumber()).toHaveText(`E${user.id}`);
  await p.expectSetting('Security', 'PIN, password, email and NFC card');
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await p.proof('profile-s2-local');

  await p.openAccountDetails();
  const details = p.card('Your details');
  await expect(p.detail('Balance below €0.00')).toContainText('Not allowed');
  await expect(details.getByRole('link', { name: 'Wrong details, or extend your account?', exact: true })).toHaveAttribute(
    'href',
    `mailto:${FINANCIAL}`,
  );
});

test('S3: A member changes their PIN and the new one works', async ({ profile: p, page }) => {
  const user = await member(p);
  await p.signIn(user);
  await page.setViewportSize({ width: 390, height: 844 });
  await p.openProfile();
  await p.loaded();

  await p.openPinDialog();
  const dialog = p.dialog('Change PIN');
  await expect(p.pinField('New PIN')).toHaveAttribute('inputmode', 'numeric');
  await expect(p.pinField('New PIN')).toHaveAttribute('autocomplete', 'new-password');
  await expect(p.pinField('Repeat new PIN')).toHaveAttribute('inputmode', 'numeric');
  await p.settle();
  const sheet = (await dialog.boundingBox())!;
  expect(sheet.x).toBe(0);
  expect(sheet.width).toBe(390);
  expect(sheet.y + sheet.height).toBeCloseTo(844, 0);
  await p.proof('profile-s3-pin-sheet-390', { currentWidthOnly: true, fullPage: false });

  await p.enterPins('1357');
  expect((await p.savePin()).status()).toBe(204);
  await expect(dialog).toHaveCount(0);
  await expect(await p.securityStatus()).toHaveText(PIN_CHANGED);
  await expect(p.securityAction('Change PIN')).toBeFocused();

  expect((await p.credentials(anna, { pin: '1357' })).pinMatches).toBe(true);
  expect((await p.credentials(anna, { pin: '2468' })).pinMatches).toBe(false);
});

test('S4: A PIN that is not four digits is refused before it is sent', async ({ profile: p, page }) => {
  const user = await member(p);
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();
  const recorded = p.recordApiRequests();

  await p.openPinDialog();
  const dialog = p.dialog('Change PIN');
  for (const bad of ['12a4', '123']) {
    await p.enterPins(bad);
    await p.submitPin();
    await expect(dialog.getByText(PIN_FORMAT, { exact: true })).toHaveCount(2);
    await expect(dialog.getByText(PIN_MISMATCH, { exact: true })).toHaveCount(0);
  }
  await p.enterPins('1357', '1358');
  await p.submitPin();
  await expect(dialog.getByText(PIN_MISMATCH, { exact: true })).toHaveCount(1);
  await expect(dialog.getByText(PIN_FORMAT, { exact: true })).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.waitForLoadState('networkidle');
  recorded.stop();

  expect(recorded.requests.filter((request) => request.startsWith('PUT '))).toEqual([]);
  expect((await p.credentials(anna, { pin: '2468' })).pinMatches).toBe(true);
});

test('S5: A local account holder changes their password and signs in with it', async ({ profile: p, page }) => {
  const email = 'local@example.test';
  const newPassword = 'Str0ng!Pass';
  const user = await p.arrange(email, { type: 'LOCAL_USER', firstName: 'Lotte', lastName: 'Lokaal' });
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  const recorded = p.recordApiRequests();
  await p.expectSetting('Security', 'PIN, password, email and NFC card');
  await p.openPasswordDialog();
  const dialog = p.dialog('Change password');
  await expect(p.passwordField('Current password')).toBeVisible();
  await expect(p.passwordField('New password')).toHaveAccessibleDescription(PASSWORD_RULE);
  await p.enterPasswords(user.password, 'password');
  await p.submitPassword();
  await expect(p.passwordField('New password')).toHaveAttribute('aria-invalid', 'true');
  await expect(p.passwordField('New password')).toHaveAccessibleDescription(PASSWORD_RULE);
  await expect(p.passwordField('New password')).toHaveValue('password');
  await expect(dialog.getByText(PASSWORD_MISMATCH, { exact: true })).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  recorded.stop();
  expect(recorded.requests.filter((request) => request.startsWith('PUT '))).toEqual([]);

  await p.enterPasswords('Wr0ng!Pass1', newPassword);
  expect((await p.savePassword()).status()).toBe(403);
  await expect(dialog.getByRole('alert')).toHaveText('Your current password is incorrect.');

  await p.enterPasswords(user.password, newPassword);
  expect((await p.savePassword()).status()).toBe(204);
  await expect(dialog).toHaveCount(0);
  await expect(await p.securityStatus()).toHaveText(PASSWORD_CHANGED);
  await expect(p.changePasswordButton()).toBeFocused();
  expect((await p.credentials(email, { password: newPassword })).passwordMatches).toBe(true);

  await p.signOut();
  await p.open('/login');
  const refused = await p.loginLocally(email, user.password);
  expect(refused.status()).toBe(401);
  const accepted = await p.loginLocally(email, newPassword);
  expect(accepted.status()).toBe(200);
  await expect(page.getByTestId('balance')).toBeVisible();
  expect(p.pathname()).toBe('/');
});

test('S6: A GEWIS member sees no sign-in section', async ({ profile: p, page }) => {
  const user = await member(p);
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  await expect(p.settingsRow('Password')).toHaveCount(0);
  await p.openSetting('Security');
  await expect(p.securityAction('Change PIN')).toBeVisible();
  await expect(page.getByRole('button', { name: /password/i })).toHaveCount(0);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);

  await p.openSetting('Data use');
  const settings = p.card('My settings');
  const exportCopy = settings.getByText(/^Want to close your account\?/);
  const terms = settings.getByRole('link', { name: /^Terms of Service \S+, accepted on/ });
  await expect(p.downloadDataButton()).toBeVisible();
  await expect(terms).toBeVisible();
  const exportBox = (await exportCopy.boundingBox())!;
  const termsBox = (await terms.boundingBox())!;
  expect(termsBox.y).toBeGreaterThanOrEqual(exportBox.y + exportBox.height);
});

test('S7: A member turns on receipts by email and sees what is always sent', async ({ profile: p, page }) => {
  const user = await member(p);
  await p.createPreferences(anna);
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  await p.expectSetting('Email receipts', NEVER);
  await p.openSetting('Email receipts');
  await expect(p.receiptsAnswer(NEVER)).toBeChecked();
  await expect(p.card('My settings')).toContainText(ALWAYS_SENT);

  const saved = await p.chooseReceipts(OWN_ONLY, 1);
  expect(saved.map((res) => res.status())).toEqual([200]);
  await expect(p.receiptsAnswer(OWN_ONLY)).toBeChecked();
  await p.expectSetting('Email receipts', OWN_ONLY);

  await page.reload();
  await p.loaded();
  await p.expectSetting('Email receipts', OWN_ONLY);
  await p.openSetting('Email receipts');
  await expect(p.receiptsAnswer(OWN_ONLY)).toBeChecked();
  await expect(p.card('My settings')).toContainText(ALWAYS_SENT);

  expect(await p.preference(anna, 'TransactionNotificationSelf')).toMatchObject({ enabled: true });
  expect(await p.preference(anna, 'TransactionNotificationChargedByOther')).toMatchObject({ enabled: false });
});

test('S8: Withdrawing consent asks first, and giving it again does not', async ({ profile: p, page }) => {
  const user = await member(p);
  expect((await scenario.inspectUser(anna)).user.extensiveDataProcessing).toBe(true);
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();
  await p.expectSetting('Data use', 'Wrapped, statistics and suggestions on');
  await p.openSetting('Data use');
  await expect(p.consentSwitch()).toBeChecked();

  const keep = p.recordApiRequests();
  await p.consentSwitch().click();
  await expect(p.consentDialog()).toContainText('Your SudoSOS Wrapped and your usual products at the till will be deleted. You can turn this on again later.');
  await p.proof('profile-s8-consent-confirm', { fullPage: false, maskTimestamps: true });
  await p.consentDialog().getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(p.consentDialog()).toHaveCount(0);
  await expect(p.consentSwitch()).toBeChecked();
  await expect(p.consentSwitch()).toBeFocused();
  await page.waitForLoadState('networkidle');
  keep.stop();
  expect(keep.requests.filter((request) => request.startsWith('PATCH '))).toEqual([]);
  expect((await scenario.inspectUser(anna)).user.extensiveDataProcessing).toBe(true);

  const stop = p.recordApiRequests();
  await p.consentSwitch().click();
  const stopped = await p.saveConsent(() => p.consentDialog().getByRole('button', { name: 'Stop', exact: true }).click());
  expect(stopped.status()).toBe(200);
  expect(stopped.request().postDataJSON()).toEqual({ extensiveDataProcessing: false });
  await expect(p.consentDialog()).toHaveCount(0);
  await expect(p.consentSwitch()).not.toBeChecked();
  await expect(p.consentSwitch()).toBeFocused();
  await p.expectSetting('Data use', 'Wrapped, statistics and suggestions off');
  expect((await scenario.inspectUser(anna)).user.extensiveDataProcessing).toBe(false);
  await expect.poll(async () => (await p.decodedToken())?.user?.extensiveDataProcessing).toBe(false);
  stop.stop();
  expect(stop.requests).toContain('GET /authentication/refresh-token');

  const given = await p.saveConsent(() => p.consentSwitch().click());
  expect(given.status()).toBe(200);
  expect(given.request().postDataJSON()).toEqual({ extensiveDataProcessing: true });
  await expect(p.consentDialog()).toHaveCount(0);
  await expect(p.consentSwitch()).toBeChecked();
  expect((await scenario.inspectUser(anna)).user.extensiveDataProcessing).toBe(true);

  await page.reload();
  await p.loaded();
  await p.expectSetting('Data use', 'Wrapped, statistics and suggestions on');
  await p.openSetting('Data use');
  await expect(page.getByRole('switch', { name: CONSENT, exact: true })).toBeChecked();
});

test('S9: A member unlinks a lost card', async ({ profile: p }) => {
  const user = await member(p);
  await p.linkCard(anna, '04A1B2C3');
  expect(await p.credentials(anna)).toMatchObject({ hasNfc: true, nfcCode: '04A1B2C3' });
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  expect((await p.unlink()).status()).toBe(204);
  await expect(p.dialog('Unlink card')).toHaveCount(0);
  await expect(await p.securityStatus()).toHaveText('Card unlinked.');

  const second = await p.unlink();
  expect(second.status()).toBe(403);
  expect(await second.json()).toMatchObject({ code: 'NO_SAVED_NFC' });
  await expect(p.dialog('Unlink card')).toHaveCount(0);
  await expect(await p.securityStatus()).toHaveText('No card is linked to your account.');

  expect(await p.credentials(anna)).toMatchObject({ hasNfc: false, nfcCode: null });
});

test('S10: An inactive member can still read and use their profile', async ({ profile: p, page }) => {
  const user = await member(p, { inactive: true });
  expect((await scenario.inspectUser(anna)).user.active).toBe(false);
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  await expect(page.getByRole('status').filter({ hasText: 'Your account is inactive.' })).toHaveText(
    `Your account is inactive. You can see your history and pay off a debt, but you cannot buy at the till or add money. If this is wrong, email ${FINANCIAL}.`,
  );
  await expect(p.tillNumber()).toHaveText(String(MEMBER_NUMBER));
  await expect(p.cardTitles()).toHaveText(['Paying at the till', 'Your details', 'My settings']);

  await p.card('Paying at the till').getByRole('button', { name: 'Change PIN', exact: true }).click();
  await expect(p.dialog('Change PIN')).toBeVisible();
  await p.enterPins('1357');
  expect((await p.savePin()).status()).toBe(204);
  await expect(p.card('Paying at the till').getByRole('status')).toHaveText(PIN_CHANGED);
  await expect(p.card('Paying at the till').getByRole('button', { name: 'Change PIN', exact: true })).toBeFocused();
  expect((await p.credentials(anna, { pin: '1357' })).pinMatches).toBe(true);
});

test('S11: An invoice account sees only what applies to it', async ({ profile: p, page }) => {
  const email = 'invoice@example.test';
  const user = await p.arrange(email, { type: 'INVOICE', firstName: 'Factuur', lastName: 'Klant' });
  expect((await scenario.inspectUser(email)).user.tosStatus).toBe('NOT_REQUIRED');
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  await expect(p.tillNumber()).toHaveText(`E${user.id}`);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(p.settingsRow('Data use')).toHaveCount(0);
  await expect(p.settingsRow('Password')).toHaveCount(0);
  await p.expectSetting('Security', 'PIN and NFC card');
  await p.expectSetting('Privacy', 'Request your data or close your account');
  await p.openSetting('Privacy');
  const settings = p.card('My settings');
  await expect(settings).toContainText('Want a copy of your data, or close your account?');
  await expect(p.downloadDataButton()).toHaveCount(0);
  await expect(settings.getByRole('link', { name: 'Request a payout' })).toHaveCount(0);
  await expect(page.getByRole('switch', { name: /purchase history/ })).toHaveCount(0);
  await expect(settings.getByText(/Terms of Service/)).toHaveCount(0);
  await expect(settings.getByRole('link', { name: 'Read the terms' })).toHaveCount(0);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
});

test('S12: A local account holder changes their email and signs in with it', async ({ profile: p, page }) => {
  const oldEmail = 'local@example.test';
  const newEmail = 'new@sudosos.test';
  const user = await p.arrange(oldEmail, { type: 'LOCAL_USER', firstName: 'Lotte', lastName: 'Lokaal' });
  await p.expiresIn(oldEmail, 3650, PROOF_TIME);
  await p.arrange('taken@example.test', { type: 'LOCAL_USER', firstName: 'Tim', lastName: 'Bezet' });
  await p.signIn(user);
  await page.setViewportSize({ width: 390, height: 844 });
  await p.openProfile();
  await p.loaded();

  await p.expectSetting('Security', 'PIN, password, email and NFC card');
  const recorded = p.recordApiRequests();
  await p.openEmailDialog();
  const dialog = p.dialog('Change email');
  await expect(p.emailCurrentPasswordField()).toBeVisible();
  await expect(p.emailField()).toBeVisible();
  await p.settle();
  await p.proof('profile-s12-email-sheet-390', { currentWidthOnly: true, fullPage: false });
  await page.setViewportSize({ width: 1280, height: 720 });
  await p.settle();
  await expect(p.emailField()).toBeVisible();

  await p.enterEmailChange(user.password, 'new@sudosos');
  await p.submitEmail();
  await expect(dialog.getByText(EMAIL_INVALID, { exact: true })).toBeVisible();
  await expect(p.emailField()).toHaveValue('new@sudosos');
  await page.waitForLoadState('networkidle');
  recorded.stop();
  expect(recorded.requests.filter((request) => request.startsWith('PATCH '))).toEqual([]);
  const missingPassword = await p.patchEmail(user, newEmail);
  expect(missingPassword.status()).toBe(403);
  expect(await missingPassword.json()).toMatchObject({ code: 'CURRENT_PASSWORD_REQUIRED' });
  const malformed = await p.patchEmail(user, 'new@sudosos', user.password);
  expect(malformed.status()).toBe(400);
  expect(await malformed.json()).toMatchObject({ code: 'INVALID_FIELD' });

  const wrongPassword = await p.saveEmail('Wr0ng!Pass1', newEmail);
  expect(wrongPassword.status()).toBe(403);
  expect(await wrongPassword.json()).toMatchObject({ code: 'INVALID_CURRENT_PASSWORD' });
  await expect(dialog.getByRole('alert')).toHaveText('Your current password is incorrect.');

  const taken = await p.saveEmail(user.password, 'Taken@Example.test');
  expect(taken.status()).toBe(409);
  expect(await taken.json()).toMatchObject({ code: 'EMAIL_ALREADY_IN_USE' });
  await expect(dialog.getByRole('alert')).toHaveText(EMAIL_TAKEN);
  await expect(p.emailField()).toHaveValue('Taken@Example.test');
  await p.settle();
  await p.proof('profile-s12-email-taken-laptop', { currentWidthOnly: true, fullPage: false });
  expect((await scenario.inspectUser(oldEmail)).user.id).toBe(user.id);

  expect((await p.saveEmail(user.password, newEmail)).status()).toBe(200);
  await expect(dialog).toHaveCount(0);
  await expect(await p.securityStatus()).toHaveText(`Your email has changed. Sign in with ${newEmail} from now on.`);
  await expect(p.changeEmailButton()).toBeFocused();
  await p.openAccountDetails();
  await expect(p.card('Your details').getByText(newEmail, { exact: true })).toBeVisible();
  await p.proof('profile-s12-email-changed');
  expect((await scenario.inspectUser(newEmail)).user.id).toBe(user.id);

  await p.signOut();
  await p.open('/login');
  expect((await p.loginLocally(oldEmail, user.password)).status()).toBe(401);
  expect((await p.loginLocally(newEmail, user.password)).status()).toBe(200);
  await expect(page.getByTestId('balance')).toBeVisible();
  expect(p.pathname()).toBe('/');
});

test('S13: The profile shows placeholders while it loads and does not move', async ({ profile: p, page }) => {
  const user = await member(p);
  await p.createPreferences(anna);
  await p.signIn(user);
  await page.emulateMedia({ reducedMotion: 'reduce' });

  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    (url) => url.pathname === `/api/v1/users/${user.id}`,
    async (route) => {
      if (route.request().method() === 'GET') await released;
      await route.continue();
    },
  );
  await p.openProfile();

  const loading = page.getByRole('status').filter({ hasText: 'Loading profile' });
  await expect(loading).toHaveCount(1);
  const titles = ['Paying at the till', 'Your details', 'My settings'];
  await expect(p.cardTitles()).toHaveText(titles);
  await expect(p.card('Your details').getByRole('button', { name: 'View account details' })).toBeDisabled();
  await expect(p.card('Your details')).not.toContainText(anna);
  await expect(p.card('Paying at the till')).not.toContainText(String(MEMBER_NUMBER));
  await expect(p.settingsRow('Data use')).toBeDisabled();
  await expect(p.settingsRow('Security')).toBeVisible();
  await expect(p.settingsRow('Colour theme')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);

  const boxes = async () =>
    Promise.all(titles.map(async (title) => (await p.card(title).boundingBox())!));
  const before = await boxes();
  await p.proof('profile-s13-loading', { currentWidthOnly: true });

  release();
  await p.loaded();
  await expect(p.tillNumber()).toHaveText(String(MEMBER_NUMBER));
  await expect(loading).toHaveCount(0);
  const after = await boxes();
  for (const [index, box] of after.entries()) {
    expect(box.y, titles[index]).toBeCloseTo(before[index]!.y, 0);
    expect(box.height, titles[index]).toBeCloseTo(before[index]!.height, 0);
  }
});

test('S14: A failed save keeps what the member typed', async ({ profile: p, page }) => {
  const user = await member(p);
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  let puts = 0;
  await page.route('**/api/v1/users/*/authenticators/pin', async (route) => {
    puts++;
    if (puts === 1) await route.fulfill({ status: 500, json: { message: 'Internal server error' } });
    else await route.continue();
  });

  await p.openPinDialog();
  const dialog = p.dialog('Change PIN');
  await p.enterPins('1357');
  expect((await p.savePin()).status()).toBe(500);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert').filter({ hasText: SAVE_FAILED })).toBeVisible();
  await expect(p.pinField('New PIN')).toHaveValue('1357');
  await expect(p.pinField('Repeat new PIN')).toHaveValue('1357');
  expect((await p.credentials(anna, { pin: '2468' })).pinMatches).toBe(true);

  expect((await p.savePin()).status()).toBe(204);
  await expect(dialog).toHaveCount(0);
  await expect(await p.securityStatus()).toHaveText(PIN_CHANGED);
  expect(puts).toBe(2);
  expect((await p.credentials(anna, { pin: '1357' })).pinMatches).toBe(true);
});

test('S15: Unlocked organ themes auto-apply by tier, persist via user settings, and sync across Wallet and Backoffice', async ({ profile: p, page }) => {
  const user = await member(p);
  const plainRequests = p.recordApiRequests();
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'sudosos-red');
  await expect(p.settingsRow('Colour theme')).toHaveCount(0);
  plainRequests.stop();
  expect(plainRequests.requests.filter((entry) => entry.endsWith('/settings'))).toEqual([]);

  const bac = await p.arrangeOrganMember(anna, 'BAC');
  await p.setOrganTheme('BAC', 'grolsch-green', 'committee');
  await p.arrangeOrganMember(anna, 'GEPWNAGE');
  await p.setOrganTheme('GEPWNAGE', 'gepwnage-yellow', 'fraternity');

  await p.signOut();
  await p.signIn(user);
  await expect(html).toHaveAttribute('data-theme', 'gepwnage-yellow');

  await p.openProfile();
  await p.loaded();
  const title = p.card('My settings').getByRole('heading', { name: 'My settings', exact: true });
  const colour = () => title.evaluate((element) => getComputedStyle(element).color);
  const yellowColour = await colour();

  await p.expectSetting('Colour theme', 'GEPWNAGE yellow');
  await p.openSetting('Colour theme');
  await expect(page.getByRole('radiogroup', { name: 'Colour theme' }).getByRole('radio')).toHaveCount(3);
  await expect(p.swatch('GEPWNAGE yellow')).toBeChecked();
  await expect(p.swatch('Boom mango')).toHaveCount(0);
  await expect(p.swatch('Beta blue')).toHaveCount(0);
  await expect(page.getByText('Picked automatically from your organs.')).toBeVisible();

  const organPatch = await p.saveThemeAction(() => p.swatch('Grolsch green').click());
  expect(organPatch.status()).toBe(200);
  expect(organPatch.request().postDataJSON()).toEqual({ themeChoice: { mode: 'organ', organId: bac.organ.id } });
  await expect(p.swatch('Grolsch green')).toBeChecked();
  await expect(html).toHaveAttribute('data-theme', 'grolsch-green');
  await expect.poll(colour).not.toBe(yellowColour);
  await p.expectSetting('Colour theme', 'Grolsch green');
  await expect(page.getByRole('button', { name: 'Use automatic (GEPWNAGE yellow)' })).toBeVisible();

  await page.evaluate(() => localStorage.removeItem('sudosos_theme'));
  await page.reload();
  await p.loaded();
  await expect(html).toHaveAttribute('data-theme', 'grolsch-green');
  await p.expectSetting('Colour theme', 'Grolsch green');

  await p.open('/backoffice');
  await expect(page.getByRole('heading', { name: 'Backoffice', level: 1 })).toBeVisible();
  await expect(html).toHaveAttribute('data-theme', 'grolsch-green');

  await p.openProfile();
  await p.loaded();
  await p.openSetting('Colour theme');
  const defaultPatch = await p.saveThemeAction(() => p.swatch('SudoSOS red').click());
  expect(defaultPatch.status()).toBe(200);
  expect(defaultPatch.request().postDataJSON()).toEqual({ themeChoice: { mode: 'default' } });
  await expect(html).toHaveAttribute('data-theme', 'sudosos-red');

  const autoPatch = await p.saveThemeAction(() =>
    page.getByRole('button', { name: 'Use automatic (GEPWNAGE yellow)' }).click(),
  );
  expect(autoPatch.status()).toBe(200);
  expect(autoPatch.request().postDataJSON()).toEqual({ themeChoice: { mode: 'auto' } });
  await expect(html).toHaveAttribute('data-theme', 'gepwnage-yellow');

  await p.signOut();
  await expect(html).toHaveAttribute('data-theme', 'sudosos-red');
  expect(await page.evaluate(() => localStorage.getItem('sudosos_theme'))).toBe('sudosos-red');
});

test('S16: A member reads when they get a receipt before opening anything', async ({ profile: p, page }) => {
  const user = await member(p);
  await p.createPreferences(anna);
  await p.signIn(user);
  const ids = await p.preferenceIds(user);
  await p.enablePreference(ids.TransactionNotificationSelf!);
  await p.openProfile();
  await p.loaded();

  const receipts = p.settingsRow('Email receipts');
  await expect(receipts).toHaveAttribute('aria-expanded', 'false');
  await p.expectSetting('Email receipts', OWN_ONLY);

  for (const viewport of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }, { width: 768, height: 800 }]) {
    await page.setViewportSize(viewport);
    const tillBox = (await p.card('Paying at the till').boundingBox())!;
    const detailsBox = (await p.card('Your details').boundingBox())!;
    const settingsBox = (await p.card('My settings').boundingBox())!;
    expect(detailsBox.y).toBeGreaterThan(tillBox.y + tillBox.height);
    expect(settingsBox.x).toBeGreaterThan(tillBox.x + tillBox.width);
    expect(
      await page.getByTestId('profile-page').evaluate((element) => element.scrollHeight <= element.clientHeight),
    ).toBe(true);
    for (const name of ['Security', 'Data use', 'Email receipts']) {
      await p.expectFooterStaysPut(() => p.openSetting(name));
    }
    await p.expectFooterStaysPut(() => receipts.click());
  }

  for (const viewport of [{ width: 680, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await expect(page.getByRole('contentinfo')).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 1280, height: 720 });

  await p.openSetting('Email receipts');
  await expect(p.receiptsAnswer(OWN_ONLY)).toBeChecked();
  await page.mouse.move(0, 0);
  await p.proof('profile-s16-receipts-laptop', { currentWidthOnly: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const sheet = p.dialog('Email receipts');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('radio', { name: OWN_ONLY, exact: true })).toBeChecked();
  await p.proof('profile-s16-receipts-sheet-390', { currentWidthOnly: true, fullPage: false });
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(receipts).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 720 });

  await p.openSetting('Email receipts');
  const saved = await p.chooseReceipts(ALWAYS, 1);
  expect(saved.map((res) => new URL(res.url()).pathname.split('/').pop())).toEqual([
    String(ids.TransactionNotificationChargedByOther),
  ]);
  await p.expectSetting('Email receipts', ALWAYS);

  await page.reload();
  await p.loaded();
  await p.expectSetting('Email receipts', ALWAYS);
  expect(await p.preference(anna, 'TransactionNotificationSelf')).toMatchObject({ enabled: true });
  expect(await p.preference(anna, 'TransactionNotificationChargedByOther')).toMatchObject({ enabled: true });
});

test('S17: A receipts choice that only partly saves shows what was saved', async ({ profile: p, page }) => {
  const user = await member(p);
  await p.createPreferences(anna);
  await p.signIn(user);
  const ids = await p.preferenceIds(user);
  await page.route(`**/api/v1/user-notification-preferences/${ids.TransactionNotificationChargedByOther}`, (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 500, json: { message: 'Internal server error' } })
      : route.continue(),
  );
  await p.openProfile();
  await p.loaded();

  await p.openSetting('Email receipts');
  const saved = await p.chooseReceipts(ALWAYS, 2);
  expect(saved.map((res) => res.status()).sort()).toEqual([200, 500]);
  await expect(p.receiptsAnswer(OWN_ONLY)).toBeChecked();
  await expect(p.receiptsAnswer(ALWAYS)).not.toBeChecked();
  await expect(p.receiptsAnswer(NEVER)).not.toBeChecked();
  await p.expectSetting('Email receipts', OWN_ONLY);
  await expect(p.card('My settings').getByRole('alert')).toHaveText(SAVE_FAILED);

  expect(await p.preference(anna, 'TransactionNotificationSelf')).toMatchObject({ enabled: true });
  expect(await p.preference(anna, 'TransactionNotificationChargedByOther')).toMatchObject({ enabled: false });
});

test('S18: A member downloads a copy of their personal data', async ({ profile: p, page }) => {
  const user = await member(p);
  await p.linkCard(anna, '04A1B2C3');
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  let exportCalls = 0;
  await page.route(`**/api/v1/users/${user.id}/export`, async (route) => {
    exportCalls++;
    if (exportCalls === 1) await route.fulfill({ status: 500, json: { message: 'Internal server error' } });
    else await route.continue();
  });

  await p.openSetting('Data use');
  const settings = p.card('My settings');
  await expect(p.downloadDataButton()).toBeVisible();
  await expect(settings.getByRole('link', { name: 'Request a payout' })).toHaveAttribute('href', '/payouts');

  expect((await p.triggerDataExport()).status()).toBe(500);
  await expect(settings.getByRole('alert')).toHaveText(EXPORT_FAILED);
  await expect(settings.getByRole('status')).toHaveText('');

  const downloadPromise = page.waitForEvent('download');
  const response = await p.triggerDataExport();
  expect(response.status()).toBe(200);
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^sudosos-personal-data-\d{4}-\d{2}-\d{2}\.json$/);

  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const raw = await fs.readFile(filePath!, 'utf8');
  const parsed = JSON.parse(raw) as {
    exportedAt: string;
    user: { id: number; email: string; memberId: number };
    authenticators: { pin: boolean; nfc: boolean; local: boolean; key: boolean; ldap: boolean };
    balance: { amount: { amount: number } };
    termsOfService: { status: string };
    transactions: unknown[];
    transfers: unknown[];
  };
  expect(parsed.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  expect(parsed.user).toMatchObject({ id: user.id, email: anna, memberId: MEMBER_NUMBER });
  expect(parsed.authenticators.nfc).toBe(true);
  expect(raw).not.toContain('04A1B2C3');
  expect(parsed.termsOfService.status).toBe('ACCEPTED');
  expect(Array.isArray(parsed.transactions)).toBe(true);
  expect(Array.isArray(parsed.transfers)).toBe(true);

  await expect(settings.getByRole('alert')).toHaveCount(0);
  await expect(settings.getByRole('status')).toHaveText(EXPORT_DOWNLOADED);
  await p.proof('profile-s18-data-export', { maskTimestamps: true });
});
