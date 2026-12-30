import { expect, test, type Page } from '@playwright/test';
import { callApiAs } from '../../drivers/access-control-driver';
import { BackofficeApiKeysDriver } from '../../drivers/backoffice-api-keys-driver';
import { loginMockViaApi, requestWithToken, scenario } from '../../fixtures/scenario';

const DESKTOP = { width: 1280, height: 800 };
const READ_INVOICES = 'get:Invoice:*';
const READ_TRANSFERS = 'get:Transfer:*';
const API_KEY_ADMIN = ['get', 'create', 'update', 'delete'].map((action) => `${action}:all:ApiKey:*`);
const SAVED = 'Saved. This applies right away.';

interface AuditEntry {
  action: string;
  actor?: { id: number };
  entityId?: string;
  changes?: Record<string, unknown>;
}

async function arrangeSam(key: string) {
  const { user } = await scenario.arrangeUser({
    email: `ak-${key}-sam@sudosos.test`,
    firstName: 'Sam',
    lastName: 'Admin',
    type: 'LOCAL_ADMIN',
  });
  return user;
}

async function arrangeMember(key: string, firstName: string, lastName: string) {
  const { user } = await scenario.arrangeUser({
    email: `ak-${key}@sudosos.test`,
    firstName,
    lastName,
    type: 'MEMBER',
  });
  return user;
}

async function openAs(page: Page, userId: number) {
  await page.setViewportSize(DESKTOP);
  const driver = new BackofficeApiKeysDriver(page);
  const token = await driver.signIn(userId);
  await expect(driver.heading('API keys', { level: 1 })).toBeVisible();
  return { driver, token };
}

async function statusOf(secret: string, path: string): Promise<number> {
  return (await requestWithToken(path, secret)).status;
}

async function auditEntries(token: string, query: string): Promise<AuditEntry[]> {
  const { status, body } = await callApiAs(token, 'GET', `/audit-logs?${query}`);
  expect(status).toBe(200);
  return (body as { records: AuditEntry[] }).records;
}

