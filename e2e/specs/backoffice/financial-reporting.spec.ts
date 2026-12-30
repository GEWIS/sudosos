import { expect, test, type Page } from '@playwright/test';
import { BackofficeFinancialReportingDriver } from '../../drivers/backoffice-financial-reporting-driver';
import {
  loginMockViaApi,
  requestWithToken,
  scenario,
} from '../../fixtures/scenario';

const OCTOBER_OPENING = '2024-09-30T22:00:00.000Z';
const OCTOBER_CLOSING = '2024-10-31T23:00:00.000Z';
const OCTOBER_FROM = '2024-09-30T22:00:00.001Z';
const OCTOBER_TILL = '2024-10-31T23:00:00.001Z';
const BAC_PM_PERMISSIONS = [
  'get:all:Balance:*',
  'get:all:Transfer:*',
  'get:all:User:*',
  'get:all:Product:*',
  'create:all:VatGroup:*',
  'update:all:VatGroup:*',
];

test.describe('backoffice/financial-reporting', () => {
  test.beforeEach(async ({ page }) => {
    await scenario.reset();
    await page.setViewportSize({ width: 1280, height: 800 });
  });
  test.setTimeout(120_000);

  async function arrangeMember(key: string, permissions: readonly string[]): Promise<number> {
    const { user } = await scenario.arrangeUser({
      email: `fr-${key}@sudosos.test`,
      firstName: key,
      lastName: 'Scenario',
      type: 'MEMBER',
    });
    if (permissions.length > 0) {
      await scenario.arrangeCustomRole({ email: user.email, roleName: `fr-${key}`, permissions });
    }
    return user.id;
  }

  async function openAsBacPm(page: Page): Promise<BackofficeFinancialReportingDriver> {
    const driver = new BackofficeFinancialReportingDriver(page);
    await driver.signInMock(await arrangeMember('BacPm', BAC_PM_PERMISSIONS));
    await expect(driver.heading('Financial overview', { level: 1 })).toBeVisible();
    return driver;
  }

  test('S1: the categories explain the change in balance', async ({ page }) => {
    const { balances } = await scenario.arrangeOctober();
    expect(balances).toEqual({
      BAC: 0,
      Cie: 0,
      Partner: 0,
      Anna: 5750,
      Bram: 1500,
      Frank: -2700,
      Gijs: 0,
      Carla: 0,
      Dirk: 1225,
      Hanna: 0,
      Eva: 2000,
    });
    const driver = await openAsBacPm(page);
    await driver.expectExplained();

    await driver.choose('Fiscal year', '2024/2025');
    await expect(driver.heading('Fiscal year 2024/2025')).toBeVisible();
    await driver.expectExplained();
    await expect(driver.opening()).toContainText('€0.00');
    await expect(driver.closing()).toContainText('€77.75');

    const requests = driver.recordRequests();
    await driver.choose('Month', 'October 2024');
    await expect(driver.heading('October 2024')).toBeVisible();
    await driver.expectExplained();
    await expect(driver.opening()).toContainText('€65.00');
    await driver.expectRow('stripe', ['€111.00', '', '€111.00']);
    await driver.expectRow('sellerPayouts', ['', '€101.00', '-€101.00']);
    await driver.expectRow('invoices', ['€40.00', '€0.00', '€40.00']);
    await driver.expectRow('fines', ['€3.00', '€5.00', '-€2.00']);
    await driver.expectRow('inactiveCosts', ['', '€0.00', '€0.00']);
    await driver.expectRow('writeOffs', ['€7.50', '', '€7.50']);
    await driver.expectRow('payoutRequests', ['', '€42.75', '-€42.75']);
    await driver.expectRow('manual', ['€5.00', '€0.00', '€5.00']);
    await driver.expectRow('reversals', ['€0.00', '€5.00', '-€5.00']);
    await driver.expectRow('total', ['€166.50', '€153.75', '€12.75']);
    await expect(driver.closing()).toContainText('€77.75');

    const money = requests.filter(({ path }) => /^\/(transfers|balances)/.test(path));
    expect(money.map(({ path }) => path).sort()).toEqual([
      '/balances/summary',
      '/balances/summary',
      '/transfers/summary',
    ]);
    const summary = money.find(({ path }) => path === '/transfers/summary')!.searchParams;
    expect([summary.get('fromDate'), summary.get('tillDate')]).toEqual([OCTOBER_FROM, OCTOBER_TILL]);
    const balanceRequests = money.filter(({ path }) => path === '/balances/summary');
    expect(balanceRequests.map(({ searchParams }) => searchParams.get('date')).sort()).toEqual([
      OCTOBER_OPENING,
      OCTOBER_CLOSING,
    ]);
    expect(balanceRequests.every(({ searchParams }) => searchParams.get('includeDeleted') === 'true')).toBe(true);

    await driver.button('Stripe payments').click();
    await expect(driver.detail('Payment requests')).toContainText('€55.00');
    await driver.saveProofScreenshot('backoffice-financial-reporting-s1-light.png');
    await driver.setColorMode('dark');
    await driver.saveProofScreenshot('backoffice-financial-reporting-s1-dark.png');
    await driver.setColorMode('light');
    for (const [name, width, height] of [
      ['tablet', 768, 900],
      ['phone', 390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      expect(await driver.hasHorizontalOverflow()).toBe(false);
      await driver.saveProofScreenshot(`backoffice-financial-reporting-s1-${name}.png`);
    }

    await page.reload();
    await expect(driver.heading('October 2024')).toBeVisible();
    await driver.expectExplained();
    await page.goBack();
    await expect(driver.heading('Fiscal year 2024/2025')).toBeVisible();
    expect((await scenario.verifyBalances()).ok).toBe(true);
  });

  test('S2: a category opens the transfers that add up to it', async ({ page }) => {
    await scenario.arrangeOctober();
    const driver = new BackofficeFinancialReportingDriver(page);
    const requests = driver.recordRequests();
    await driver.signInMock(await arrangeMember('BacPm', BAC_PM_PERMISSIONS));
    await driver.expectExplained();
    const snapshot = requests.find(({ path }) => path === '/transfers/summary')!.searchParams;
    await driver.link('Seller payouts').click();
    await expect(page.getByTestId('transfers-exact-period')).toBeVisible();
    const payouts = requests.find(({ path }) => path === '/transfers')!.searchParams;
    expect(payouts.get('fromDate')).toBe(snapshot.get('fromDate'));
    expect(payouts.get('tillDate')).toBe(snapshot.get('tillDate'));
    await driver.backToOverview().click();

    await driver.openOctober();
    await driver.button('Stripe payments').click();
    await expect(driver.detail('Top-ups')).toContainText('€50.00');

    await driver.link('Top-ups').click();
    await expect(driver.transfersSummary()).toContainText('€50.00');
    const rows = page.getByRole('row').filter({ hasText: 'October' });
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'Anna October' })).toContainText('€30.00');
    await expect(rows.filter({ hasText: 'Eva October' })).toContainText('€20.00');
    const list = requests.find(
      ({ path, searchParams }) => path === '/transfers' && searchParams.get('category') === 'deposit',
    )!.searchParams;
    expect(Object.fromEntries(list)).toMatchObject({
      category: 'deposit',
      fromDate: OCTOBER_FROM,
      tillDate: OCTOBER_TILL,
    });

    await driver.backToOverview().click();
    await expect(driver.heading('October 2024')).toBeVisible();
    await expect(driver.detail('Top-ups')).toBeVisible();
    await driver.link('Seller payouts').click();
    await expect(driver.transfersSummary()).toContainText('€101.00');
    await expect(page.getByRole('row').filter({ hasText: 'Seller payouts' })).toHaveCount(2);
  });

  test('S3: a Stripe period explains payouts that arrive later', async ({ page }) => {
    await scenario.arrangeOctober();
    const driver = await openAsBacPm(page);
    await driver.openOctober();
    await driver.button('Stripe period').click();
    const first = driver.paymentList('First payment');
    const last = driver.paymentList('Last payment');
    await expect(first.getByRole('radio', { name: /^Anna October, €30\.00/ })).toBeChecked();
    await expect(last.getByRole('radio', { name: /^Eva October, €20\.00/ })).toBeChecked();
    await first.getByRole('radio', { name: /^Bram October, €15\.00/ }).check();
    await last.getByRole('radio', { name: /^Dirk October, €12\.25/ }).check();
    await expect(last.getByText(/fulfilled externally/)).toHaveCount(1);
    await expect(driver.stripeTotal()).toContainText('€106.00');
    await expect(driver.stripeTotal()).toContainText('5 payments');
    await page.mouse.move(0, 0);
    await driver.saveProofScreenshot('backoffice-financial-reporting-s3-dialog.png', {
      expandViewport: false,
      fullPage: false,
    });

    const requests = driver.recordRequests();
    await driver.button('Apply').click();
    await driver.expectRow('stripe', ['€106.00', '', '€106.00']);
    await driver.expectExplained();
    await driver.expectRow('invoices', ['€40.00', '€0.00', '€40.00']);
    await driver.expectRow('total', ['€161.50', '€153.75', '€7.75']);
    for (const amount of ['€65.00', '-€15.00', '€50.00']) {
      await expect(driver.opening()).toContainText(amount);
    }
    for (const amount of ['€77.75', '-€20.00', '€57.75']) {
      await expect(driver.closing()).toContainText(amount);
    }
    await expect(driver.closing()).toContainText('Balance in the bookkeeping');
    const windows = requests
      .filter(({ path }) => path === '/transfers/aggregate')
      .map(({ searchParams }) => `${searchParams.get('fromDate')} ${searchParams.get('tillDate')}`);
    expect([...new Set(windows)].sort()).toEqual([
      `2024-09-30T09:59:59.999Z ${OCTOBER_FROM}`,
      `2024-09-30T09:59:59.999Z 2024-10-22T10:00:01.000Z`,
      `2024-10-22T10:00:01.000Z ${OCTOBER_TILL}`,
    ]);
    await driver.saveProofScreenshot('backoffice-financial-reporting-s3-result.png');

    await page.reload();
    await driver.expectExplained();
    await expect(driver.closing()).toContainText('€57.75');
    await driver.button('Stripe payments').click();
    await driver.link('Top-ups').click();
    await expect(driver.transfersSummary()).toContainText('€45.00');
    await driver.backToOverview().click();

    await driver.button('Stripe period').click();
    await driver.button('Same as period').click();
    await driver.expectRow('stripe', ['€111.00', '', '€111.00']);
    await expect(driver.closing()).not.toContainText('Balance in the bookkeeping');
    await expect(driver.closing()).toContainText('€77.75');
  });

  test('S4: seller payouts are split per organ and belong to the month they cover', async ({ page }) => {
    await scenario.arrangeOctober();
    await scenario.deleteUser('october-cie@sudosos.test');
    const driver = await openAsBacPm(page);
    await driver.openOctober();
    await driver.button('Show Seller payouts in detail').click();
    await expect(driver.detail('BAC')).toContainText('€97.00');
    await expect(driver.detail('Cie')).toContainText('€4.00');

    await driver.choose('Month', 'November 2024');
    await driver.expectExplained();
    await expect(driver.opening()).toContainText('€77.75');
    await driver.expectRow('sellerPayouts', ['', '€0.00', '€0.00']);
    await expect(driver.overview()).toContainText('No seller payouts in this period');
  });

  test("S5: closing an account does not change last month's balance", async ({ page }) => {
    await scenario.arrangeOctober({ bramLeaves: true });
    const driver = await openAsBacPm(page);
    await driver.openOctober();
    await expect(driver.closing()).toContainText('€77.75');

    const { token } = await loginMockViaApi(await arrangeMember('Checker', BAC_PM_PERMISSIONS));
    const withoutClosed = await requestWithToken(
      `/balances/summary?date=${encodeURIComponent(OCTOBER_CLOSING)}`,
      token,
    );
    const { totalPositive, totalNegative } = (await withoutClosed.json()) as Record<
      'totalPositive' | 'totalNegative',
      { amount: number }
    >;
    expect(totalPositive.amount + totalNegative.amount).toBe(6275);
  });

  test('S6: the BAC PM manages VAT groups', async ({ page }) => {
    const { vatGroup: high } = await scenario.arrangeVatGroup({ name: 'High 21%', percentage: 21 });
    const { vatGroup: reports } = await scenario.arrangeVatGroup({ name: 'Reports 21%', percentage: 21 });
    await scenario.arrangeVatGroup({ name: 'Old 19%', percentage: 19 });
    await scenario.setHighVatGroup(reports.id);
    await scenario.arrangeCatalogOrgan({ name: 'BAC' });
    await scenario.arrangeProductCategory({ name: 'Drinks' });
    await scenario.arrangeProduct({
      name: 'Cola',
      organName: 'BAC',
      priceCents: 100,
      vatName: 'High 21%',
      categoryName: 'Drinks',
    });
    const driver = await openAsBacPm(page);
    const requests = driver.recordRequests();
    const changes = () => requests.filter(({ method, path }) => method !== 'GET' && path.startsWith('/vat-groups'));
    await page.getByRole('tab', { name: 'VAT groups' }).click();

    await driver.button('New VAT group').click();
    await driver.field('Rate (%)').fill('210');
    await driver.button('Create VAT group').click();
    await expect(driver.dialog()).toContainText('Enter a name.');
    await expect(driver.dialog()).toContainText('Enter a rate from 0 to 100');
    expect(changes()).toHaveLength(0);
    await driver.field('Name').fill('Low 10%');
    await driver.field('Rate (%)').fill('10');
    await driver.button('Create VAT group').click();
    await expect(driver.vatRow('Low 10%')).toContainText('10%');

    await driver.button('Edit Low 10%').click();
    await expect(driver.dialog().getByTestId('vat-group-rate')).toHaveText('10%');
    await expect(driver.field('Rate (%)')).toHaveCount(0);
    await driver.field('Name').fill('Reduced 10%');
    await driver.field('Hidden').check();
    await driver.button('Save').click();
    await expect(driver.vatRow('Reduced 10%')).toContainText('Hidden');
    expect(changes().map(({ method, body }) => ({ method, body }))).toEqual([
      { method: 'POST', body: { name: 'Low 10%', percentage: 10, hidden: false, deleted: false } },
      { method: 'PUT', body: { name: 'Reduced 10%', hidden: true, deleted: false } },
    ]);

    await driver.button('Delete High 21%').click();
    await expect(driver.dialog()).toContainText('1 product uses this group.');
    await expect(driver.dialog().getByRole('link', { name: 'Show products' })).toBeVisible();
    await expect(driver.button('Delete VAT group')).toBeDisabled();
    await driver.saveProofScreenshot('backoffice-financial-reporting-s6-in-use.png', {
      expandViewport: false,
      fullPage: false,
    });
    await driver.button('Cancel').click();

    await driver.button('Delete Reports 21%').click();
    await driver.button('Delete VAT group').click();
    await expect(driver.dialog()).toContainText('Write-offs and reports use this VAT group');
    await driver.button('Cancel').click();

    await driver.button('Delete Old 19%').click();
    await driver.button('Delete VAT group').click();
    await expect(driver.vatRow('Old 19%')).toHaveCount(0);
    await page.getByRole('switch', { name: 'Show deleted' }).click();
    await expect(driver.vatRow('Old 19%')).toContainText('Deleted');
    await driver.button('Restore Old 19%').click();
    await expect(driver.vatRow('Old 19%')).not.toContainText('Deleted');

    const { token } = await loginMockViaApi(await arrangeMember('Checker', BAC_PM_PERMISSIONS));
    const refused = await requestWithToken(`/vat-groups/${high.id}`, token, {
      method: 'PUT',
      body: { name: 'High 21%', hidden: false, deleted: true },
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: 'VAT_GROUP_IN_USE' });
  });

  test('S7: a reversed seller payout is recognisable', async ({ page }) => {
    await scenario.arrangeOctober({ bacPayoutTwice: true });
    const driver = await openAsBacPm(page);
    await driver.openOctober();
    await driver.button('Show Seller payouts in detail').click();
    await expect(driver.detail('BAC')).toContainText('€194.00');
    await expect(driver.detail('BAC')).toContainText('€97.00 reversed on Nov 5, 2024');
    await expect(driver.closing()).toContainText('-€19.25');

    await driver.choose('Month', 'November 2024');
    await driver.expectExplained();
    await expect(driver.opening()).toContainText('-€19.25');
    await driver.expectRow('reversals', ['€97.00', '€0.00', '€97.00']);
    await expect(driver.closing()).toContainText('€77.75');
    expect((await scenario.verifyBalances()).ok).toBe(true);
  });

  test('S8: only permitted people see the overview', async ({ page }) => {
    const driver = new BackofficeFinancialReportingDriver(page);
    const entry = driver.sidebarNav().getByRole('link', { name: 'Financial overview', exact: true });
    const traffic = driver.recordApiTraffic();

    await driver.signInMock(await arrangeMember('Transfers', ['get:all:Transfer:*']));
    await expect(driver.main()).toContainText('No access to the financial overview');
    await expect(entry).toHaveCount(0);

    const sellerId = await arrangeMember('Seller', []);
    await scenario.arrangeOrganMember({ email: 'fr-Seller@sudosos.test', organName: 'BAC' });
    const sellerToken = await driver.signInMock(sellerId);
    await expect(driver.main()).toContainText('No access to the financial overview');
    await expect(entry).toHaveCount(0);
    for (const path of [
      `/balances/summary?date=${encodeURIComponent(OCTOBER_CLOSING)}`,
      '/transfers/summary',
    ]) {
      expect((await requestWithToken(path, sellerToken)).status).toBe(403);
    }

    await driver.signInMock(await arrangeMember('Vat', ['update:all:VatGroup:*']));
    await expect(entry).toBeVisible();
    await expect(page.getByRole('tab')).toHaveText(['VAT groups']);
    await expect(page.getByRole('button', { name: /^Delete / }).first()).toBeVisible();
    await expect(driver.button('New VAT group')).toHaveCount(0);
    await page.getByRole('button', { name: /^Delete / }).first().click();
    await expect(driver.button('Delete VAT group')).toBeEnabled();
    await expect(driver.dialog()).not.toContainText('product');
    traffic.stop();
    expect(traffic.responses.filter(({ status }) => status === 403)).toEqual([]);

    const bacPmId = await arrangeMember('BacPm', BAC_PM_PERMISSIONS);
    await driver.signInMock(bacPmId);
    await driver.expectExplained();
    try {
      await scenario.setMaintenance(true);
      await page.reload();
      await expect(driver.main()).toContainText(/maintenance/i);
      await expect(driver.overview()).toHaveCount(0);
      expect(await driver.storedToken()).not.toBeNull();
    } finally {
      await scenario.setMaintenance(false);
    }
  });
});
