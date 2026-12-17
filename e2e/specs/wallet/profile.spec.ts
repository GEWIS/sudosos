import { test as base, expect } from '@playwright/test';
import {
  ALWAYS_SENT,
  CHARGED_BY_OTHER,
  CONSENT,
  FINANCIAL,
  longDate,
  OWN_RECEIPTS,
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

  await expect(page.getByText('Anna Jansen', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('GEWIS member account', { exact: true })).toBeVisible();
  await expect(p.detail('Name')).toHaveText('Anna Jansen');
  await expect(p.detail('Email')).toHaveText(anna);
  await expect(p.detail('Number')).toHaveText(String(MEMBER_NUMBER));
  const details = p.card('Your details');
  await expect(details).toContainText(
    `Your name, email and age check come from the GEWIS member administration. To change them, contact the GEWIS secretary at ${SECRETARY}.`,
  );
  await expect(details.getByRole('link', { name: SECRETARY })).toHaveAttribute('href', `mailto:${SECRETARY}`);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(p.card('Paying at the till')).toContainText(
    `At the till, type your number ${MEMBER_NUMBER} and your PIN.`,
  );

  const text = await page.locator('body').innerText();
  expect(text).not.toContain(`E${user.id}`);
  expect(text.match(/\d+/g) ?? []).not.toContain(String(user.id));
  await p.proof('profile-s1-member');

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
  await expect(page.getByText('GEWIS-lidaccount', { exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Profiel wordt geladen' })).toHaveCount(0);
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBe(320);
  await p.proof('profile-s1-member-nl-dark-320', { currentWidthOnly: true });
});

test('S2: A local account holder sees which details only the administration can change', async ({ profile: p, page }) => {
  const email = 'local@example.test';
  const user = await p.arrange(email, { type: 'LOCAL_USER', firstName: 'Lotte', lastName: 'Lokaal' });
  const { expiryDate } = await p.expiresIn(email, 40);
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  await expect(page.getByText('Local account', { exact: true })).toBeVisible();
  await expect(p.detail('Number')).toHaveText(`E${user.id}`);
  const validUntil = p.detail('Account valid until');
  await expect(validUntil).toContainText(longDate(expiryDate));
  await expect(validUntil).toContainText(`To extend it, email ${FINANCIAL}.`);
  await expect(validUntil.getByRole('link', { name: FINANCIAL })).toHaveAttribute('href', `mailto:${FINANCIAL}`);
  await expect(p.detail('Balance below €0.00')).toContainText('Not allowed');
  await expect(p.detail('Balance below €0.00')).toContainText('Only the administration can change this.');
  await expect(p.card('Your details')).toContainText(
    `Only the SudoSOS administration can change these details. Email ${FINANCIAL}.`,
  );
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(p.card('Paying at the till')).toContainText(
    `At the till, type your number E${user.id} (press E first) and your PIN.`,
  );
  await p.proof('profile-s2-local');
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
  await expect(p.tillStatus()).toHaveText(PIN_CHANGED);
  await expect(p.card('Paying at the till').getByRole('button', { name: 'Change PIN', exact: true })).toBeFocused();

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
  await p.openPasswordDialog();
  const dialog = p.dialog('Change password');
  await expect(dialog.getByLabel('Current password')).toHaveCount(0);
  await expect(p.passwordField('New password')).toHaveAccessibleDescription(PASSWORD_RULE);
  await p.enterPasswords('password');
  await p.submitPassword();
  await expect(p.passwordField('New password')).toHaveAttribute('aria-invalid', 'true');
  await expect(p.passwordField('New password')).toHaveAccessibleDescription(PASSWORD_RULE);
  await expect(p.passwordField('New password')).toHaveValue('password');
  await expect(dialog.getByText(PASSWORD_MISMATCH, { exact: true })).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  recorded.stop();
  expect(recorded.requests.filter((request) => request.startsWith('PUT '))).toEqual([]);

  await p.enterPasswords(newPassword);
  expect((await p.savePassword()).status()).toBe(204);
  await expect(dialog).toHaveCount(0);
  await expect(p.signInStatus()).toHaveText(PASSWORD_CHANGED);
  await expect(p.changePasswordButton()).toBeFocused();
  expect((await p.credentials(email, { password: newPassword })).passwordMatches).toBe(true);

  await p.signOut();
  await p.open('/login');
  const refused = await p.loginLocally(email, user.password);
  expect(refused.status()).toBe(403);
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

  await expect(page.getByRole('heading', { name: 'Sign-in', level: 2 })).toHaveCount(0);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /password/i })).toHaveCount(0);

  const privacy = p.card('Privacy');
  const exportCopy = privacy.getByText(/^Want a copy of your data/);
  const terms = privacy.getByText(/^Terms of Service: version/);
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

  const emails = p.card('Emails');
  await expect(emails.getByRole('switch')).toHaveCount(2);
  await expect(p.emailSwitch(OWN_RECEIPTS)).not.toBeChecked();
  await expect(p.emailSwitch(CHARGED_BY_OTHER)).not.toBeChecked();
  await expect(emails).toContainText(ALWAYS_SENT);

  const [saved] = await Promise.all([
    page.waitForResponse(
      (res) => res.request().method() === 'PATCH' && new URL(res.url()).pathname.includes('/user-notification-preferences/'),
    ),
    p.emailSwitch(OWN_RECEIPTS).click(),
  ]);
  expect(saved.status()).toBe(200);
  await expect(p.emailSwitch(OWN_RECEIPTS)).toBeChecked();

  await page.reload();
  await p.loaded();
  await expect(p.emailSwitch(OWN_RECEIPTS)).toBeChecked();
  await expect(p.emailSwitch(CHARGED_BY_OTHER)).not.toBeChecked();
  await expect(p.card('Emails').getByRole('switch')).toHaveCount(2);
  await expect(p.card('Emails')).toContainText(ALWAYS_SENT);

  expect(await p.preference(anna, 'TransactionNotificationSelf')).toMatchObject({ enabled: true });
  expect(await p.preference(anna, 'TransactionNotificationChargedByOther')).toMatchObject({ enabled: false });
});