test.describe('backoffice/api-keys', () => {
  test.setTimeout(120_000);

  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await scenario.reset();
  });

  test('S1: the list shows who made a key and whether it is still used', async ({ page }) => {
    const sam = await arrangeSam('s1');
    const anna = await arrangeMember('s1-anna', 'Anna', 'de Vries');
    const narrowcasting = await scenario.arrangeApiKey({
      name: 'Narrowcasting',
      createdByEmail: anna.email,
      scopes: ['get:Banner:*'],
      lastUsedDaysAgo: 1,
    });
    const oldExport = await scenario.arrangeApiKey({
      name: 'Old export',
      createdByEmail: sam.email,
      scopes: [READ_INVOICES, READ_TRANSFERS, 'get:Balance:*'],
      expiresInDays: 10,
    });

    await page.setViewportSize(DESKTOP);
    const driver = new BackofficeApiKeysDriver(page);
    const token = await driver.signIn(sam.id, '/backoffice');
    const listed = page.waitForResponse((res) => new URL(res.url()).pathname === '/api/v1/api-keys');
    await driver.openFromSidebar();

    const active = driver.row('Narrowcasting');
    await expect(active.getByText(`${narrowcasting.prefix}…`)).toBeVisible();
    await expect(active.getByText('Get · Banner')).toBeVisible();
    await expect(active.getByRole('link', { name: 'Anna de Vries' })).toHaveAttribute(
      'href',
      `/backoffice/users/${anna.id}`,
    );
    await expect(active.getByRole('cell', { name: 'Never', exact: true })).toBeVisible();
    await expect(active.getByText('Never used')).toHaveCount(0);
    await expect(active.getByText('Active', { exact: true })).toBeVisible();

    const expiring = driver.row('Old export');
    await expect(expiring.getByRole('link', { name: 'Sam Admin' })).toBeVisible();
    await expect(expiring.getByText('Never used')).toBeVisible();
    await expect(expiring.getByText('Expires soon')).toBeVisible();
    await expect(expiring.getByText('+1')).toBeVisible();
    await expect(driver.alert()).toHaveCount(0);

    const answer = await (await listed).text();
    for (const { secret } of [narrowcasting, oldExport]) expect(answer).not.toContain(secret);
    expect(answer.toLowerCase()).not.toContain('hash');
    expect((await callApiAs(token, 'GET', '/api-keys')).status).toBe(200);

    await driver.saveProofScreenshot('backoffice-api-keys-s1-list.png');
    await driver.setColorMode('dark');
    await driver.saveProofScreenshot('backoffice-api-keys-s1-list-dark.png');
    await driver.setColorMode('light');
    for (const [width, height] of [
      [768, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(driver.nameButton('Narrowcasting')).toBeVisible();
      await expect(driver.row('Old export').getByText('Expires soon')).toBeInViewport({ ratio: 1 });
      await expect(driver.button('Actions for Narrowcasting')).toBeInViewport({ ratio: 1 });
      expect(await driver.hasHorizontalOverflow()).toBe(false);
      await driver.saveProofScreenshot(`backoffice-api-keys-s1-list-${width}.png`);
    }
  });

  test('S2: a new key works with exactly the scopes it was given', async ({ page }) => {
    const sam = await arrangeSam('s2');
    const { driver } = await openAs(page, sam.id);
    await expect(driver.main().getByText('There are no API keys yet.')).toBeVisible();

    const dialog = await driver.openCreate();
    await dialog.getByLabel('Name', { exact: true }).fill('Member lookup');
    await driver.scope('Get', 'User').click();
    await expect(driver.scope('Including email addresses', 'User')).not.toBeChecked();
    await expect(dialog.getByText('1 scope chosen')).toBeVisible();
    await dialog.getByRole('searchbox', { name: 'Filter scopes' }).fill('get us');
    await driver.saveProofScreenshot('backoffice-api-keys-s2-create-dialog.png', { fullPage: false });
    expect((await driver.submit('Create key', 'POST')).status()).toBe(201);

    await expect(driver.secretField()).toBeVisible();
    await driver.pressEscape();
    await expect(driver.secretField()).toBeVisible();
    await driver.saveProofScreenshot('backoffice-api-keys-s2-secret.png', { fullPage: false });
    const secret = await driver.copySecretAndFinish();
    expect(secret).toMatch(/^sudosos_/);

    const row = driver.row('Member lookup');
    await expect(row.getByRole('link', { name: 'Sam Admin' })).toBeVisible();
    await expect(row.getByText('Never used')).toBeVisible();
    await driver.reload();
    await expect(row).toBeVisible();
    expect(await page.content()).not.toContain(secret);
    await expect(row.getByText(`${secret.slice(0, 14)}…`)).toBeVisible();

    const users = await requestWithToken('/users?take=100', secret);
    expect(users.status).toBe(200);
    expect(users.headers.get('set-authorization')).toBeNull();
    const { records } = (await users.json()) as { records: { id: number; email?: string }[] };
    expect(records.map(({ id }) => id)).toContain(sam.id);
    expect(records.filter(({ email }) => email !== undefined)).toEqual([]);
    expect(await statusOf(secret, '/invoices')).toBe(403);

    await driver.reload();
    await expect(row).toBeVisible();
    await expect(row.getByText('Never used')).toHaveCount(0);
    expect(JSON.stringify(await scenario.inspectApiKey('Member lookup'))).not.toContain(secret);
  });

  test('S3: changing the scopes of a key applies to its next request', async ({ page }) => {
    const sam = await arrangeSam('s3');
    const key = await scenario.arrangeApiKey({
      name: 'Reporting',
      createdByEmail: sam.email,
      scopes: [READ_INVOICES],
    });
    expect(await statusOf(key.secret, '/invoices')).toBe(200);
    expect(await statusOf(key.secret, '/transfers')).toBe(403);

    const { driver, token } = await openAs(page, sam.id);
    await driver.nameButton('Reporting').click();
    await expect(driver.dialogButton('Save changes')).toBeDisabled();
    await driver.scope('Get', 'Transfer').click();
    await driver.scope('Get', 'Invoice').click();
    expect((await driver.submit('Save changes', 'PATCH')).status()).toBe(200);
    await expect(driver.status(SAVED)).toBeVisible();
    await expect(driver.dialog()).toHaveCount(0);
    await expect(driver.row('Reporting').getByText('Get · Transfer')).toBeVisible();
    await expect(driver.row('Reporting').getByText('Get · Invoice')).toHaveCount(0);
    await expect(driver.row('Reporting').getByText(`${key.prefix}…`)).toBeVisible();

    expect(await statusOf(key.secret, '/invoices')).toBe(403);
    expect(await statusOf(key.secret, '/transfers')).toBe(200);
    const updates = await auditEntries(token, 'action=api_key.update');
    expect(updates).toHaveLength(1);
    expect(updates[0]?.changes?.scopes).toEqual({
      before: [{ entity: 'Invoice', action: 'get', attributes: ['*'] }],
      after: [{ entity: 'Transfer', action: 'get', attributes: ['*'] }],
    });
  });

  test('S4: a revoked key stops working at once', async ({ page }) => {
    const sam = await arrangeSam('s4');
    const key = await scenario.arrangeApiKey({
      name: 'Narrowcasting',
      createdByEmail: sam.email,
      scopes: ['get:Banner:*'],
      lastUsedDaysAgo: 0,
    });
    const { driver, token } = await openAs(page, sam.id);

    const dialog = await driver.choose('Narrowcasting', 'Revoke');
    await expect(dialog).toContainText('Systems that use this key lose access right away.');
    await expect(dialog).toContainText('It was last used on');
    await driver.dialogButton('Cancel').click();
    await expect(driver.dialog()).toHaveCount(0);
    await expect(driver.button('Actions for Narrowcasting')).toBeFocused();
    expect(await statusOf(key.secret, '/banners')).toBe(200);

    await driver.choose('Narrowcasting', 'Revoke');
    expect((await driver.submit('Revoke key', 'DELETE')).status()).toBe(204);
    await expect(driver.status('Narrowcasting was revoked.')).toBeVisible();
    await expect(driver.row('Narrowcasting')).toHaveCount(0);

    const refused = await requestWithToken('/banners', key.secret);
    expect(refused.status).toBe(401);
    expect(await refused.text()).toContain('INVALID_TOKEN');
    expect(await auditEntries(token, 'action=api_key.delete')).toHaveLength(1);

    const create = await driver.openCreate();
    await create.getByLabel('Name', { exact: true }).fill('Narrowcasting');
    await driver.scope('Get', 'Banner').click();
    expect((await driver.submit('Create key', 'POST')).status()).toBe(201);
    await driver.copySecretAndFinish();
    await expect(driver.row('Narrowcasting')).toBeVisible();
  });

  test('S5: an expired key stays visible until it is rolled or revoked', async ({ page }) => {
    const sam = await arrangeSam('s5');
    const [oldExport] = await Promise.all([
      scenario.arrangeApiKey({
        name: 'Old export',
        createdByEmail: sam.email,
        scopes: [READ_INVOICES],
        expiresInDays: -1,
      }),
      scenario.arrangeApiKey({
        name: 'Test script',
        createdByEmail: sam.email,
        scopes: [READ_TRANSFERS],
        expiresInDays: -1,
        lastUsedDaysAgo: 2,
      }),
      scenario.arrangeApiKey({
        name: 'Narrowcasting',
        createdByEmail: sam.email,
        scopes: ['get:Banner:*'],
      }),
    ]);
    const refused = await requestWithToken('/invoices', oldExport.secret);
    expect(refused.status).toBe(401);
    expect(await refused.text()).toContain('API_KEY_EXPIRED');

    const { driver, token } = await openAs(page, sam.id);
    await expect(driver.alert()).toContainText(
      '2 keys have expired. Systems that use them have no access.',
    );
    for (const name of ['Old export', 'Test script']) {
      await expect(driver.row(name).getByText('Expired', { exact: true })).toBeVisible();
      await expect(driver.row(name).getByText(/^Expired on /)).toBeVisible();
    }
    await expect(driver.row('Old export').getByText('Never used')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-api-keys-s5-expired.png');

    const menu = await driver.openMenuOf('Old export');
    await expect(menu.getByRole('menuitem')).toHaveText(['View', 'Roll', 'Revoke']);
    await driver.pressEscape();
    const patch = await callApiAs(token, 'PATCH', `/api-keys/${oldExport.id}`, {
      revision: 1,
      expiresOn: null,
    });
    expect(patch).toMatchObject({ status: 409, body: { code: 'API_KEY_EXPIRED' } });

    const roll = await driver.choose('Old export', 'Roll');
    await expect(roll.getByRole('combobox', { name: 'Expires' })).toHaveText('1 year');
    await driver.chooseExpiry('Never');
    expect((await driver.submit('Roll key', 'POST')).status()).toBe(200);
    const secret = await driver.copySecretAndFinish();
    await expect(driver.row('Old export').getByText('Active', { exact: true })).toBeVisible();
    await expect(driver.alert()).toContainText(
      '1 key has expired. Systems that use it have no access.',
    );
    const replaced = await requestWithToken('/invoices', oldExport.secret);
    expect(replaced.status).toBe(401);
    expect(await replaced.text()).toContain('INVALID_TOKEN');
    expect(await statusOf(secret, '/invoices')).toBe(200);

    await driver.choose('Test script', 'Revoke');
    expect((await driver.submit('Revoke key', 'DELETE')).status()).toBe(204);
    await expect(driver.row('Test script')).toHaveCount(0);
    await expect(driver.alert()).toHaveCount(0);
  });

  test('S6: an admin cannot give a key access they do not have', async ({ page }) => {
    const sam = await arrangeSam('s6');
    const bea = await arrangeMember('s6-bea', 'Bea', 'Bakker');
    await scenario.arrangeCustomRole({
      email: bea.email,
      roleName: 'Key keeper',
      permissions: [...API_KEY_ADMIN, 'get:all:Invoice:*', 'get:all:User:id,firstName,lastName'],
    });
    const key = await scenario.arrangeApiKey({
      name: 'Finance export',
      createdByEmail: sam.email,
      scopes: [READ_INVOICES, READ_TRANSFERS],
    });
    const { driver, token } = await openAs(page, bea.id);

    const create = await driver.openCreate();
    await expect(driver.scopeGroup('Invoice').getByRole('checkbox')).toHaveCount(1);
    await expect(driver.scopeGroup('Transfer')).toHaveCount(0);
    await driver.scope('Get', 'User').click();
    await expect(driver.scope('Including email addresses', 'User')).toHaveCount(0);
    await driver.scope('Get', 'Invoice').click();
    await create.getByLabel('Name', { exact: true }).fill('Bea script');
    expect((await driver.submit('Create key', 'POST')).status()).toBe(201);
    await driver.copySecretAndFinish();

    await driver.openMenuOf('Finance export');
    const roll = driver.menuItem(/^Roll/);
    await expect(roll).toBeDisabled();
    await expect(roll).toContainText(
      'You can only roll a key when you have all its permissions yourself.',
    );
    await driver.pressEscape();
    const directRoll = await callApiAs(token, 'POST', `/api-keys/${key.id}/roll`, { revision: 1 });
    expect(directRoll).toMatchObject({ status: 403, body: { code: 'SCOPE_ESCALATION' } });
    expect(await statusOf(key.secret, '/transfers')).toBe(200);

    const edit = await driver.choose('Finance export', 'Edit');
    await edit.getByLabel('Name', { exact: true }).fill('Invoice export');
    const transfers = driver.scope('Get', 'Transfer');
    await expect(transfers).toBeChecked();
    await expect(transfers).toHaveAccessibleDescription('You do not have this permission yourself.');
    await driver.saveProofScreenshot('backoffice-api-keys-s6-missing-permission.png', {
      fullPage: false,
    });
    await transfers.click();
    expect((await driver.submit('Save changes', 'PATCH')).status()).toBe(200);
    await expect(driver.status(SAVED)).toBeVisible();

    await driver.choose('Invoice export', 'Edit');
    await expect(driver.scope('Get', 'Invoice')).toBeChecked();
    await expect(driver.scopeGroup('Transfer')).toHaveCount(0);
    await driver.dialogButton('Cancel').click();
    const direct = await callApiAs(token, 'PATCH', `/api-keys/${key.id}`, {
      revision: 2,
      scopes: ['Invoice', 'Transfer'].map((entity) => ({ entity, action: 'get', attributes: ['*'] })),
    });
    expect(direct).toMatchObject({ status: 403, body: { code: 'SCOPE_ESCALATION' } });
    expect((await scenario.inspectApiKey('Invoice export'))?.scopes).toHaveLength(1);

    await driver.choose('Invoice export', 'Roll');
    expect((await driver.submit('Roll key', 'POST')).status()).toBe(200);
    await driver.copySecretAndFinish();
  });

  test('S7: a key can never hand out access', async ({ page }) => {
    const sam = await arrangeSam('s7');
    const { email } = await arrangeMember('s7-anna', 'Anna', 'de Vries');
    const anna = await scenario.arrangePosLesserToken({ email });
    const { secret } = await scenario.arrangeApiKey({
      name: 'Everything',
      createdByEmail: sam.email,
      scopes: 'all',
    });
    const { driver, token } = await openAs(page, sam.id);

    await driver.openCreate();
    await expect(driver.scopeGroup('User').getByRole('checkbox')).toHaveCount(1);
    await expect(driver.scopeGroup('PointOfSale').getByRole('checkbox')).toHaveCount(1);
    await expect(driver.scopeGroup('Role').getByRole('checkbox')).toHaveCount(1);
    await expect(driver.scopeGroup('Authenticator').getByRole('checkbox')).toHaveCount(1);
    await expect(driver.scopeGroup('ApiKey')).toHaveCount(0);
    await driver.dialogButton('Cancel').click();

    for (const [method, path] of [
      ['GET', '/authentication/refresh-token'],
      ['GET', '/Authentication/Refresh-Token'],
      ['GET', '/api-keys'],
      ['POST', '/api-keys'],
    ] as const) {
      const refused = await callApiAs(secret, method, path, method === 'POST' ? {} : undefined);
      expect(refused).toMatchObject({ status: 403, body: { code: 'API_KEY_FORBIDDEN' } });
    }
    const role = await scenario.accessRole({ name: 'Bar committee' });
    const pos = await callApiAs(secret, 'GET', `/points-of-sale/${anna.posId}`);
    expect(pos.status).toBe(200);
    const { revision } = pos.body as { revision: number };
    for (const [method, path, body] of [
      [
        'POST',
        '/users',
        { firstName: 'Eve', type: 'LOCAL_ADMIN', email: 'eve@sudosos.test', canGoIntoDebt: false, ofAge: true },
      ],
      ['PUT', `/rbac/roles/${role.id}`, { name: 'Bar' }],
      ['PUT', `/users/${anna.userId}/authenticators/pin`, { pin: '1234' }],
      [
        'PATCH',
        `/points-of-sale/${anna.posId}`,
        {
          name: anna.posName,
          revision,
          useAuthentication: true,
          containers: [],
          cashierRoleIds: [role.id],
        },
      ],
    ] as const) {
      expect((await callApiAs(secret, method, path, body)).status, `${method} ${path}`).toBe(403);
    }

    const notAllowed = await callApiAs(token, 'POST', '/api-keys', {
      name: 'Account maker',
      scopes: [{ entity: 'User', action: 'create', attributes: ['*'] }],
    });
    expect(notAllowed).toMatchObject({ status: 400, body: { code: 'SCOPE_NOT_ALLOWED' } });
  });

  test('S8: a key does not depend on the person who created it', async ({ page }) => {
    const sam = await arrangeSam('s8');
    const anna = await arrangeMember('s8-anna', 'Anna', 'de Vries');
    const role = await scenario.arrangeCustomRole({
      email: anna.email,
      roleName: 'Finance',
      permissions: [...API_KEY_ADMIN, 'get:all:Transfer:*'],
    });
    const key = await scenario.arrangeApiKey({
      name: 'Reporting',
      createdByEmail: anna.email,
      scopes: [READ_TRANSFERS],
    });
    expect(await statusOf(key.secret, '/transfers')).toBe(200);

    const samToken = (await loginMockViaApi(sam.id)).token;
    const unassigned = await callApiAs(samToken, 'DELETE', `/users/${anna.id}/roles/${role.role.id}`);
    expect(unassigned.status).toBe(204);
    expect((await callApiAs(samToken, 'DELETE', `/users/${anna.id}`)).status).toBe(204);
    expect(await statusOf(key.secret, '/transfers')).toBe(200);

    const { driver } = await openAs(page, sam.id);
    const row = driver.row('Reporting');
    await expect(row.getByText('Active', { exact: true })).toBeVisible();
    await expect(row.getByText('Get · Transfer')).toBeVisible();
    await expect(row.getByRole('link', { name: 'Anna de Vries' })).toBeVisible();
  });

  test('S9: the audit log names the key behind a change', async ({ page }) => {
    const sam = await arrangeSam('s9');
    const anna = await arrangeMember('s9-anna', 'Anna', 'de Vries');
    await scenario.arrangeCatalogOrgan({ name: 'BAC' });
    await scenario.arrangeVatGroup({ name: 'High', percentage: 21 });
    await scenario.arrangeProductCategory({ name: 'Soft drinks' });
    const { product } = await scenario.arrangeProduct({
      name: 'Cola',
      organName: 'BAC',
      priceCents: 100,
      vatName: 'High',
      categoryName: 'Soft drinks',
    });
    const key = await scenario.arrangeApiKey({
      name: 'Webshop sync',
      createdByEmail: sam.email,
      scopes: ['get:Product:*', 'update:Product:*', 'create:PaymentRequest:*'],
    });

    const cola = (await callApiAs(key.secret, 'GET', `/products/${product.id}`)).body as {
      name: string;
      alcoholPercentage: number;
      vat: { id: number };
      category: { id: number };
    };
    const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });
    const changed = await callApiAs(key.secret, 'PATCH', `/products/${product.id}`, {
      name: cola.name,
      alcoholPercentage: cola.alcoholPercentage,
      vat: cola.vat.id,
      category: cola.category.id,
      priceInclVat: euros(120),
    });
    expect(changed.status).toBe(200);
    const requested = await callApiAs(key.secret, 'POST', '/payment-requests', {
      forId: anna.id,
      amount: euros(500),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      description: 'Webshop order',
    });
    expect([200, 201]).toContain(requested.status);
    const paymentRequestId = (requested.body as { uuid: string }).uuid;

    await page.setViewportSize(DESKTOP);
    const driver = new BackofficeApiKeysDriver(page);
    const token = await driver.signIn(sam.id, '/backoffice/audit-log');
    const checkNames = async () => {
      await driver.open('/backoffice/audit-log');
      const entry = driver.main().getByTestId('audit-log-row').filter({ hasText: 'Updated product' });
      await expect(entry.getByText('Webshop sync', { exact: true })).toBeVisible();
      await expect(entry.getByText('Integration', { exact: true })).toBeVisible();
      await entry.getByRole('button', { name: 'Updated product' }).click();
      await expect(driver.main().getByText('€1.00 → €1.20')).toBeVisible();
      await expect(driver.button('All changes by this integration')).toBeVisible();

      await driver.open(`/backoffice/payment-requests/${paymentRequestId}`);
      await expect(driver.main().getByText('Webshop sync')).toBeVisible();
    };
    await checkNames();
    for (const action of ['product.update', 'payment_request.create']) {
      const entries = await auditEntries(token, `action=${action}`);
      expect(entries.filter(({ actor }) => actor?.id === key.id)).toHaveLength(1);
    }

    await driver.open('/backoffice/api-keys');
    await driver.choose('Webshop sync', 'Revoke');
    expect((await driver.submit('Revoke key', 'DELETE')).status()).toBe(204);
    await expect(driver.status('Webshop sync was revoked.')).toBeVisible();
    await checkNames();

    const account = await callApiAs(token, 'GET', `/users/${key.id}`);
    expect(account.body).toMatchObject({ firstName: 'Webshop sync', type: 'INTEGRATION', deleted: true });
  });

  test('S10: only permitted people see the API keys', async ({ page, browser }) => {
    const sam = await arrangeSam('s10');
    const reader = await arrangeMember('s10-reader', 'Ria', 'Reader');
    await scenario.arrangeCustomRole({
      email: reader.email,
      roleName: 'Key reader',
      permissions: ['get:all:ApiKey:*'],
    });
    const seller = await arrangeMember('s10-seller', 'Bram', 'Jansen');
    await scenario.arrangeOrganMember({ email: seller.email, organName: 'BAC' });
    await scenario.arrangeApiKey({
      name: 'Reporting',
      createdByEmail: sam.email,
      scopes: [READ_INVOICES, READ_TRANSFERS, 'get:Balance:*'],
    });

    await page.setViewportSize(DESKTOP);
    const driver = new BackofficeApiKeysDriver(page);
    await driver.signIn(reader.id, '/backoffice');
    const traffic = driver.recordApiTraffic();
    await driver.openFromSidebar();
    await expect(driver.row('Reporting').getByText('Sam Admin')).toBeVisible();
    await expect(driver.row('Reporting').getByRole('link')).toHaveCount(0);
    await expect(driver.main().getByRole('button', { name: 'New API key' })).toHaveCount(0);
    const menu = await driver.openMenuOf('Reporting');
    await expect(menu.getByRole('menuitem')).toHaveText(['View']);
    await driver.menuItem('View').click();
    for (const entity of ['Balance', 'Invoice', 'Transfer']) {
      await expect(driver.dialog('Reporting').getByText(entity, { exact: true })).toBeVisible();
    }
    traffic.stop();
    expect(traffic.responses.filter(({ status }) => status === 403)).toEqual([]);

    const sellerContext = await browser.newContext();
    try {
      const sellerDriver = new BackofficeApiKeysDriver(await sellerContext.newPage());
      const token = await sellerDriver.signIn(seller.id);
      await expect(sellerDriver.heading('Page not found', { level: 1 })).toBeVisible();
      await expect(sellerDriver.sidebarNav().getByRole('link', { name: 'API keys' })).toHaveCount(0);
      expect((await callApiAs(token, 'GET', '/api-keys')).status).toBe(403);
    } finally {
      await sellerContext.close();
    }
  });

  test('S11: a failed or outdated change is not applied silently', async ({ page, browser }) => {
    const sam = await arrangeSam('s11');
    const { user: nora } = await scenario.arrangeUser({
      email: 'ak-s11-nora@sudosos.test',
      firstName: 'Nora',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const key = await scenario.arrangeApiKey({
      name: 'Reporting',
      createdByEmail: sam.email,
      scopes: [READ_INVOICES],
    });
    const { driver } = await openAs(page, sam.id);
    await driver.choose('Reporting', 'Edit');

    const noraContext = await browser.newContext();
    try {
      const { driver: noraDriver } = await openAs(await noraContext.newPage(), nora.id);
      await noraDriver.choose('Reporting', 'Edit');
      expect(await statusOf(key.secret, '/invoices')).toBe(200);
      await noraDriver.scope('Get', 'Invoice').click();
      await noraDriver.scope('Get', 'Transfer').click();
      expect((await noraDriver.submit('Save changes', 'PATCH')).status()).toBe(200);
    } finally {
      await noraContext.close();
    }

    await expect(driver.scope('Get', 'Invoice')).toBeChecked();
    await driver.scope('Get', 'Balance').click();
    const outdated = await driver.submit('Save changes', 'PATCH');
    expect(outdated.status()).toBe(409);
    await expect(driver.dialog()).toContainText(
      'Someone else changed this key. Check the current values and save again.',
    );
    await expect(driver.scope('Get', 'Transfer')).toBeChecked();
    await expect(driver.scope('Get', 'Invoice')).not.toBeChecked();
    await expect(driver.scope('Get', 'Balance')).not.toBeChecked();
    await driver.scope('Get', 'Balance').click();
    expect((await driver.submit('Save changes', 'PATCH')).status()).toBe(200);
    await expect(driver.status(SAVED)).toBeVisible();
    const entities = (await scenario.inspectApiKey('Reporting'))?.scopes.map(({ entity }) => entity);
    expect(entities?.sort()).toEqual(['Balance', 'Transfer']);

    await driver.failNextCreate();
    const create = await driver.openCreate();
    await create.getByLabel('Name', { exact: true }).fill('Second key');
    await driver.chooseExpiry('6 months');
    await driver.scope('Get', 'Banner').click();
    expect((await driver.submit('Create key', 'POST')).status()).toBe(500);
    await expect(create.getByRole('alert')).toHaveText(
      'That did not save. Check your connection and try again.',
    );
    await expect(create.getByLabel('Name', { exact: true })).toHaveValue('Second key');
    await expect(create.getByRole('combobox', { name: 'Expires' })).toHaveText('6 months');
    await expect(driver.scope('Get', 'Banner')).toBeChecked();
    expect((await driver.submit('Create key', 'POST')).status()).toBe(201);
    await driver.copySecretAndFinish();
    await expect(driver.row('Second key')).toBeVisible();
  });

  test('S12: rolling a key replaces its secret at once', async ({ page }) => {
    const sam = await arrangeSam('s12');
    const key = await scenario.arrangeApiKey({
      name: 'Narrowcasting',
      createdByEmail: sam.email,
      scopes: ['get:Banner:*'],
      lastUsedDaysAgo: 0,
    });
    const before = await scenario.inspectApiKey('Narrowcasting');
    const { driver, token } = await openAs(page, sam.id);

    const dialog = await driver.choose('Narrowcasting', 'Roll');
    await expect(dialog).toContainText('Systems that use it have no access until they get the new key.');
    await expect(dialog).toContainText('It was last used on');
    await expect(dialog.getByRole('combobox', { name: 'Expires' })).toHaveText('Never');
    await driver.saveProofScreenshot('backoffice-api-keys-s12-roll.png', { fullPage: false });
    await driver.dialogButton('Cancel').click();
    expect(await statusOf(key.secret, '/banners')).toBe(200);

    await driver.choose('Narrowcasting', 'Roll');
    expect((await driver.submit('Roll key', 'POST')).status()).toBe(200);
    const secret = await driver.copySecretAndFinish();
    expect(secret).not.toBe(key.secret);
    const row = driver.row('Narrowcasting');
    await expect(row.getByText(`${key.prefix}…`)).toHaveCount(0);
    await expect(row.getByText(`${secret.slice(0, 14)}…`)).toBeVisible();
    await expect(row.getByText('Never used')).toBeVisible();
    const after = await scenario.inspectApiKey('Narrowcasting');
    expect(after).toMatchObject({
      scopes: before?.scopes,
      createdBy: before?.createdBy,
      createdAt: before?.createdAt,
      expiresOn: null,
    });

    expect(await statusOf(key.secret, '/banners')).toBe(401);
    expect(await statusOf(secret, '/banners')).toBe(200);
    expect(await statusOf(secret, '/invoices')).toBe(403);
    await driver.reload();
    await expect(row).toBeVisible();
    await expect(row.getByText('Never used')).toHaveCount(0);
    const rolls = await auditEntries(token, 'action=api_key.roll');
    expect(rolls).toHaveLength(1);
    expect(JSON.stringify(rolls)).not.toContain(secret);

    await driver.loseNextRollAnswer();
    await driver.choose('Narrowcasting', 'Roll');
    await driver.dialogButton('Roll key').click();
    await expect(driver.dialog().getByRole('alert')).toHaveText(
      'We could not confirm the new key. Roll it again to get a working one.',
    );
    expect(await statusOf(secret, '/banners')).toBe(401);
    expect((await driver.submit('Roll key', 'POST')).status()).toBe(200);
    expect(await statusOf(await driver.copySecretAndFinish(), '/banners')).toBe(200);
  });

  test('S13: a key sells only where it is a cashier', async ({ page }) => {
    const sam = await arrangeSam('s13');
    const anna = await arrangeMember('s13-anna', 'Anna', 'de Vries');
    await scenario.arrangeCatalogOrgan({ name: 'BAC' });
    await scenario.arrangeVatGroup({ name: 'High', percentage: 21 });
    await scenario.arrangeProductCategory({ name: 'Soft drinks' });
    const { product } = await scenario.arrangeProduct({
      name: 'Cola',
      organName: 'BAC',
      priceCents: 100,
      vatName: 'High',
      categoryName: 'Soft drinks',
    });
    const { container } = await scenario.arrangeContainer({
      name: 'Webshop drinks',
      organName: 'BAC',
      productIds: [product.id],
    });
    const role = await scenario.accessRole({ name: 'Webshop cashier' });
    const till = { organName: 'BAC', containerIds: [container.id], cashierRoleNames: ['Webshop cashier'] };
    const { pos: staffed } = await scenario.arrangePos({ ...till, name: 'Webshop' });
    const { pos: selfService } = await scenario.arrangePos({
      ...till,
      name: 'Fridge',
      useAuthentication: true,
    });
    const { driver, token } = await openAs(page, sam.id);
    await callApiAs(token, 'POST', '/transfers', {
      toId: anna.id,
      amount: { amount: 1000, currency: 'EUR', precision: 2 },
      description: 'Balance',
    });

    await driver.openCreate();
    await driver.field('Name').fill('Webshop');
    await expect(driver.scopeGroup('Transaction')).toContainText(
      'Only works at staffed tills where the account of the key has a cashier role.',
    );
    await driver.scope('Create', 'Transaction').check();
    await driver.submit('Create key', 'POST');
    const secret = await driver.copySecretAndFinish();
    const id = (await scenario.inspectApiKey('Webshop'))?.id ?? 0;

    const total = { amount: 100, currency: 'EUR', precision: 2 };
    const sell = (posId: number, createdBy = id) =>
      callApiAs(secret, 'POST', '/transactions', {
        from: anna.id,
        createdBy,
        pointOfSale: { id: posId, revision: 1 },
        totalPriceInclVat: total,
        subTransactions: [
          {
            to: staffed.ownerId,
            container: { id: container.id, revision: 1 },
            totalPriceInclVat: total,
            subTransactionRows: [
              { product: { id: product.id, revision: 1 }, amount: 1, totalPriceInclVat: total },
            ],
          },
        ],
      });

    expect(await sell(staffed.id)).toMatchObject({ status: 403, body: { code: 'NOT_POS_CASHIER' } });
    expect((await callApiAs(token, 'POST', `/users/${id}/roles`, { roleId: role.id })).status).toBeLessThan(300);
    expect(await sell(staffed.id)).toMatchObject({
      status: 201,
      body: { from: { id: anna.id }, createdBy: { id, firstName: 'Webshop', type: 'INTEGRATION' } },
    });
    expect((await callApiAs(token, 'GET', `/balances/${anna.id}`)).body).toMatchObject({
      amount: { amount: 900 },
    });

    expect(await sell(staffed.id, sam.id)).toMatchObject({ status: 403 });
    expect(await sell(selfService.id)).toMatchObject({
      status: 403,
      body: { code: 'POS_REQUIRES_AUTHENTICATION' },
    });

    await callApiAs(token, 'PATCH', `/users/${id}`, { active: false });
    await driver.reload();
    await expect(driver.row('Webshop').getByText('Account inactive')).toBeVisible();
    expect(await sell(staffed.id)).toMatchObject({ status: 401 });
  });
});
