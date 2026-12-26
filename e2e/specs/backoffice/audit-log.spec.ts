import { expect, test } from '@playwright/test';
import { BackofficeAuditLogDriver } from '../../drivers/backoffice-audit-log-driver';
import { requestWithToken, scenario, type AuditEntryInput } from '../../fixtures/scenario';

const DESKTOP = { width: 1280, height: 800 };
const MARCH = { since: '2025-03-01', until: '2025-03-31' };
const MARCH_QUERY = `?since=${MARCH.since}&until=${MARCH.until}`;
const MARCH_START = '2025-02-28T23:00:00.000Z';
const APRIL_START = '2025-03-31T22:00:00.000Z';
const READER_PERMISSIONS = ['get:all:AuditLog:*', 'get:all:User:*', 'get:all:Product:*'];

function euros(cents: number) {
  return { amount: cents, currency: 'EUR', precision: 2 };
}

function march(day: number, time = '12:00'): string {
  return `2025-03-${String(day).padStart(2, '0')}T${time}:00.000Z`;
}

async function arrangeReader(key: string, permissions: readonly string[] = READER_PERMISSIONS) {
  const { user } = await scenario.arrangeUser({
    email: `al-${key}@sudosos.test`,
    firstName: 'Ria',
    lastName: 'Reader',
    type: 'MEMBER',
  });
  await scenario.arrangeCustomRole({ email: user.email, roleName: `Audit log ${key}`, permissions });
  return user;
}

async function arrangePerson(key: string, firstName: string, lastName: string) {
  const { user } = await scenario.arrangeUser({
    email: `al-${key}@sudosos.test`,
    firstName,
    lastName,
    type: 'MEMBER',
  });
  return user;
}

async function arrangeCola(): Promise<number> {
  await scenario.arrangeCatalogOrgan({ name: 'BAC' });
  await scenario.arrangeVatGroup({ name: 'High', percentage: 21 });
  await scenario.arrangeProductCategory({ name: 'Soft drinks' });
  const { product } = await scenario.arrangeProduct({
    name: 'Cola',
    organName: 'BAC',
    priceCents: 120,
    vatName: 'High',
    categoryName: 'Soft drinks',
  });
  return product.id;
}

function thirtyEntries(janId: number, pietId: number, colaId: number): AuditEntryInput[] {
  const containers = Array.from({ length: 28 }, (_, index): AuditEntryInput => ({
    actorId: index % 2 === 0 ? janId : pietId,
    action: 'container.update',
    entityType: 'Container',
    entityId: index + 1,
    changes: { name: { before: `Fridge ${index + 1}`, after: `Bar fridge ${index + 1}` } },
    at: march(index + 1, '09:00'),
  }));
  return [
    ...containers,
    {
      actorId: janId,
      action: 'product.create',
      entityType: 'Product',
      entityId: colaId,
      changes: { name: 'Cola', priceInclVat: euros(100) },
      at: march(2, '08:00'),
    },
    {
      actorId: pietId,
      action: 'product.update',
      entityType: 'Product',
      entityId: colaId,
      changes: {
        revision: { before: 1, after: 2 },
        priceInclVat: { before: euros(100), after: euros(120) },
      },
      at: march(3, '13:30'),
    },
  ];
}

async function marchCount(token: string): Promise<number> {
  const response = await requestWithToken(
    `/audit-logs?fromDate=${MARCH_START}&tillDate=${APRIL_START}&take=1`,
    token,
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { _pagination: { count: number } })._pagination.count;
}