test('S8: Withdrawing consent asks first, and giving it again does not', async ({ profile: p, page }) => {
  const user = await member(p);
  expect((await scenario.inspectUser(anna)).user.extensiveDataProcessing).toBe(true);
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();
  await expect(p.consentSwitch()).toBeChecked();

  const keep = p.recordApiRequests();
  await p.consentSwitch().click();
  await expect(p.consentDialog()).toContainText('Your SudoSOS Wrapped will be deleted. You can turn this on again later.');
  await p.proof('profile-s8-consent-confirm', { fullPage: false });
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
  expect((await scenario.inspectUser(anna)).user.extensiveDataProcessing).toBe(false);
  await expect.poll(async () => (await p.decodedToken())?.user?.extensiveDataProcessing).toBe(false);
  stop.stop();
  expect(stop.requests).toContain('GET /authentication/refreshToken');

  const given = await p.saveConsent(() => p.consentSwitch().click());
  expect(given.status()).toBe(200);
  expect(given.request().postDataJSON()).toEqual({ extensiveDataProcessing: true });
  await expect(p.consentDialog()).toHaveCount(0);
  await expect(p.consentSwitch()).toBeChecked();
  expect((await scenario.inspectUser(anna)).user.extensiveDataProcessing).toBe(true);

  await page.reload();
  await p.loaded();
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
  await expect(p.tillStatus()).toHaveText('Card unlinked.');

  const second = await p.unlink();
  expect(second.status()).toBe(403);
  expect(await second.text()).toContain('No saved nfc');
  await expect(p.dialog('Unlink card')).toHaveCount(0);
  await expect(p.tillStatus()).toHaveText('No card is linked to your account.');

  expect(await p.credentials(anna)).toMatchObject({ hasNfc: false, nfcCode: null });
});

