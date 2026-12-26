import { expect, test, type Page } from '@playwright/test';
import { AppShellDriver } from '../../drivers/app-drivers';
import { WalletSessionDriver } from '../../drivers/session-drivers';
import { scenario } from '../../fixtures/scenario';

async function signIn(page: Page, email: string, balanceCents = 0) {
  const arranged = await scenario.arrangeUser({ email, firstName: 'Mila', lastName: 'Menu', balanceCents });
  const driver = new WalletSessionDriver(page);
  await driver.open('/login');
  await driver.loginLocally(arranged.credentials.email, arranged.credentials.password);
  return driver;
}

async function localeCookie(page: Page) {
  const cookies = await page.context().cookies();
  return cookies.find((cookie) => cookie.name === 'sudosos_locale')?.value;
}

test.describe('wallet app menu', () => {
  test.describe('with a Dutch browser', () => {
    test.use({ locale: 'nl-NL' });

    test('starts in Dutch without saving a choice', async ({ page }) => {
      const driver = new WalletSessionDriver(page);
      await driver.open('/login');

      await expect(driver.heading('Inloggen bij SudoSOS')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
      expect(await localeCookie(page)).toBeUndefined();
    });
  });

  test('remembers a picked language in a cookie over the browser language', async ({ page }) => {
    const driver = await signIn(page, 'menu-lang@sudosos.test', 123456);
    await expect(driver.heading('Your balance')).toBeVisible();
    await expect(page.getByTestId('balance')).toHaveText('€1,234.56');

    await driver.button('Language: en').click();
    await page.getByRole('menuitemradio', { name: 'Nederlands' }).click();
    await expect(driver.heading('Je saldo')).toBeVisible();
    await expect(page.getByTestId('balance')).toHaveText('€\u00A01.234,56');
    expect(await localeCookie(page)).toBe('nl');

    await page.reload();
    await expect(driver.heading('Je saldo')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
  });

  test('switches between light and dark mode and keeps the choice', async ({ page }) => {
    const driver = await signIn(page, 'menu-dark@sudosos.test');
    const html = page.locator('html');
    await expect(html).not.toHaveClass(/\bdark\b/);

    await driver.button('Switch to dark mode').click();
    await expect(html).toHaveClass(/\bdark\b/);
    await page.reload();
    await expect(html).toHaveClass(/\bdark\b/);

    await driver.button('Switch to light mode').click();
    await expect(html).not.toHaveClass(/\bdark\b/);
  });

  test('opens the profile and signs out from the account menu', async ({ page }) => {
    const driver = await signIn(page, 'menu-profile@sudosos.test');

    await driver.accountMenu().click();
    await expect(driver.menuItem('Profile')).toBeVisible();
    await expect(driver.menuItem('Sign out')).toBeVisible();
    await new AppShellDriver(page).saveProofScreenshot('app-menu-account.png');
    await driver.menuItem('Profile').click();

    await expect(driver.heading('Profile')).toBeVisible();
    expect(driver.pathname()).toBe('/profile');
    await expect(page.getByText('Mila Menu', { exact: true }).last()).toBeVisible();
    await page.getByRole('button', { name: 'View account details' }).click();
    await expect(page.getByText('menu-profile@sudosos.test')).toBeVisible();

    await driver.signOut();
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
  });

  test('goes home from the topbar brand', async ({ page }) => {
    const driver = await signIn(page, 'menu-brand@sudosos.test');
    await driver.navigateInApp('/profile');
    await expect(driver.heading('Profile')).toBeVisible();

    await driver.brandLink().click();

    await expect(driver.heading('Your balance')).toBeVisible();
    expect(driver.pathname()).toBe('/');
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test('folds everything into one menu and keeps the wordmark', async ({ page }) => {
      const driver = await signIn(page, 'menu-phone@sudosos.test');

      await expect(driver.brandLink()).toBeVisible();
      await expect(driver.accountMenu()).toBeHidden();
      await expect(driver.button('Switch to dark mode')).toBeHidden();

      await driver.navigateInApp('/profile');
      await expect(driver.heading('Profile')).toBeVisible();
      await driver.brandLink().click();
      await expect(driver.heading('Your balance')).toBeVisible();
      expect(driver.pathname()).toBe('/');

      await driver.phoneMenu().click();
      await expect(driver.menuItem('Profile')).toBeVisible();
      await page.getByRole('menuitemradio', { name: 'Dark' }).click();
      await expect(page.locator('html')).toHaveClass(/\bdark\b/);

      await driver.phoneMenu().click();
      await expect(page.getByRole('menuitemradio', { name: 'Dark' })).toBeChecked();
      await new AppShellDriver(page).saveProofScreenshot('app-menu-phone-dark.png');
      await driver.menuItem('Sign out').click();
      await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
    });
  });
});
