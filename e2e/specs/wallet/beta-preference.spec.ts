import { expect, test } from '@playwright/test';
import { WalletSessionDriver } from '../../drivers/session-drivers';
import { getVerifyEnv, scenario } from '../../fixtures/scenario';

const { backendUrl, walletUrl } = getVerifyEnv();

for (const [label, enabled] of [
  ['Disable beta', false],
  ['Return to classic SudoSOS', false],
  ['Enable beta', true],
] as const) {
  test(`${label} persists the member's choice before switching frontends`, async ({ page }) => {
    const member = await scenario.arrangeUser({ email: `beta-${label.toLowerCase().replaceAll(' ', '-')}@sudosos.test` });
    const driver = new WalletSessionDriver(page);
    await driver.open('/login');
    await driver.loginLocally(member.credentials.email, member.credentials.password);
    await driver.navigateInApp('/profile');

    const settings = `${backendUrl}/users/${member.user.id}/settings`;
    const headers = { Authorization: `Bearer ${await driver.storedToken()}` };
    const previous = await page.request.patch(settings, { headers, data: { betaEnabled: !enabled } });
    expect(previous.ok()).toBe(true);
    if (!enabled) {
      await page.context().addCookies([{ name: 'X-Beta-Enabled', value: 'true', url: walletUrl }]);
      await page.reload();
    }

    await page.route('**/api/v1/users/*/settings', (route) => route.fulfill({ status: 500 }), { times: 1 });
    if (label !== 'Return to classic SudoSOS') {
      const row = page.getByRole('button', { name: /^App version/ });
      await row.click();
      await expect(row).toHaveAttribute('aria-expanded', 'true');
    }
    const button = driver.button(label);
    await button.click();
    await expect(driver.errorAlert()).toContainText('Could not save your app preference');
    expect(driver.pathname()).toBe('/profile');

    const switchPath = enabled ? '/enable-beta' : '/disable-beta';
    await page.route(new URL(switchPath, walletUrl).href, async (route) => {
      const restored = await page.request.get(settings, { headers });
      expect(restored.ok()).toBe(true);
      const preference = await restored.json() as { betaEnabled: boolean };
      await route.fulfill({ contentType: 'text/plain', body: preference.betaEnabled ? 'Beta' : 'Classic' });
    });
    await button.click();
    await expect(page.locator('body')).toHaveText(enabled ? 'Beta' : 'Classic');
    expect(driver.pathname()).toBe(switchPath);
  });
}

test('a signed-out visitor can return to classic directly', async ({ page }) => {
  const driver = new WalletSessionDriver(page);
  await driver.open('/login');
  const settingsWrites: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().endsWith('/settings')) settingsWrites.push(request.url());
  });
  await page.route(new URL('/disable-beta', walletUrl).href, (route) => route.fulfill({ body: 'Classic' }));
  await driver.link('Return to classic SudoSOS').click();
  await expect(page.locator('body')).toHaveText('Classic');
  expect(settingsWrites).toEqual([]);
});
