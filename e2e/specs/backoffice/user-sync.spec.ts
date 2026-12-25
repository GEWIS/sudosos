import { expect, test } from '@playwright/test';
import { BackofficeUserSyncDriver } from '../../drivers/backoffice-user-sync-driver';
import { getVerifyEnv, scenario } from '../../fixtures/scenario';

const PR_URL = 'https://github.com/GEWIS/sudosos/pull/54';

async function api(pathname: string, token: string): Promise<Response> {
  const { backendUrl } = getVerifyEnv();
  return fetch(`${backendUrl}${pathname}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
}

test.describe('backoffice/user-sync', () => {
  test.beforeEach(async () => {
    await scenario.reset();
  });

  test.beforeEach(async () => {
    await scenario.setMaintenance(false);
    await scenario.setGewisdbStubHealth(true);
  });

  test.afterEach(async () => {
    await scenario.setMaintenance(false);
    await scenario.setGewisdbStubHealth(true);
  });

  test('S1: An administrator opens User sync preview and sees the WIP notice with the preview greyed out and disabled', async ({
    page,
  }) => {
    const admin = await scenario.arrangeUser({
      email: 'e2e-user-sync-wip-admin@sudosos.test',
      firstName: 'Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
      password: 'admin-pass',
    });
    const driver = new BackofficeUserSyncDriver(page);
    const requests: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === '/api/v1/sync/users') requests.push(url.toString());
    });

    await driver.signInAs(admin.credentials.email, admin.credentials.password);

    const notice = driver.wipNotice();
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('Work in progress - user sync preview is disabled');
    await expect(notice).toContainText('3,000 members');
    await expect(notice).toContainText('long-running task support');
    await expect(driver.wipLink()).toHaveAttribute('href', PR_URL);

    const content = driver.wipContent();
    await expect(content).toHaveAttribute('aria-disabled', 'true');
    await expect(content).toHaveJSProperty('inert', true);
    await expect(content.locator('#user-sync-source')).toBeDisabled();
    await expect(content.getByRole('button', { name: 'Run preview', exact: true })).toBeDisabled();
    await expect(content.locator('button:has-text("How this works")')).toBeDisabled();
    await expect(driver.summary()).toHaveCount(0);
    await expect(page.getByRole('table')).toHaveCount(0);
    expect(requests).toHaveLength(0);
    await expect(driver.sidebarNav().getByRole('link', { name: 'User sync', exact: true })).toBeVisible();

    await driver.saveProofScreenshot('backoffice-user-sync-wip.png');
  });

  test('S2: A Seller sees no User sync entry and gets the not-authorized state instead of the WIP preview', async ({
    page,
  }) => {
    const seller = await scenario.arrangeUser({
      email: 'e2e-user-sync-wip-seller@sudosos.test',
      firstName: 'Sell',
      lastName: 'Er',
      type: 'LOCAL_USER',
      password: 'seller-pass',
    });
    await scenario.arrangeCustomRole({
      email: seller.credentials.email,
      roleName: 'Seller',
    });
    const driver = new BackofficeUserSyncDriver(page);

    const token = await driver.signInAs(
      seller.credentials.email,
      seller.credentials.password,
      '/backoffice',
    );
    await expect(driver.heading('Backoffice', { level: 1 })).toBeVisible();
    await expect(driver.sidebarNav().getByRole('link', { name: 'User sync', exact: true })).toHaveCount(0);

    await driver.openUserSync();
    await expect(page.getByRole('alert')).toContainText('No access to user sync');
    await expect(driver.wipNotice()).toHaveCount(0);
    await expect(driver.runButton()).toHaveCount(0);

    const probe = await api('/sync/users', token);
    expect(probe.status).toBe(403);
    expect(await probe.json()).toMatchObject({ code: 'INSUFFICIENT_PERMISSIONS' });
    await driver.saveProofScreenshot('backoffice-user-sync-no-access.png');
  });
});