test.describe('backoffice/audit-log', () => {
  test.setTimeout(120_000);

  test.beforeEach(async () => {
    await scenario.reset();
  });

  test('S1: The log shows who changed a price', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const reader = await arrangeReader('s1-reader');
    const jan = await arrangePerson('s1-jan', 'Jan', 'Jansen');
    const piet = await arrangePerson('s1-piet', 'Piet', 'Pietersen');
    const colaId = await arrangeCola();
    await scenario.arrangeAuditEntries(thirtyEntries(jan.id, piet.id, colaId));

    const driver = new BackofficeAuditLogDriver(page);
    const token = await driver.signInMock(reader.id, '/backoffice');
    const traffic = driver.recordApiTraffic();
    const log = driver.recordQueries('/audit-logs');
    await driver.sidebarNav().getByRole('link', { name: 'Audit log', exact: true }).click();
    await expect(driver.heading('Audit log', { level: 1 })).toBeVisible();
    await driver.selectPeriod(MARCH.since, MARCH.until);
    await expect(driver.entryCount(30)).toBeVisible();
    await expect(driver.rows()).toHaveCount(20);
    expect(log.queries.at(-1)!.get('fromDate')).toBe(MARCH_START);
    expect(log.queries.at(-1)!.get('tillDate')).toBe(APRIL_START);

    await driver.button('Go to page 2').click();
    await expect(driver.rows()).toHaveCount(10);
    await expect(driver.row('Updated product')).toContainText('Piet Pietersen');

    await driver.chooseInMenu('Kinds', ['Product']);
    await expect(driver.rows()).toHaveCount(2);
    expect(log.queries.at(-1)!.getAll('entityType')).toEqual(['Product']);
    expect(driver.searchParams()).toEqual({ ...MARCH, kind: 'Product' });

    const change = driver.row('Updated product');
    await expect(change.locator('time').first()).toHaveAttribute('datetime', march(3, '13:30'));
    await expect(change.locator('time').first()).toHaveText('Mar 3, 2025, 2:30 PM');
    const details = await driver.openEntry(change);
    await expect(details).toContainText('€1.00 → €1.20');
    await driver.saveProofScreenshot('backoffice-audit-log-s1-light.png');
    await driver.setColorMode('dark');
    await driver.saveProofScreenshot('backoffice-audit-log-s1-dark.png');
    await driver.setColorMode('light');
    await page.setViewportSize({ width: 768, height: 900 });
    expect(await driver.hasHorizontalOverflow()).toBe(false);
    await driver.saveProofScreenshot('backoffice-audit-log-s1-tablet.png');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await driver.hasHorizontalOverflow()).toBe(false);
    await driver.saveProofScreenshot('backoffice-audit-log-s1-phone.png');
    await page.setViewportSize(DESKTOP);

    const filtered = driver.searchParams();
    await details.getByRole('button', { name: 'All changes to this object' }).click();
    await expect(driver.numberFilter()).toHaveValue(String(colaId));
    await expect(driver.row('Updated product')).toBeVisible();
    const objectView = { kind: 'Product', id: String(colaId) };
    expect(driver.searchParams()).toEqual(objectView);
    expect(log.queries.at(-1)!.get('entityId')).toBe(String(colaId));
    expect(log.queries.at(-1)!.get('fromDate')).toBeNull();
    const times = await driver.rows().locator('td:first-child time').evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('datetime')),
    );
    expect(times).toEqual([...times].sort().reverse());
    expect(times.slice(-2)).toEqual([march(3, '13:30'), march(2, '08:00')]);

    await page.reload();
    await expect(driver.numberFilter()).toHaveValue(String(colaId));
    await expect(driver.row('Updated product')).toBeVisible();
    expect(driver.searchParams()).toEqual(objectView);

    await page.goBack();
    await expect(driver.rows()).toHaveCount(2);
    expect(driver.searchParams()).toEqual(filtered);
    await expect(driver.main().getByText('€1.00 → €1.20')).toBeVisible();

    await driver.row('Updated product').getByRole('link', { name: `Product #${colaId}` }).click();
    await expect(driver.heading('Cola', { level: 1 })).toBeVisible();

    traffic.stop();
    log.stop();
    expect(traffic.requests.filter((request) => !request.startsWith('GET '))).toEqual([]);
    expect(await marchCount(token)).toBe(30);
  });

  test('S2: The log shows what one person did', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const reader = await arrangeReader('s2-reader');
    const jan = await arrangePerson('s2-jan', 'Jan', 'Jansen');
    const piet = await arrangePerson('s2-piet', 'Piet', 'Pietersen');
    const colaId = await arrangeCola();
    await scenario.arrangeAuditEntries(thirtyEntries(jan.id, piet.id, colaId));
    await scenario.updateUser({ email: jan.email, lastName: 'de Vries' });
    await scenario.deleteUser(piet.email);

    const driver = new BackofficeAuditLogDriver(page);
    const token = await driver.signInMock(reader.id, `/backoffice/audit-log${MARCH_QUERY}`);
    await expect(driver.rows()).toHaveCount(20);
    const people = driver.recordQueries('/users');
    const log = driver.recordQueries('/audit-logs');

    await driver.choosePerson('Pietersen', /^Piet Pietersen.*Closed account$/);
    await expect(driver.rows()).toHaveCount(15);
    await expect(driver.row('Piet Pietersen')).toHaveCount(15);
    expect(people.queries.map((query) => query.get('deleted')).sort()).toEqual(['false', 'true']);
    expect(log.queries.at(-1)!.get('actorId')).toBe(String(piet.id));
    await driver.saveProofScreenshot('backoffice-audit-log-s2-person.png');

    await driver.choosePerson('de Vries', /^Jan de Vries/);
    await expect(driver.row('Jan Jansen')).toHaveCount(15);
    await expect(driver.rows()).toHaveCount(15);
    expect(log.queries.at(-1)!.get('actorId')).toBe(String(jan.id));
    await expect(driver.personFilter()).toHaveValue('Jan de Vries');

    await driver.rows().first().getByRole('link', { name: 'Jan Jansen' }).click();
    await expect(page).toHaveURL(new RegExp(`/backoffice/users/${jan.id}$`));
    await expect(driver.heading(/Jan de Vries/, { level: 1 })).toBeVisible();
    people.stop();
    log.stop();
    expect(await marchCount(token)).toBe(30);
  });

  test('S3: Filters narrow down a busy log', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const reader = await arrangeReader('s3-reader');
    const jan = await arrangePerson('s3-jan', 'Jan', 'Jansen');
    const colaId = await arrangeCola();
    const { pos } = await scenario.arrangePos({ name: 'Bar', organName: 'BAC' });
    const till = await scenario.arrangeTillToken({ posId: pos.id });
    const payments = Array.from({ length: 20 }, (_, index): AuditEntryInput[] => [
      {
        actorId: till.posUserId,
        action: 'terminal_payment.create',
        entityType: 'TerminalPayment',
        entityId: index + 1,
        changes: { pointOfSaleId: pos.id, amount: euros(150) },
        at: march(10, `18:${String(index).padStart(2, '0')}`),
      },
      {
        actorId: till.posUserId,
        action: 'terminal_payment.start',
        entityType: 'TerminalPayment',
        entityId: index + 1,
        changes: { stripeTerminalId: 'tmr_bar' },
        at: march(10, `19:${String(index).padStart(2, '0')}`),
      },
    ]).flat();
    await scenario.arrangeAuditEntries([
      ...payments,
      {
        actorId: jan.id,
        action: 'role.assign',
        entityType: 'Role',
        entityId: 3,
        changes: { userId: reader.id },
        at: march(5),
      },
      {
        systemActor: 'GEWISDB_SYNC',
        action: 'user.update',
        entityType: 'User',
        entityId: jan.id,
        changes: { active: { before: true, after: false } },
        at: march(12),
      },
      {
        systemActor: 'STRIPE',
        action: 'payment_request.settle_refused',
        entityType: 'PaymentRequest',
        entityId: '3f2b8c1e-9a4d-4c2b-8f6e-1a2b3c4d5e6f',
        changes: {
          forId: jan.id,
          amount: euros(1500),
          status: 'CANCELLED',
          stripeId: 'pi_audit_log',
          reason: 'already_closed',
        },
        at: march(14),
      },
      {
        removedAccount: 'Klaas Klaassen',
        action: 'product.update',
        entityType: 'Product',
        entityId: colaId,
        changes: { name: { before: 'Coke', after: 'Cola' } },
        at: march(8),
      },
    ]);

    const driver = new BackofficeAuditLogDriver(page);
    const token = await driver.signInMock(reader.id, `/backoffice/audit-log${MARCH_QUERY}`);
    await expect(driver.entryCount(44)).toBeVisible();
    const log = driver.recordQueries('/audit-logs');

    await driver.chooseInMenu('Kinds', ['Select all', 'Terminal payment']);
    await expect(driver.rows()).toHaveCount(4);
    await expect(driver.menuTrigger('Kinds')).toContainText('25 kinds');
    const kinds = log.queries.at(-1)!.getAll('entityType');
    expect(kinds).toHaveLength(25);
    expect(kinds).toContain('Task');
    expect(kinds).not.toContain('TerminalPayment');
    expect(log.queries.at(-1)!.get('automated')).toBeNull();

    await driver.chooseChangedBy('People');
    await expect(driver.rows()).toHaveCount(2);
    await expect(driver.row('Jan Jansen')).toContainText('Gave role to account');
    await expect(driver.row('Klaas Klaassen')).toContainText('Removed account');
    await expect(driver.link('Klaas Klaassen')).toHaveCount(0);
    expect(log.queries.at(-1)!.get('automated')).toBe('false');

    await driver.chooseChangedBy('Automatic');
    await expect(driver.rows()).toHaveCount(2);
    await expect(driver.row('GEWISDB sync')).toContainText('Automatic');
    await expect(driver.row('Stripe')).toContainText('Automatic');
    expect(log.queries.at(-1)!.get('automated')).toBe('true');
    const refused = await driver.openEntry(driver.row('Payment received but not credited'));
    await expect(refused).toContainText('The request was already closed');
    await expect(refused).toContainText('€15.00');
    await expect(refused.getByRole('button', { name: 'All changes by this person' })).toHaveCount(0);
    await driver.saveProofScreenshot('backoffice-audit-log-s3-automatic.png');

    const filtered = driver.searchParams();
    await page.reload();
    await expect(driver.rows()).toHaveCount(2);
    expect(driver.searchParams()).toEqual(filtered);
    await expect(driver.changedBy()).toHaveText('Automatic');

    await driver.button('Clear filters').click();
    await expect(driver.changedBy()).toHaveText('Everyone');
    await expect(driver.rows()).toHaveCount(20);
    expect(driver.searchParams()).toEqual({});
    expect([...log.queries.at(-1)!.keys()].sort()).toEqual(['skip', 'take']);
    const times = await driver.rows().locator('td:first-child time').evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('datetime')),
    );
    expect(times).toEqual([...times].sort().reverse());
    expect(times[0]! > APRIL_START).toBe(true);
    log.stop();
    expect(await marchCount(token)).toBe(44);
  });

  test('S4: Every kind of entry is readable', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const reader = await arrangeReader('s4-reader');
    const jan = await arrangePerson('s4-jan', 'Jan', 'Jansen');
    await scenario.arrangeCatalogOrgan({ name: 'BAC' });
    const { pos } = await scenario.arrangePos({ name: 'Bar', organName: 'BAC' });
    const till = await scenario.arrangeTillToken({ posId: pos.id });
    await scenario.arrangeAuditEntries([
      {
        actorId: jan.id,
        action: 'user.update',
        entityType: 'User',
        entityId: jan.id,
        changes: { email: { changed: true } },
        at: march(1),
      },
      {
        actorId: jan.id,
        action: 'payment_request.cancel',
        entityType: 'PaymentRequest',
        entityId: '3f2b8c1e-9a4d-4c2b-8f6e-1a2b3c4d5e6f',
        at: march(2),
      },
      {
        actorId: jan.id,
        action: 'invoice.update',
        entityType: 'Invoice',
        entityId: 8,
        changes: {
          street: { before: 'Groene Loper 3', after: 'Den Dolech 2' },
          attention: { before: null, after: 'Finance' },
        },
        at: march(3),
      },
      {
        actorId: jan.id,
        action: 'role.add_permissions',
        entityType: 'Role',
        entityId: 5,
        changes: {
          permissions: [
            { entity: 'Product', action: 'get', relation: 'all', attributes: ['*'] },
            { entity: 'User', action: 'update', relation: 'own', attributes: ['nickname'] },
          ],
        },
        at: march(4),
      },
      {
        actorId: till.posUserId,
        action: 'terminal_payment.create',
        entityType: 'TerminalPayment',
        entityId: 6,
        changes: { fromId: null, pointOfSaleId: pos.id, amount: euros(250) },
        at: march(5),
      },
    ]);

    const driver = new BackofficeAuditLogDriver(page);
    const token = await driver.signInMock(reader.id, `/backoffice/audit-log${MARCH_QUERY}`);
    await expect(driver.rows()).toHaveCount(5);

    const account = await driver.openEntry(driver.row('Updated account'));
    await expect(account).toContainText('Email address');
    await expect(account).toContainText('Changed');
    await expect(account).not.toContainText('@');

    const request = await driver.openEntry(driver.row('Cancelled payment request'));
    await expect(request).toContainText('No details recorded');

    const invoice = await driver.openEntry(driver.row('Updated invoice'));
    await expect(invoice).toContainText('Groene Loper 3 → Den Dolech 2');
    await expect(invoice).toContainText('None → Finance');

    const role = await driver.openEntry(driver.row('Added permissions to role'));
    await expect(role).toContainText('Resource: Product');
    await expect(role).toContainText('Fields: All fields');
    await expect(role).toContainText('Resource: User');

    const payment = driver.row('Created terminal payment');
    await expect(payment).toContainText('Point of Sale');
    await expect(payment.getByRole('link')).toHaveCount(0);
    await expect(await driver.openEntry(payment)).toContainText('€2.50');
    await driver.saveProofScreenshot('backoffice-audit-log-s4-entries.png');
    expect(await marchCount(token)).toBe(5);
  });

  test('S5: Only permitted people see the log', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const reader = await arrangeReader('s5-reader', ['get:all:AuditLog:*']);
    const other = await arrangeReader('s5-other', ['get:all:Transfer:*']);
    const jan = await arrangePerson('s5-jan', 'Jan', 'Jansen');
    await scenario.arrangeAuditEntries([
      {
        actorId: jan.id,
        action: 'product.update',
        entityType: 'Product',
        entityId: 1,
        changes: { name: { before: 'Coke', after: 'Cola' } },
        at: march(1),
      },
    ]);

    const driver = new BackofficeAuditLogDriver(page);
    const traffic = driver.recordApiTraffic();
    const readerToken = await driver.signInMock(reader.id, `/backoffice/audit-log${MARCH_QUERY}`);
    await expect(driver.rows()).toHaveCount(1);
    await expect(driver.personFilter()).toHaveCount(0);
    await expect(driver.rows().getByRole('link')).toHaveCount(0);
    const details = await driver.openEntry(driver.row('Jan Jansen'));
    const log = driver.recordQueries('/audit-logs');
    await details.getByRole('button', { name: 'All changes by this person' }).click();
    await expect(page.getByTestId('audit-log-person')).toHaveText('Jan Jansen');
    await expect.poll(() => log.queries.at(-1)?.get('actorId')).toBe(String(jan.id));
    await expect(driver.row('Updated product')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-audit-log-s5-reader.png');
    await page.reload();
    await expect(page.getByTestId('audit-log-person')).toHaveText(`Account ${jan.id}`);
    log.stop();

    await scenario.setMaintenance(true);
    try {
      expect((await requestWithToken('/audit-logs', readerToken)).status).toBe(503);
      await page.reload();
      await expect(page.getByText(/SudoSOS is in maintenance/)).toBeVisible();
      await expect(driver.rows()).toHaveCount(0);
    } finally {
      await scenario.setMaintenance(false);
    }

    const otherToken = await driver.signInMock(other.id, '/backoffice');
    await expect(driver.sidebarNav().getByRole('link', { name: 'Transactions & transfers' })).toBeVisible();
    await expect(driver.sidebarNav().getByRole('link', { name: 'Audit log' })).toHaveCount(0);
    await driver.open('/backoffice/audit-log');
    await expect(driver.main().getByText('No access to the audit log')).toBeVisible();
    traffic.stop();
    expect(traffic.responses.filter((response) => response.status === 403)).toEqual([]);
    expect((await requestWithToken('/audit-logs', otherToken)).status).toBe(403);
  });
});
