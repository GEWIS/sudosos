import { expect, test } from '@playwright/test';
import { BackofficeTransactionsTransfersDriver } from '../../drivers/backoffice-transactions-transfers-driver';
import {
  getVerifyEnv,
  loginLocalViaApi,
  loginMockViaApi,
  scenario,
  type ArrangedTillSalesResult,
  type ArrangedUserResult,
} from '../../fixtures/scenario';

const MONDAY = '2026-12-21';
const TUESDAY = '2026-12-22';
const WEDNESDAY = '2026-12-23';

test.describe('backoffice/transactions-transfers', () => {
  test.beforeEach(async () => {
    await scenario.reset();
  });
  test.setTimeout(120_000);

  function at(day: string, time: string): string {
    return `${day}T${time}:00+01:00`;
  }

  async function arrangeAdmin(): Promise<ArrangedUserResult> {
    return scenario.arrangeUser({
      email: 'tt-admin@sudosos.test',
      firstName: 'Treasurer',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
      password: 'scenario123',
    });
  }

  async function arrangePerson(
    key: string,
    firstName: string,
    lastName: string,
    options: { balanceCents?: number; canGoIntoDebt?: boolean; type?: 'MEMBER' | 'LOCAL_USER' } = {},
  ): Promise<ArrangedUserResult> {
    return scenario.arrangeUser({
      email: `tt-${key}@sudosos.test`,
      firstName,
      lastName,
      type: options.type ?? 'LOCAL_USER',
      password: 'scenario123',
      balanceCents: options.balanceCents,
      canGoIntoDebt: options.canGoIntoDebt,
    });
  }

  async function apiRequest(
    token: string,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: unknown }> {
    const { backendUrl } = getVerifyEnv();
    const res = await fetch(`${backendUrl}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? (JSON.parse(text) as unknown) : undefined;
    } catch {
      parsed = text;
    }
    return { status: res.status, body: parsed };
  }

  function errorCode(result: { body: unknown }): string | undefined {
    if (typeof result.body !== 'object' || result.body === null) return undefined;
    const code = (result.body as Record<string, unknown>).code;
    return typeof code === 'string' ? code : undefined;
  }

  async function balanceViaApi(token: string, userId: number): Promise<number> {
    const result = await apiRequest(token, 'GET', `/balances/${userId}`);
    expect(result.status).toBe(200);
    const body = result.body as { amount?: { amount?: number } };
    return body.amount?.amount ?? 0;
  }

  async function raiseProductPrice(token: string, productId: number, priceCents: number): Promise<void> {
    const current = await apiRequest(token, 'GET', `/products/${productId}`);
    expect(current.status).toBe(200);
    const product = current.body as {
      name: string;
      vat: { id: number };
      category: { id: number };
      alcoholPercentage: number;
      featured: boolean;
      preferred: boolean;
      priceList: boolean;
    };
    const updated = await apiRequest(token, 'PATCH', `/products/${productId}`, {
      name: product.name,
      priceInclVat: { amount: priceCents, currency: 'EUR', precision: 2 },
      vat: product.vat.id,
      category: product.category.id,
      alcoholPercentage: product.alcoholPercentage,
      featured: product.featured,
      preferred: product.preferred,
      priceList: product.priceList,
    });
    expect(updated.status).toBe(200);
  }

  async function arrangeSaleScenario(
    prefix: string,
    options: { annaBalance?: number; bramBalance?: number; carlaBalance?: number } = {},
  ) {
    const admin = await arrangeAdmin();
    const anna = await arrangePerson(`${prefix}-anna`, 'Anna', 'Alpha', {
      balanceCents: options.annaBalance ?? 1000,
    });
    const bram = await arrangePerson(`${prefix}-bram`, 'Bram', 'Beta', {
      balanceCents: options.bramBalance ?? 1000,
    });
    const carla = await arrangePerson(`${prefix}-carla`, 'Carla', 'Gamma', {
      balanceCents: options.carlaBalance ?? 1000,
    });
    const eva = await arrangePerson(`${prefix}-eva`, 'Eva', 'Enter');
    return { admin, anna, bram, carla, eva };
  }

  async function arrangeStandardSales(prefix: string): Promise<{
    actors: Awaited<ReturnType<typeof arrangeSaleScenario>>;
    sales: ArrangedTillSalesResult;
  }> {
    const actors = await arrangeSaleScenario(prefix);
    const sales = await scenario.arrangeTillSales({
      sales: [
        {
          buyerEmail: actors.anna.user.email,
          at: at(MONDAY, '10:00'),
          items: [
            { product: 'Cola', amount: 1 },
            { product: 'Crisps', amount: 1 },
          ],
        },
        {
          buyerEmail: actors.bram.user.email,
          at: at(MONDAY, '11:00'),
          items: [{ product: 'Beer', amount: 1 }],
        },
        {
          buyerEmail: actors.bram.user.email,
          at: at(TUESDAY, '12:00'),
          items: [{ product: 'Beer', amount: 1 }],
        },
        {
          buyerEmail: actors.carla.user.email,
          cashierEmail: actors.eva.user.email,
          at: at(WEDNESDAY, '13:00'),
          items: [{ product: 'Crisps', amount: 1 }],
        },
        {
          buyerEmail: actors.anna.user.email,
          at: at(WEDNESDAY, '14:00'),
          items: [{ product: 'Beer', amount: 1 }],
        },
      ],
    });
    return { actors, sales };
  }

  function monthString(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  function monthBounds(date: Date): { start: string; end: string } {
    const year = date.getFullYear();
    const month = date.getMonth();
    const lastDay = new Date(year, month + 1, 0).getDate();
    return {
      start: `${year}-${String(month + 1).padStart(2, '0')}-01`,
      end: `${year}-${String(month + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }

  test('S1: A treasurer finds purchases with filters that stay in the URL', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const { actors, sales } = await arrangeStandardSales('s1');
    const [annaMonday, bramMonday, bramTuesday, carlaWednesday, annaWednesday] = sales.sales;
    const driver = new BackofficeTransactionsTransfersDriver(page);
    await driver.signInAs(actors.admin.credentials.email, actors.admin.credentials.password);

    await expect(driver.heading('Transactions & transfers', { level: 1 })).toBeVisible();
    await expect(
      page
        .getByRole('navigation', { name: 'Backoffice navigation' })
        .getByRole('link', { name: 'Transactions & transfers', exact: true }),
    ).toBeVisible();
    await expect(driver.tab('Transactions')).toHaveAttribute('aria-selected', 'true');
    await expect(driver.tab('Transfers')).toBeVisible();
    const filterCard = page.getByTestId('transactions-filters-card');
    const filtersRow = page.getByTestId('transactions-filters-row');
    const heightBeforeFilter = (await filterCard.boundingBox())?.height ?? 0;
    const numberField = driver.field('Transaction number');
    await expect(driver.fromDateField()).toBeVisible();
    await expect(driver.untilDateField()).toBeVisible();
    await expect(numberField).toBeVisible();
    expect(await filtersRow.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    const numberBox = await numberField.boundingBox();
    const filtersBox = await filtersRow.boundingBox();
    expect(numberBox).not.toBeNull();
    expect(filtersBox).not.toBeNull();
    expect((numberBox?.x ?? 0) + (numberBox?.width ?? 0)).toBeLessThanOrEqual(
      (filtersBox?.x ?? 0) + (filtersBox?.width ?? 0) + 1,
    );

    const traffic = driver.recordDetailedApiTraffic();
    await driver.selectOption(driver.combobox('Buyer'), 'Anna Alpha');
    const heightAfterFilter = (await filterCard.boundingBox())?.height ?? 0;
    expect(Math.abs(heightAfterFilter - heightBeforeFilter)).toBeLessThanOrEqual(1);
    await expect(driver.transactionLink(annaMonday!.transactionId)).toBeVisible();
    await expect(driver.transactionLink(annaWednesday!.transactionId)).toBeVisible();
    await expect(driver.tableRow('€1.80')).toBeVisible();
    await expect(driver.tableRow('€2.00')).toBeVisible();
    await expect(driver.tableRow('€0.80')).toHaveCount(0);
    expect(driver.searchParam('buyer')).toBe(String(actors.anna.user.id));

    await driver.saveProofScreenshot('backoffice-transactions-transfers-s1-light.png', {
      maskTimestamps: true,
    });
    await driver.setColorMode('dark');
    await driver.saveProofScreenshot('backoffice-transactions-transfers-s1-dark.png', {
      maskTimestamps: true,
    });
    await driver.setColorMode('light');
    await page.setViewportSize({ width: 768, height: 900 });
    expect(await driver.hasHorizontalOverflow()).toBe(false);
    await driver.saveProofScreenshot('backoffice-transactions-transfers-s1-tablet.png', {
      maskTimestamps: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await driver.hasHorizontalOverflow()).toBe(false);
    await driver.saveProofScreenshot('backoffice-transactions-transfers-s1-phone.png', {
      maskTimestamps: true,
    });
    await page.setViewportSize({ width: 1280, height: 800 });

    await driver.clearFiltersButton().click();
    await expect(driver.transactionLink(bramMonday!.transactionId)).toBeVisible();
    expect(driver.searchParam('buyer')).toBeNull();

    await driver.selectOption(driver.combobox('Seller'), 'Cie');
    await expect(driver.transactionLink(annaMonday!.transactionId)).toBeVisible();
    await expect(driver.transactionLink(carlaWednesday!.transactionId)).toBeVisible();
    await expect(driver.transactionLink(bramMonday!.transactionId)).toHaveCount(0);
    await expect(driver.mainTable().getByRole('columnheader', { name: 'Share' })).toBeVisible();
    await expect(driver.tableRow('€0.80')).toHaveCount(2);

    await driver.clearFiltersButton().click();
    await driver.selectOption(driver.combobox('Cashier'), 'Eva Enter');
    await expect(driver.transactionLink(carlaWednesday!.transactionId)).toBeVisible();
    await expect(driver.transactionLink(annaMonday!.transactionId)).toHaveCount(0);

    await driver.clearFiltersButton().click();
    await driver.selectDateRange(TUESDAY, TUESDAY);
    await expect(driver.fromDateField()).toHaveValue('22/12/2026');
    await expect(driver.untilDateField()).toHaveValue('22/12/2026');
    const numberAfterDateBox = await driver.field('Transaction number').boundingBox();
    const clearFiltersBox = await driver.clearFiltersButton().boundingBox();
    expect(numberAfterDateBox).not.toBeNull();
    expect(clearFiltersBox).not.toBeNull();
    expect(Math.abs((numberAfterDateBox?.y ?? 0) - (clearFiltersBox?.y ?? 0))).toBeLessThanOrEqual(1);
    await expect(driver.transactionLink(bramTuesday!.transactionId)).toBeVisible();
    await expect(driver.transactionLink(bramMonday!.transactionId)).toHaveCount(0);
    expect(driver.searchParam('since')).toBe(TUESDAY);
    expect(driver.searchParam('until')).toBe(TUESDAY);

    const listRequest = traffic.requests.find(
      (request) =>
        request.method === 'GET' &&
        request.path === '/transactions' &&
        request.searchParams.get('fromDate') !== null &&
        request.searchParams.get('tillDate') !== null,
    );
    expect(listRequest).toBeDefined();
    expect(listRequest?.searchParams.get('take')).toBe('25');
    expect(listRequest?.searchParams.get('skip')).toBe('0');

    await driver.reload();
    await expect(driver.transactionLink(bramTuesday!.transactionId)).toBeVisible();
    expect(driver.searchParam('since')).toBe(TUESDAY);
    expect(driver.searchParam('until')).toBe(TUESDAY);

    await driver.goBack();
    expect(driver.searchParam('since')).toBeNull();
    expect(driver.searchParam('until')).toBeNull();
    await expect(driver.transactionLink(bramTuesday!.transactionId)).toBeVisible();
    await expect(driver.transactionLink(bramMonday!.transactionId)).toBeVisible();

    traffic.stop();
    expect(traffic.responses.filter((response) => response.status >= 400)).toEqual([]);
  });

  test('S2: A treasurer reads a purchase as it was rung up', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const admin = await arrangeAdmin();
    const anna = await arrangePerson('s2-anna', 'Anna', 'Alpha');
    const carla = await arrangePerson('s2-carla', 'Carla', 'Gamma');
    const eva = await arrangePerson('s2-eva', 'Eva', 'Enter');
    const sales = await scenario.arrangeTillSales({
      sales: [
        {
          buyerEmail: anna.user.email,
          at: at(MONDAY, '10:00'),
          items: [
            { product: 'Cola', amount: 2 },
            { product: 'Crisps', amount: 1 },
          ],
        },
        {
          buyerEmail: carla.user.email,
          cashierEmail: eva.user.email,
          at: at(WEDNESDAY, '13:00'),
          items: [{ product: 'Crisps', amount: 1 }],
        },
      ],
    });
    const [annaSale, carlaSale] = sales.sales;
    const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    const cola = sales.till.products.find((product) => product.name === 'Cola')!;
    await raiseProductPrice(adminAuth.token, cola.productId, 120);

    const driver = new BackofficeTransactionsTransfersDriver(page);
    await driver.openWithToken(adminAuth.token, '/backoffice/transactions-transfers');
    await driver.transactionLink(annaSale!.transactionId).click();
    await expect(driver.heading(`Transaction #${annaSale!.transactionId}`, { level: 1 })).toBeVisible();
    await expect(driver.main().getByText('Anna Alpha').first()).toBeVisible();
    await expect(driver.main().getByText('Bar')).toBeVisible();
    await expect(driver.sellerCard('Drinks')).toContainText('Cola');
    await expect(driver.sellerCard('Drinks')).toContainText('2');
    await expect(driver.sellerCard('Drinks')).toContainText('€1.00');
    await expect(driver.sellerCard('Drinks')).toContainText('€2.00');
    await expect(driver.sellerCard('Snacks')).toContainText('Crisps');
    await expect(driver.sellerCard('Snacks')).toContainText('€0.80');
    await expect(driver.main().getByText('€2.80').first()).toBeVisible();
    await expect(driver.main().getByText('No changes recorded.')).toBeVisible();
    const inspected = await scenario.inspectTransaction(annaSale!.transactionId);
    expect(inspected.rows?.find((row) => row.productId === cola.productId)?.priceCents).toBe(100);

    await driver.main().getByRole('link', { name: 'Transactions & transfers', exact: true }).click();
    await driver.transactionLink(carlaSale!.transactionId).click();
    await expect(driver.heading(`Transaction #${carlaSale!.transactionId}`, { level: 1 })).toBeVisible();
    await expect(driver.main().getByText('Eva Enter').first()).toBeVisible();
  });

  test('S3: A correction uses the prices from the time of sale', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const admin = await arrangeAdmin();
    const anna = await arrangePerson('s3-anna', 'Anna', 'Alpha', { balanceCents: 1000 });
    const sales = await scenario.arrangeTillSales({
      sales: [
        {
          buyerEmail: anna.user.email,
          at: at(MONDAY, '10:00'),
          items: [
            { product: 'Cola', amount: 2 },
            { product: 'Crisps', amount: 1 },
          ],
        },
      ],
    });
    const sale = sales.sales[0]!;
    const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    const cola = sales.till.products.find((product) => product.name === 'Cola')!;
    await raiseProductPrice(adminAuth.token, cola.productId, 120);

    const driver = new BackofficeTransactionsTransfersDriver(page);
    await driver.openWithToken(
      adminAuth.token,
      `/backoffice/transactions-transfers/transactions/${sale.transactionId}`,
    );
    const createdAtBefore = await driver.main().getByRole('time').first().textContent();
    await driver.button('Correct').click();
    const dialog = driver.correctionDialog();
    await expect(dialog).toBeVisible();
    await driver.correctionDecrease('Cola').click();
    await driver.selectOption(driver.combobox('Add product', dialog), /Beer/);
    await expect(dialog.getByText('€3.80').first()).toBeVisible();
    await expect(dialog.getByTestId('correction-difference')).toHaveText('+€1.00');
    await driver.saveProofScreenshot('backoffice-transactions-transfers-s3-correction.png');

    const patchResponse = driver.waitForApiResponse('PUT', `/transactions/${sale.transactionId}`);
    await driver.dialogButton(dialog, 'Save changes').click();
    expect((await patchResponse).status()).toBe(200);
    await expect(dialog).toHaveCount(0);
    await expect(driver.sellerCard('Drinks')).toContainText('Cola');
    await expect(driver.sellerCard('Drinks')).toContainText('Beer');
    await expect(driver.sellerCard('Snacks')).toContainText('Crisps');
    await expect(driver.main().getByText('€3.80').first()).toBeVisible();
    await expect(driver.main().getByText('Treasurer Admin')).toBeVisible();
    await expect(driver.main().getByText('Updated transaction')).toBeVisible();
    expect(await driver.main().getByRole('time').first().textContent()).toBe(createdAtBefore);
    expect(driver.pathname()).toBe(`/backoffice/transactions-transfers/transactions/${sale.transactionId}`);

    const inspected = await scenario.inspectTransaction(sale.transactionId);
    expect(inspected.createdAt).toBeDefined();
    expect(inspected.rows).toHaveLength(3);
    expect(inspected.audits?.filter((entry) => entry.action === 'transaction.update')).toHaveLength(1);
    const balances = new Map(inspected.balances?.map((balance) => [balance.userId, balance.balanceCents]));
    expect(balances.get(anna.user.id)).toBe(620);
    const crispsId = sales.till.products.find((product) => product.name === 'Crisps')!.productId;
    const crispsSeller = inspected.rows?.find((row) => row.productId === crispsId)?.toId;
    const drinksSeller = inspected.rows?.find((row) => row.productId !== crispsId)?.toId;
    expect(balances.get(crispsSeller!)).toBe(80);
    expect(balances.get(drinksSeller!)).toBe(300);
    expect((await scenario.verifyBalances()).ok).toBe(true);
  });

  test('S4: Moving a purchase to another buyer respects their debt limit', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const admin = await arrangeAdmin();
    const anna = await arrangePerson('s4-anna', 'Anna', 'Alpha', { balanceCents: 1000 });
    const bram = await arrangePerson('s4-bram', 'Bram', 'Beta', { balanceCents: 100 });
    const carla = await arrangePerson('s4-carla', 'Carla', 'Gamma', { balanceCents: 500 });
    const sales = await scenario.arrangeTillSales({
      sales: [
        {
          buyerEmail: anna.user.email,
          at: at(MONDAY, '10:00'),
          items: [{ product: 'Beer', amount: 1 }],
        },
      ],
    });
    const sale = sales.sales[0]!;

    const driver = new BackofficeTransactionsTransfersDriver(page);
    await driver.signInAs(admin.credentials.email, admin.credentials.password);
    await driver.transactionLink(sale.transactionId).click();
    await driver.button('Correct').click();
    const dialog = driver.correctionDialog();
    await expect(dialog).toBeVisible();
    await driver.selectOption(driver.combobox('Buyer', dialog), 'Bram Beta');
    const failedPatch = driver.waitForApiResponse('PUT', `/transactions/${sale.transactionId}`);
    await driver.dialogButton(dialog, 'Save changes').click();
    const failedResponse = await failedPatch;
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('alert')).toHaveText(
      'Bram Beta does not have enough balance and cannot go into debt.',
    );
    expect(errorCode({ body: await failedResponse.json() })).toBe('INSUFFICIENT_BALANCE');

    await driver.selectOption(driver.combobox('Buyer', dialog), 'Carla Gamma');
    const successPatch = driver.waitForApiResponse('PUT', `/transactions/${sale.transactionId}`);
    await driver.dialogButton(dialog, 'Save changes').click();
    expect((await successPatch).status()).toBe(200);
    await expect(dialog).toHaveCount(0);
    await expect(driver.main().getByRole('link', { name: 'Carla Gamma' })).toBeVisible();

    const inspected = await scenario.inspectTransaction(sale.transactionId);
    expect(inspected.fromId).toBe(carla.user.id);
    expect(inspected.audits?.some((entry) => entry.action === 'transaction.update')).toBe(true);
    expect((await scenario.verifyBalances()).ok).toBe(true);
    const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    expect(await balanceViaApi(adminAuth.token, anna.user.id)).toBe(1000);
    expect(await balanceViaApi(adminAuth.token, carla.user.id)).toBe(300);
    expect(await balanceViaApi(adminAuth.token, bram.user.id)).toBe(100);
    void bram;
  });

  test('S5: Locked purchases only offer actions that are allowed', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const admin = await arrangeAdmin();
    const anna = await arrangePerson('s5-anna', 'Anna', 'Alpha', { balanceCents: 5000 });
    const sales = await scenario.arrangeTillSales({
      sales: [
        {
          buyerEmail: anna.user.email,
          at: at(MONDAY, '10:00'),
          items: [{ product: 'Beer', amount: 1 }],
        },
        {
          buyerEmail: anna.user.email,
          at: at(MONDAY, '11:00'),
          items: [{ product: 'Cola', amount: 1 }],
        },
        {
          buyerEmail: anna.user.email,
          at: at(TUESDAY, '10:00'),
          items: [{ product: 'Beer', amount: 1 }],
        },
        {
          buyerEmail: anna.user.email,
          at: at(WEDNESDAY, '10:00'),
          items: [
            { product: 'Cola', amount: 1 },
            { product: 'Crisps', amount: 1 },
          ],
        },
      ],
    });
    const [terminalSale, invoicedSale, deletedTillSale, deletedContainerSale] = sales.sales;
    await scenario.arrangeTransactionLock({
      transactionId: terminalSale!.transactionId,
      terminal: true,
    });
    const invoiceLock = await scenario.arrangeTransactionLock({
      transactionId: invoicedSale!.transactionId,
      invoiced: true,
    });
    const containerLock = await scenario.arrangeTransactionLock({
      transactionId: deletedContainerSale!.transactionId,
      deletedContainer: true,
      containerName: 'Snacks',
    });
    const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    const driver = new BackofficeTransactionsTransfersDriver(page);
    await driver.openWithToken(
      adminAuth.token,
      `/backoffice/transactions-transfers/transactions/${terminalSale!.transactionId}`,
    );
    await expect(driver.main().getByText('Card', { exact: true }).first()).toBeVisible();
    await expect(driver.main().getByText(/already captured by Stripe/)).toHaveCount(0);
    await expect(driver.button('Correct')).toHaveCount(0);
    await expect(driver.button('Delete')).toHaveCount(0);
    const terminalDelete = await apiRequest(adminAuth.token, 'DELETE', `/transactions/${terminalSale!.transactionId}`);
    expect(errorCode(terminalDelete)).toBe('TERMINAL_PAID_TRANSACTION');

    await driver.openTransaction(invoicedSale!.transactionId);
    await expect(driver.button('Delete')).toHaveCount(0);
    await expect(
      driver
        .main()
        .getByRole('link', { name: `Invoice #${invoiceLock.invoiceId}`, exact: true })
        .first(),
    ).toBeVisible();
    const invoicedDelete = await apiRequest(adminAuth.token, 'DELETE', `/transactions/${invoicedSale!.transactionId}`);
    expect(errorCode(invoicedDelete)).toBe('TRANSACTION_UPDATE_FAILED');
    await driver.button('Correct').click();
    const invoiceDialog = driver.correctionDialog();
    await driver.correctionIncrease('Cola').click();
    await driver.dialogButton(invoiceDialog, 'Save changes').click();
    await expect(invoiceDialog.getByRole('alert')).toHaveText(
      'This purchase has rows on an invoice or in a seller payout and cannot be changed.',
    );
    await driver.dialogButton(invoiceDialog, 'Cancel').click();
    await expect(invoiceDialog).toHaveCount(0);

    const beforeCorrection = await scenario.inspectTransaction(deletedContainerSale!.transactionId);
    const cieRow = beforeCorrection.rows?.find((row) => row.containerId === containerLock.containerId);
    if (!cieRow) throw new Error('Missing Snacks row in fixture');
    const cieId = cieRow.toId;
    const annaBefore = await balanceViaApi(adminAuth.token, anna.user.id);
    const cieBefore = await balanceViaApi(adminAuth.token, cieId);
    await driver.openTransaction(deletedContainerSale!.transactionId);
    await driver.button('Correct').click();
    const containerDialog = driver.correctionDialog();
    await expect(containerDialog.getByTestId(`correction-container-${containerLock.containerId}`)).toContainText(
      'No longer available',
    );
    await expect(driver.dialogButton(containerDialog, 'Save changes')).toBeDisabled();
    await driver.dialogButton(containerDialog, /Remove container/).click();
    await expect(containerDialog.getByTestId(`correction-container-${containerLock.containerId}`)).toHaveCount(0);
    const corrected = driver.waitForApiResponse('PUT', `/transactions/${deletedContainerSale!.transactionId}`);
    await driver.dialogButton(containerDialog, 'Save changes').click();
    expect((await corrected).status()).toBe(200);
    await expect(containerDialog).toHaveCount(0);
    await expect(driver.sellerCard('Snacks')).toHaveCount(0);
    await expect(driver.sellerCard('Drinks')).toContainText('Cola');
    await expect(driver.main().getByText('€1.00').first()).toBeVisible();
    const afterCorrection = await scenario.inspectTransaction(deletedContainerSale!.transactionId);
    expect(afterCorrection.rows).toHaveLength(1);
    expect(await balanceViaApi(adminAuth.token, anna.user.id)).toBe(annaBefore + 80);
    expect(await balanceViaApi(adminAuth.token, cieId)).toBe(cieBefore - 80);

    await scenario.arrangeTransactionLock({
      transactionId: deletedTillSale!.transactionId,
      deletedTill: true,
    });
    const deletedTillInfo = await scenario.inspectTransaction(deletedTillSale!.transactionId);
    const pointOfSaleId = deletedTillInfo.pointOfSaleId!;
    const posRevision = deletedTillInfo.pointOfSaleRevision!;
    const deletedPos = await apiRequest(adminAuth.token, 'GET', `/pointsofsale/${pointOfSaleId}/${posRevision}`);
    expect(deletedPos.status).toBe(404);
    await driver.openTransaction(deletedTillSale!.transactionId);
    await expect(driver.button('Correct')).toHaveCount(0);
    await expect(driver.button('Delete')).toBeVisible();
    void containerLock;
    expect((await scenario.verifyBalances()).ok).toBe(true);
  });

  test('S6: Deleting a purchase restores the balances', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const admin = await arrangeAdmin();
    const bram = await arrangePerson('s6-bram', 'Bram', 'Beta', { balanceCents: 500 });
    const novBuyer = await arrangePerson('s6-nov', 'Nora', 'November', { balanceCents: 200 });
    const sales = await scenario.arrangeTillSales({
      sales: [
        {
          buyerEmail: novBuyer.user.email,
          at: '2026-11-15T12:00:00+01:00',
          items: [{ product: 'Beer', amount: 1 }],
        },
        {
          buyerEmail: bram.user.email,
          at: '2026-12-10T12:00:00+01:00',
          items: [{ product: 'Beer', amount: 1 }],
        },
      ],
    });
    const sale = sales.sales[1]!;
    await scenario.arrangeTransactionLock({
      transactionId: sale.transactionId,
      sellerPayout: true,
      start: '2026-11-01T00:00:00+01:00',
      end: '2026-12-01T00:00:00+01:00',
      reference: 'Last month',
    });
    const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    const before = await scenario.inspectTransaction(sale.transactionId);
    const sellerId = before.rows![0]!.toId;
    const driver = new BackofficeTransactionsTransfersDriver(page);
    await driver.openWithToken(
      adminAuth.token,
      `/backoffice/transactions-transfers/transactions/${sale.transactionId}`,
    );
    await expect(driver.main().getByTestId('seller-payout-warnings')).toHaveCount(0);
    await driver.button('Delete').click();
    const dialog = driver.deleteTransactionDialog();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Bram Beta is refunded €2.00.');
    await expect(dialog).toContainText(/is debited €2\.00/);
    const deleteResponse = driver.waitForApiResponse('DELETE', `/transactions/${sale.transactionId}`);
    const listAfterDelete = driver.waitForApiResponse('GET', '/transactions');
    await driver.dialogButton(dialog, 'Delete').click();
    expect((await deleteResponse).status()).toBe(204);
    await listAfterDelete;
    await expect(page).toHaveURL(/\/backoffice\/transactions-transfers\?tab=transactions/);
    await expect(driver.transactionLink(sale.transactionId)).toHaveCount(0);
    expect(await balanceViaApi(adminAuth.token, bram.user.id)).toBe(500);
    expect(await balanceViaApi(adminAuth.token, sellerId)).toBe(0);
    const inspected = await scenario.inspectTransaction(sale.transactionId);
    expect(inspected.exists).toBe(false);
    expect(inspected.audits?.some((entry) => entry.action === 'transaction.delete')).toBe(true);
    expect((await scenario.verifyBalances()).ok).toBe(true);
  });

  test('S7: A treasurer reviews transfers by category for a period', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const now = new Date();
    const lastMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const thisMonthDate = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastMonth = monthString(lastMonthDate);
    const thisMonth = monthString(thisMonthDate);
    const lastMonthRange = monthBounds(lastMonthDate);

    const admin = await arrangeAdmin();
    const anna = await arrangePerson('s7-anna', 'Anna', 'Alpha', { balanceCents: 0 });
    const bram = await arrangePerson('s7-bram', 'Bram', 'Beta', {
      balanceCents: 0,
      canGoIntoDebt: true,
    });
    const carla = await arrangePerson('s7-carla', 'Carla', 'Gamma', { balanceCents: 1000 });
    const arranged = await scenario.arrangeTransfers({
      annaEmail: anna.user.email,
      bramEmail: bram.user.email,
      carlaEmail: carla.user.email,
      lastMonth,
      thisMonth,
    });
    const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    const driver = new BackofficeTransactionsTransfersDriver(page);
    await driver.openWithToken(adminAuth.token, '/backoffice/transactions-transfers?tab=transfers');
    await expect(driver.heading('Transactions & transfers', { level: 1 })).toBeVisible();
    const transfersBody = page.getByTestId('transfers-table-body');
    await expect(transfersBody).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true);
    expect(await transfersBody.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    const traffic = driver.recordDetailedApiTraffic();
    const summaryRequestPromise = driver.waitForApiResponse(
      'GET',
      '/transfers/summary',
      (params) => params.get('fromDate') !== null && params.get('tillDate') !== null,
    );
    await driver.selectDateRange(lastMonthRange.start, lastMonthRange.end);
    const summaryRequest = await summaryRequestPromise;
    expect(summaryRequest.status()).toBe(200);
    await expect(driver.categoryChip(/Deposits/)).toHaveText('Deposits');
    await expect(driver.categoryChip(/Fines/)).toHaveText('Fines');
    await expect(driver.categoryChip(/Waived fines/)).toHaveText('Waived fines');
    await expect(driver.categoryChip(/Payout requests/)).toHaveText('Payout requests');
    await expect(driver.summaryLine()).toContainText('5 transfers');
    await expect(driver.summaryLine()).toContainText('€42.00');
    await expect(driver.categoryChip(/Deposits/)).toHaveAttribute('aria-pressed', 'false');
    await expect(driver.main().getByText('€7.50')).toHaveCount(0);
    const categoryFilterFits = await driver
      .categoryChip(/Deposits/)
      .locator('xpath=..')
      .evaluate((element) => element.scrollWidth <= element.clientWidth);
    expect(categoryFilterFits).toBe(true);

    await driver.transferCheckbox(arranged.lastMonth.depositTransferId).click();
    await expect(driver.summaryLine()).toContainText('Selected volume');
    await expect(driver.summaryLine()).toContainText('1 transfer');
    await expect(driver.summaryLine()).toContainText('€20.00');
    await driver.transferCheckbox(arranged.lastMonth.fineTransferId).click();
    await expect(driver.summaryLine()).toContainText('2 transfers');
    await expect(driver.summaryLine()).toContainText('€25.00');
    await driver.saveProofScreenshot('backoffice-transactions-transfers-s7-transfers.png', {
      maskTimestamps: true,
    });
    await driver.clearSelectionButton().click();
    await expect(driver.summaryLine()).toContainText('Total volume');
    await expect(driver.summaryLine()).toContainText('5 transfers');
    await expect(driver.summaryLine()).toContainText('€42.00');

    const depositChip = driver.categoryChip(/Deposits/);
    const filteredRequestPromise = driver.waitForApiResponse(
      'GET',
      '/transfers',
      (params) =>
        params.get('category') === 'deposit' && params.get('fromDate') !== null && params.get('tillDate') !== null,
    );
    await depositChip.click();
    const filteredRequest = await filteredRequestPromise;
    expect(filteredRequest.status()).toBe(200);
    expect(driver.searchParam('category')).toBe('deposit');
    await expect(driver.transferLink(arranged.lastMonth.depositTransferId)).toBeVisible();
    await expect(driver.transferLink(arranged.lastMonth.fineTransferId)).toHaveCount(0);
    await expect(driver.transferLink(arranged.lastMonth.payoutTransferId)).toHaveCount(0);
    await expect(driver.transferLink(arranged.lastMonth.manualTransferId)).toHaveCount(0);
    await expect(driver.summaryLine()).toContainText('Total volume');
    await expect(driver.summaryLine()).toContainText('1 transfer');
    await expect(driver.summaryLine()).toContainText('€20.00');
    await driver.saveProofScreenshot('backoffice-transactions-transfers-s7-category.png', {
      maskTimestamps: true,
    });
    await driver.transferLink(arranged.lastMonth.depositTransferId).click();
    await expect(driver.heading(`Transfer #${arranged.lastMonth.depositTransferId}`, { level: 1 })).toBeVisible();
    await expect(driver.main().getByTestId('transfer-source-card')).toContainText('Deposit');
    await expect(driver.button('Delete transfer')).toHaveCount(0);

    const summaryRequests = traffic.responses.filter(
      (response) => response.path === '/transfers/summary' && response.status === 200,
    );
    const listRequests = traffic.responses.filter(
      (response) =>
        response.path === '/transfers' &&
        response.searchParams.get('fromDate') !== null &&
        response.searchParams.get('tillDate') !== null,
    );
    expect(summaryRequests.length).toBeGreaterThan(0);
    expect(listRequests.length).toBeGreaterThan(0);
    expect(summaryRequests.at(-1)?.searchParams.get('fromDate')).toBe(
      listRequests.at(-1)?.searchParams.get('fromDate'),
    );
    expect(summaryRequests.at(-1)?.searchParams.get('tillDate')).toBe(
      listRequests.at(-1)?.searchParams.get('tillDate'),
    );
    traffic.stop();
  });

  test('S8: A manual correction can be recorded and reversed', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const admin = await arrangeAdmin();
    const anna = await arrangePerson('s8-anna', 'Anna', 'Alpha', { balanceCents: 300 });
    const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    const driver = new BackofficeTransactionsTransfersDriver(page);
    await driver.openWithToken(adminAuth.token, '/backoffice/transactions-transfers?tab=transfers');
    const traffic = driver.recordDetailedApiTraffic();
    await driver.newTransferButton().click();
    const dialog = driver.newTransferDialog();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('radio', { name: 'Credit an account', exact: true })).toBeChecked();
    await driver.selectOption(driver.combobox('Account', dialog), 'Anna Alpha');
    await dialog.getByLabel('Amount', { exact: true }).fill('5.00');
    await dialog.getByLabel('Description', { exact: true }).fill('Refund for broken glass deposit');
    await expect(dialog.getByRole('status')).toHaveText("€5.00 will be added to Anna Alpha's balance.");
    const createResponse = driver.waitForApiResponse('POST', '/transfers');
    await driver.dialogButton(dialog, 'Create transfer').click();
    const created = await createResponse;
    expect(created.status()).toBe(201);
    const createdBody = (await created.json()) as { id: number };
    const transferId = createdBody.id;
    await expect(dialog).toHaveCount(0);
    expect(driver.pathname()).toBe(`/backoffice/transactions-transfers/transfers/${transferId}`);
    await expect(driver.heading(`Transfer #${transferId}`, { level: 1 })).toBeVisible();
    await expect(driver.main().getByText('Refund for broken glass deposit').first()).toBeVisible();
    await expect(driver.main().getByText('Manual credits')).toBeVisible();
    await expect(driver.main().getByText('Outside SudoSOS').first()).toBeVisible();
    await expect(driver.main().getByText('Treasurer Admin')).toBeVisible();
    await expect(driver.main().getByText('Created transfer')).toBeVisible();
    const postRequest = traffic.requests.find((request) => request.method === 'POST' && request.path === '/transfers');
    expect(postRequest).toBeDefined();
    const postBody = postRequest?.body as Record<string, unknown>;
    expect(postBody.createdAt).toBeUndefined();
    expect(postBody.vatId).toBeUndefined();
    expect(postBody).toMatchObject({
      description: 'Refund for broken glass deposit',
      amount: { amount: 500, currency: 'EUR', precision: 2 },
      toId: anna.user.id,
    });
    expect(await balanceViaApi(adminAuth.token, anna.user.id)).toBe(800);
    const deleteButtonBox = await driver.button('Delete transfer').boundingBox();
    const pdfButtonBox = await driver.button('Download PDF').boundingBox();
    expect(deleteButtonBox).not.toBeNull();
    expect(pdfButtonBox).not.toBeNull();
    expect(Math.abs((deleteButtonBox?.y ?? 0) - (pdfButtonBox?.y ?? 0))).toBeLessThanOrEqual(1);
    expect((deleteButtonBox?.x ?? 0) + (deleteButtonBox?.width ?? 0)).toBeLessThanOrEqual(pdfButtonBox?.x ?? 0);

    await driver.button('Delete transfer').click();
    const deleteDialog = driver.deleteTransferDialog();
    await expect(deleteDialog).toBeVisible();
    await expect(deleteDialog).toContainText("Anna Alpha's balance goes down by €5.00.");
    await expect(deleteDialog).toContainText(/Fines cleared by this transfer/);
    const deleteResponse = driver.waitForApiResponse('DELETE', `/transfers/${transferId}`);
    const listAfterDelete = driver.waitForApiResponse('GET', '/transfers');
    await driver.dialogButton(deleteDialog, 'Delete transfer').click();
    expect((await deleteResponse).status()).toBe(204);
    await listAfterDelete;
    await expect(page).toHaveURL(/\/backoffice\/transactions-transfers\?tab=transfers/);
    expect(await balanceViaApi(adminAuth.token, anna.user.id)).toBe(300);

    await driver.openTransfer(transferId);
    const sourceCard = driver.main().getByTestId('transfer-source-card');
    await expect(sourceCard).toContainText('Reversed by transfer');
    await expect(driver.button('Download PDF')).toBeVisible();
    await expect(driver.button('Delete transfer')).toHaveCount(0);
    await sourceCard.getByRole('link').click();
    await expect(sourceCard).toContainText('Reverses transfer');
    await expect(sourceCard.getByRole('link', { name: `#${transferId}`, exact: true })).toBeVisible();
    await expect(driver.main().getByText('Reversal debits')).toBeVisible();
    await expect(driver.button('Download PDF')).toHaveCount(0);
    await expect(driver.button('Delete transfer')).toHaveCount(0);

    const inspected = await scenario.inspectTransfer(transferId);
    expect(inspected.exists).toBe(true);
    expect(inspected.audits?.some((entry) => entry.action === 'transfer.create')).toBe(true);
    expect(inspected.audits?.some((entry) => entry.action === 'transfer.delete')).toBe(true);
    expect((await scenario.verifyBalances()).ok).toBe(true);
    traffic.stop();
  });

  test('S9: A transfer created by a deposit or fine can be downloaded but not deleted', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const now = new Date();
    const lastMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const admin = await arrangeAdmin();
    const anna = await arrangePerson('s9-anna', 'Anna', 'Alpha');
    const bram = await arrangePerson('s9-bram', 'Bram', 'Beta', {
      canGoIntoDebt: true,
    });
    const carla = await arrangePerson('s9-carla', 'Carla', 'Gamma', { balanceCents: 1000 });
    const arranged = await scenario.arrangeTransfers({
      annaEmail: anna.user.email,
      bramEmail: bram.user.email,
      carlaEmail: carla.user.email,
      lastMonth: monthString(lastMonthDate),
      thisMonth: monthString(now),
    });
    const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    const driver = new BackofficeTransactionsTransfersDriver(page);
    await driver.openWithToken(
      adminAuth.token,
      `/backoffice/transactions-transfers/transfers/${arranged.lastMonth.depositTransferId}`,
    );
    await expect(driver.main().getByTestId('transfer-source-card')).toContainText('Deposit');
    await expect(driver.button('Delete transfer')).toHaveCount(0);
    await expect(driver.button('Download PDF')).toBeVisible();
    await page.route(`**/api/v1/transfers/${arranged.lastMonth.depositTransferId}/pdf`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4' }),
    );
    const depositPdf = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/transfers/${arranged.lastMonth.depositTransferId}/pdf`) && response.status() === 200,
    );
    await driver.button('Download PDF').click();
    expect((await depositPdf).ok()).toBe(true);
    const depositDelete = await apiRequest(
      adminAuth.token,
      'DELETE',
      `/transfers/${arranged.lastMonth.depositTransferId}`,
    );
    expect(errorCode(depositDelete)).toBe('TRANSFER_REFERENCED');

    await driver.openTransfer(arranged.lastMonth.fineTransferId);
    await expect(driver.main().getByTestId('transfer-source-card')).toContainText('Fine');
    await expect(driver.main().getByTestId('transfer-source-card')).toContainText('Handout date');
    await expect(driver.button('Delete transfer')).toHaveCount(0);
    await expect(driver.button('Download PDF')).toBeVisible();
    await page.route(`**/api/v1/transfers/${arranged.lastMonth.fineTransferId}/pdf`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4' }),
    );
    const finePdf = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/transfers/${arranged.lastMonth.fineTransferId}/pdf`) && response.status() === 200,
    );
    await driver.button('Download PDF').click();
    expect((await finePdf).ok()).toBe(true);
    const fineDelete = await apiRequest(adminAuth.token, 'DELETE', `/transfers/${arranged.lastMonth.fineTransferId}`);
    expect(errorCode(fineDelete)).toBe('TRANSFER_REFERENCED');
  });

  test('S10: A committee member reads their organ sales without editing', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const { actors, sales } = await arrangeStandardSales('s10');
    const annaMonday = sales.sales[0]!;
    const dirk = await arrangePerson('s10-dirk', 'Dirk', 'Committee', { type: 'MEMBER' });
    const organFixture = await scenario.arrangeOrganMember({
      email: dirk.user.email,
      organName: 'BAC',
    });
    await scenario.arrangeOrganMember({
      email: actors.anna.user.email,
      organName: 'BAC',
    });
    const dirkAuth = await loginMockViaApi(dirk.user.id);
    const driver = new BackofficeTransactionsTransfersDriver(page);
    await driver.open('/backoffice/login');
    await driver.storeToken(dirkAuth.token);
    const traffic = driver.recordDetailedApiTraffic();
    await driver.openWorkspace();
    await expect(driver.heading('Transactions & transfers', { level: 1 })).toBeVisible();
    await expect(driver.tab('Transactions')).toBeVisible();
    await expect(driver.tab('Transfers')).toHaveCount(0);
    await expect(driver.combobox('Organ')).toBeVisible();
    await expect(driver.main().getByRole('columnheader', { name: 'Share' })).toBeVisible();
    await driver.selectDateRange(MONDAY, MONDAY);
    await expect(driver.transactionLink(annaMonday.transactionId)).toBeVisible();
    await expect(driver.tableRow('€1.00')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-transactions-transfers-s10-committee.png', {
      maskTimestamps: true,
    });
    await driver.transactionLink(annaMonday.transactionId).click();
    await expect(driver.heading(`Transaction #${annaMonday.transactionId}`, { level: 1 })).toBeVisible();
    await expect(driver.sellerCard('Drinks')).toContainText('Cola');
    await expect(driver.sellerCard('Snacks')).toContainText('Crisps');
    await expect(driver.button('Correct')).toHaveCount(0);
    await expect(driver.button('Delete')).toHaveCount(0);
    await expect(driver.main().getByTestId('transaction-invoices-card')).toHaveCount(0);
    await expect(driver.main().getByTestId('entity-history-card')).toHaveCount(0);

    const listRequests = traffic.requests.filter(
      (request) => request.method === 'GET' && request.path === '/transactions',
    );
    expect(listRequests.length).toBeGreaterThan(0);
    for (const request of listRequests) {
      expect(request.searchParams.get('toId')).toBe(String(organFixture.organ.id));
    }
    const detailRequests = traffic.responses.filter(
      (response) => response.path === `/transactions/${annaMonday.transactionId}`,
    );
    expect(detailRequests.length).toBeGreaterThan(0);
    expect(traffic.responses.filter((response) => response.status === 403)).toEqual([]);
    traffic.stop();

    const direct = await apiRequest(dirkAuth.token, 'GET', `/transactions?fromId=${actors.anna.user.id}`);
    expect(direct.status).toBe(403);
  });

  test('S11: Narrow roles see only what they may use', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const narrow = await arrangePerson('s11-narrow', 'Narrow', 'Viewer');
    await scenario.arrangeCustomRole({
      email: narrow.user.email,
      roleName: 'S11 Transaction viewer',
      permissions: ['get:all:Transaction:*'],
    });
    const noAccess = await arrangePerson('s11-none', 'No', 'Access');
    await arrangeAdmin();
    const anna = await arrangePerson('s11-anna', 'Anna', 'Alpha');
    const sales = await scenario.arrangeTillSales({
      sales: [
        {
          buyerEmail: anna.user.email,
          at: at(MONDAY, '10:00'),
          items: [{ product: 'Cola', amount: 1 }],
        },
        {
          buyerEmail: anna.user.email,
          at: at(TUESDAY, '10:00'),
          items: [{ product: 'Crisps', amount: 1 }],
        },
      ],
    });
    const sale = sales.sales[0]!;
    const narrowAuth = await loginLocalViaApi(narrow.credentials.email, narrow.credentials.password);
    const driver = new BackofficeTransactionsTransfersDriver(page);
    await page.route(/\/api\/v1\/transactions\?/, async (route) => {
      const delay = new Promise<void>((resolve) => {
        setTimeout(resolve, 800);
      });
      await delay;
      await route.continue();
    });
    await driver.open('/backoffice/login');
    await driver.storeToken(narrowAuth.token);
    const traffic = driver.recordDetailedApiTraffic();
    await driver.openWorkspace();
    await expect(driver.heading('Transactions & transfers', { level: 1 })).toBeVisible();
    await expect(driver.tab('Transactions')).toBeVisible();
    await expect(driver.tab('Transfers')).toHaveCount(0);
    await expect(driver.main().getByTestId('transactions-filters-card')).toBeVisible();
    const filtersBefore = await driver.main().getByTestId('transactions-filters-card').boundingBox();
    await expect(driver.main().getByTestId('transactions-loading-table')).toBeVisible();
    await expect(driver.transactionLink(sale.transactionId)).toBeVisible();
    const filtersAfter = await driver.main().getByTestId('transactions-filters-card').boundingBox();
    expect(filtersAfter?.width).toBeCloseTo(filtersBefore?.width ?? 0, 0);
    expect(filtersAfter?.x).toBeCloseTo(filtersBefore?.x ?? 0, 0);
    await page.unroute(/\/api\/v1\/transactions\?/);
    await expect(driver.fromDateField()).toBeVisible();
    await expect(driver.untilDateField()).toBeVisible();
    await expect(driver.field('Transaction number')).toBeVisible();
    await expect(driver.combobox('Buyer')).toHaveCount(0);
    await expect(driver.combobox('Seller')).toHaveCount(0);
    await expect(driver.combobox('Cashier')).toHaveCount(0);
    await expect(driver.combobox('Point of sale')).toHaveCount(0);
    await expect(driver.combobox('Product')).toHaveCount(0);
    await driver.transactionLink(sale.transactionId).click();
    await expect(driver.heading(`Transaction #${sale.transactionId}`, { level: 1 })).toBeVisible();
    await expect(driver.button('Correct')).toHaveCount(0);
    await expect(driver.button('Delete')).toHaveCount(0);
    await expect(driver.main().getByTestId('transaction-invoices-card')).toHaveCount(0);
    await expect(driver.main().getByTestId('entity-history-card')).toHaveCount(0);
    traffic.stop();
    const forbiddenPaths = traffic.requests.filter(
      (request) =>
        request.path === '/users' ||
        request.path.startsWith('/pointsofsale') ||
        request.path.startsWith('/products') ||
        request.path.startsWith('/audit-logs') ||
        request.path.startsWith('/transfers'),
    );
    expect(forbiddenPaths).toEqual([]);
    expect(traffic.responses.filter((response) => response.status === 403)).toEqual([]);

    const noAccessAuth = await loginLocalViaApi(noAccess.credentials.email, noAccess.credentials.password);
    await driver.openWithToken(noAccessAuth.token, '/backoffice');
    await expect(driver.heading('No backoffice access', { level: 1 })).toBeVisible();
    await expect(driver.link('Transactions & transfers')).toHaveCount(0);
    await driver.openWorkspace();
    await expect(driver.heading('No backoffice access', { level: 1 })).toBeVisible();
    const directTransactions = await apiRequest(noAccessAuth.token, 'GET', '/transactions?take=1&skip=0');
    expect(directTransactions.status).toBe(403);
    const directTransfers = await apiRequest(noAccessAuth.token, 'GET', '/transfers?take=1&skip=0');
    expect(directTransfers.status).toBe(403);
  });
});