test('S10: An inactive member can still read and use their profile', async ({ profile: p, page }) => {
  const user = await member(p, { inactive: true });
  expect((await scenario.inspectUser(anna)).user.active).toBe(false);
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  await expect(page.getByRole('status').filter({ hasText: 'Your account is inactive.' })).toHaveText(
    `Your account is inactive. You can still top up and see your history, but you cannot buy at the till. If this is wrong, email ${FINANCIAL}.`,
  );
  await expect(p.detail('Number')).toHaveText(String(MEMBER_NUMBER));
  for (const title of ['Your details', 'Paying at the till', 'Emails', 'Privacy', 'Appearance']) {
    await expect(p.card(title)).toBeVisible();
  }

  await p.openPinDialog();
  await p.enterPins('1357');
  expect((await p.savePin()).status()).toBe(204);
  await expect(p.tillStatus()).toHaveText(PIN_CHANGED);
  expect((await p.credentials(anna, { pin: '1357' })).pinMatches).toBe(true);
});

test('S11: An invoice account sees only what applies to it', async ({ profile: p, page }) => {
  const email = 'invoice@example.test';
  const user = await p.arrange(email, { type: 'INVOICE', firstName: 'Factuur', lastName: 'Klant' });
  expect((await scenario.inspectUser(email)).user.tosStatus).toBe('NOT_REQUIRED');
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  await expect(page.getByText('Invoice account', { exact: true })).toBeVisible();
  await expect(p.detail('Number')).toHaveText(`E${user.id}`);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(p.card('Paying at the till')).toContainText(
    `At the till, type your number E${user.id} (press E first) and your PIN.`,
  );
  await expect(p.card('Privacy')).toBeVisible();
  await expect(page.getByRole('switch', { name: /purchase history/ })).toHaveCount(0);
  await expect(p.card('Privacy').getByText(/Terms of Service/)).toHaveCount(0);
  await expect(p.card('Privacy').getByRole('link', { name: 'Read the terms' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Sign-in', level: 2 })).toHaveCount(0);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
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
  const titles = ['Your details', 'Paying at the till', 'Emails', 'Privacy', 'Appearance'];
  await expect(p.cardTitles()).toHaveText(titles);
  for (const label of ['Name', 'Email', 'Number', 'Balance below €0.00', 'Age check']) {
    await expect(p.card('Your details').getByRole('term').filter({ hasText: label }).first()).toBeVisible();
  }
  await expect(p.card('Your details')).not.toContainText(anna);
  await expect(p.card('Your details')).not.toContainText(String(MEMBER_NUMBER));
  await expect(p.card('Paying at the till')).not.toContainText(String(MEMBER_NUMBER));
  await expect(p.card('Emails').getByRole('switch')).toHaveCount(2);
  await expect(p.card('Privacy').getByText(/^Terms of Service: version/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);

  const boxes = async () =>
    Promise.all(titles.map(async (title) => (await p.card(title).boundingBox())!));
  const before = await boxes();
  await p.proof('profile-s13-loading', { currentWidthOnly: true });

  release();
  await p.loaded();
  await expect(p.detail('Number')).toHaveText(String(MEMBER_NUMBER));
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
  await page.route('**/api/v1/users/*/authenticator/pin', async (route) => {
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
  await expect(p.tillStatus()).toHaveText(PIN_CHANGED);
  expect(puts).toBe(2);
  expect((await p.credentials(anna, { pin: '1357' })).pinMatches).toBe(true);
});

test('S15: A chosen colour theme applies at once and survives a reload', async ({ profile: p, page }) => {
  const user = await member(p);
  await p.signIn(user);
  await p.openProfile();
  await p.loaded();

  const html = page.locator('html');
  const changePin = p.card('Paying at the till').getByRole('button', { name: 'Change PIN', exact: true });
  const colour = () => changePin.evaluate((element) => getComputedStyle(element).backgroundColor);
  const before = await colour();
  await expect(p.swatch('Boom mango')).not.toBeChecked();

  const recorded = p.recordApiRequests();
  await p.swatch('Boom mango').click();
  await expect(p.swatch('Boom mango')).toBeChecked();
  await expect(html).toHaveAttribute('data-theme', 'boom-mango');
  await expect.poll(colour).not.toBe(before);
  expect(await page.evaluate(() => localStorage.getItem('sudosos_theme'))).toBe('boom-mango');
  recorded.stop();
  expect(recorded.requests).toEqual([]);

  await page.reload();
  await p.loaded();
  await expect(html).toHaveAttribute('data-theme', 'boom-mango');
  await expect(p.swatch('Boom mango')).toBeChecked();
  expect(await colour()).not.toBe(before);
});
