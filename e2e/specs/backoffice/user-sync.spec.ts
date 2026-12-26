import { expect, test } from '@playwright/test';
import { BackofficeUserSyncDriver } from '../../drivers/backoffice-user-sync-driver';
import { getVerifyEnv, scenario } from '../../fixtures/scenario';

async function api(pathname: string, token: string): Promise<Response> {
  const { backendUrl } = getVerifyEnv();
  return fetch(`${backendUrl}${pathname}`, {
    method: 'POST',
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

  test('S1: An administrator runs a read-only preview and reopens its results', async ({
    page,
  }) => {
    const admin = await scenario.arrangeUser({
      email: 'e2e-user-sync-admin@sudosos.test',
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

    await scenario.arrangeUser({
      email: 'preview-member@sudosos.test', type: 'MEMBER', firstName: 'Test', lastName: 'Member',
    });
    await driver.loginToUserSync(admin.credentials.email, admin.credentials.password);
    await expect(driver.runButton()).toBeEnabled();
    expect(requests).toHaveLength(0);
    await driver.selectSource('GEWISDB');
    const started = page.waitForResponse((response) =>
      response.request().method() === 'POST' && response.url().includes('/sync/users'));
    await driver.runButton().click();
    const response = await started;
    expect(response.status()).toBe(202);
    const task = await response.json();
    await expect(page).toHaveURL(new RegExp('task=' + task.id));
    await expect(driver.runButton()).toBeEnabled({ timeout: 20000 });
    await expect(driver.summary()).toBeVisible();
    await driver.openTab('Skipped');
    await expect(driver.row('Test Member')).toBeVisible();
    await page.reload();
    await expect(driver.sourceSelect()).toHaveText('GEWISDB');
    await expect(driver.row('Test Member')).toBeVisible();
    expect(requests).toHaveLength(1);
    await driver.saveProofScreenshot('backoffice-user-sync.png');

    let subscribed = false;
    page.on('websocket', (socket) => {
      socket.on('framesent', ({ payload }) => {
        if (payload.includes('tasks:all')) subscribed = true;
      });
    });
    await driver.open('/backoffice/operations/tasks');
    await expect(driver.heading('Background tasks', { level: 1 })).toBeVisible();
    const row = page.getByRole('row').filter({ hasText: 'User sync preview #' + task.id });
    await expect(row).toContainText('Completed');
    await expect.poll(() => subscribed).toBe(true);
    await driver.saveProofScreenshot('backoffice-tasks.png');
    await row.getByRole('button').click();
    await expect(page.getByRole('dialog')).toContainText('Users checked');
    await page.getByRole('link', { name: 'Open preview' }).click();
    await expect(driver.summary()).toBeVisible();
    expect(requests).toHaveLength(1);
  });

  test('S2: A Seller sees no User sync entry and gets the not-authorized state', async ({
    page,
  }) => {
    const seller = await scenario.arrangeUser({
      email: 'e2e-user-sync-seller@sudosos.test',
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

    await expect(driver.runButton()).toHaveCount(0);

    const probe = await api('/sync/users', token);
    expect(probe.status).toBe(403);
    expect(await probe.json()).toMatchObject({ code: 'INSUFFICIENT_PERMISSIONS' });
    await driver.saveProofScreenshot('backoffice-user-sync-no-access.png');
    await driver.open('/backoffice/operations/tasks');
    await expect(page.getByRole('alert')).toContainText('You do not have permission to view background tasks.');
  });
});
