import { expect, test } from '@playwright/test';
import { BackofficeInvoicesDriver, moneyPattern } from '../../drivers/backoffice-invoices-driver';
import { loginLocalViaApi, loginMockViaApi, scenario } from '../../fixtures/scenario';

function amsterdamDateIso(day: string): string {
  return `${day}T12:00:00.000Z`;
}

function hasRawTranslationKey(text: string): boolean {
  return /\b(?:invoices|users|shell|common|errors|validation)\.[a-z]/i.test(text);
}

test.describe('backoffice/invoices', () => {
  test.beforeAll(async () => {
    await scenario.reset();
  });

  test('S1: An admin searches, filters and pages the invoices directory with URL-synced state', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'inv-s1-admin@sudosos.test',
      firstName: 'InvS1Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const alpha = await scenario.arrangeUser({
      email: 'inv-s1-alpha@sudosos.test',
      firstName: 'InvS1Alpha',
      lastName: 'Company',
      type: 'INVOICE',
    });
    const beta = await scenario.arrangeUser({
      email: 'inv-s1-beta@sudosos.test',
      firstName: 'InvS1Beta',
      lastName: 'Partner',
      type: 'INVOICE',
    });

    await scenario.arrangeInvoice({
      recipientEmail: alpha.user.email,
      reference: 'INV-S1-EARLY',
      description: 'Early March order',
      amountCents: 1100,
      date: amsterdamDateIso('2026-03-10'),
      state: 'CREATED',
    });
    await scenario.arrangeInvoice({
      recipientEmail: alpha.user.email,
      reference: 'INV-S1-MIDDAY',
      description: 'UniqueCateringDesc banquet',
      amountCents: 2450,
      date: amsterdamDateIso('2026-03-15'),
      state: 'SENT',
    });
    await scenario.arrangeInvoice({
      recipientEmail: beta.user.email,
      reference: 'INV-S1-LATE',
      description: 'Late March settlement',
      amountCents: 3300,
      date: amsterdamDateIso('2026-03-20'),
      state: 'PAID',
    });
    await scenario.arrangeInvoice({
      recipientEmail: beta.user.email,
      reference: 'INV-S1-VOID',
      description: 'Cancelled order',
      amountCents: 950,
      date: amsterdamDateIso('2026-03-22'),
      state: 'DELETED',
    });
    await scenario.arrangeInvoice({
      recipientEmail: alpha.user.email,
      reference: 'INV-S1-DRIFT',
      description: 'Historical drifted invoice',
      amountCents: 1500,
      date: amsterdamDateIso('2026-03-25'),
      state: 'SENT',
      driftCents: 150,
    });

    await scenario.arrangeInvoice({
      recipientEmail: alpha.user.email,
      reference: 'INV-S1-PAGE',
      description: 'Pagination batch',
      amountCents: 450,
      date: amsterdamDateIso('2026-02-01'),
      state: 'PAID',
      count: 17,
    });

    const driver = new BackofficeInvoicesDriver(page);
    const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    await driver.open('/backoffice/login');
    await driver.storeToken(adminAuth.token);

    const traffic = driver.recordDetailedApiTraffic();
    await driver.openDirectory();

    await expect(driver.heading('Invoices', { level: 1 })).toBeVisible();
    await expect(
      driver.sidebarNav().getByRole('link', { name: 'Invoices', exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(driver.driftBanner()).toBeVisible();
    await expect(driver.invoiceLink('INV-S1-DRIFT')).toBeVisible();

    await driver.fromInput().fill('2026-03-01');
    await expect(driver.invoiceLink('INV-S1-EARLY')).toBeVisible();
    await expect(driver.invoiceLink('INV-S1-MIDDAY')).toBeVisible();
    await expect(driver.invoiceLink('INV-S1-LATE')).toBeVisible();
    await expect(driver.invoiceLink('INV-S1-VOID')).toBeVisible();
    await expect(driver.overdueBadge(driver.directoryRow('INV-S1-MIDDAY'))).toHaveText('Overdue');
    await expect(driver.overdueBadge(driver.directoryRow('INV-S1-DRIFT'))).toHaveText('Overdue');
    await expect(driver.overdueBadge(driver.directoryRow('INV-S1-EARLY'))).toHaveCount(0);
    await expect(driver.overdueBadge(driver.directoryRow('INV-S1-LATE'))).toHaveCount(0);
    await expect(driver.overdueBadge(driver.directoryRow('INV-S1-VOID'))).toHaveCount(0);

    await driver.saveProofScreenshot('backoffice-invoices-s1-light.png');
    await driver.setColorMode('dark');
    await driver.saveProofScreenshot('backoffice-invoices-s1-dark.png');
    await driver.setColorMode('light');

    await page.setViewportSize({ width: 768, height: 900 });
    await expect(driver.heading('Invoices', { level: 1 })).toBeVisible();
    expect(await driver.hasHorizontalOverflow()).toBe(false);
    await driver.saveProofScreenshot('backoffice-invoices-s1-tablet.png');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(driver.heading('Invoices', { level: 1 })).toBeVisible();
    expect(await driver.hasHorizontalOverflow()).toBe(false);
    await driver.saveProofScreenshot('backoffice-invoices-s1-phone.png');

    await page.setViewportSize({ width: 1280, height: 800 });
    await driver.clearFiltersButton().click();

    const refSearchPromise = driver.waitForApiResponse(
      'GET',
      '/invoices',
      (params) => params.get('search') === 'INV-S1-MIDDAY',
    );
    await driver.searchInput().fill('INV-S1-MIDDAY');
    expect((await refSearchPromise).status()).toBe(200);
    await expect(driver.invoiceLink('INV-S1-MIDDAY')).toBeVisible();
    await expect(driver.directoryRow('INV-S1-EARLY')).toHaveCount(0);
    expect(driver.searchParam('q')).toBe('INV-S1-MIDDAY');

    const descSearchPromise = driver.waitForApiResponse(
      'GET',
      '/invoices',
      (params) => params.get('search') === 'UniqueCateringDesc',
    );
    await driver.searchInput().fill('UniqueCateringDesc');
    expect((await descSearchPromise).status()).toBe(200);
    await expect(driver.invoiceLink('INV-S1-MIDDAY')).toBeVisible();
    await expect(driver.directoryRow('INV-S1-LATE')).toHaveCount(0);

    await driver.clearFiltersButton().click();
    await expect(driver.invoiceLink('INV-S1-DRIFT')).toBeVisible();

    const stateFilterPromise = driver.waitForApiResponse(
      'GET',
      '/invoices',
      (params) => params.get('status') === 'PAID',
    );
    await driver.selectStateOption('Paid');
    expect((await stateFilterPromise).status()).toBe(200);
    await expect(driver.invoiceLink('INV-S1-LATE')).toBeVisible();
    await expect(driver.directoryRow('INV-S1-MIDDAY')).toHaveCount(0);
    expect(driver.searchParam('state')).toBe('PAID');

    const recipientFilterPromise = driver.waitForApiResponse(
      'GET',
      '/invoices',
      (params) =>
        params.get('status') === 'PAID' && params.get('toId') === String(beta.user.id),
    );
    await driver.pickRecipient('InvS1Beta', /InvS1Beta Partner/);
    expect((await recipientFilterPromise).status()).toBe(200);
    await expect(driver.invoiceLink('INV-S1-LATE')).toBeVisible();
    await expect(driver.directoryRow('INV-S1-PAGE-02')).toHaveCount(0);
    expect(driver.searchParam('toId')).toBe(String(beta.user.id));

    await driver.clearFiltersButton().click();

    await driver.fromInput().fill('2026-03-15');
    const sameDayPromise = driver.waitForApiResponse(
      'GET',
      '/invoices',
      (params) =>
        params.get('fromDate') === '2026-03-14T23:00:00.000Z' &&
        params.get('tillDate') === '2026-03-15T23:00:00.000Z',
    );
    await driver.tillInput().fill('2026-03-15');
    expect((await sameDayPromise).status()).toBe(200);
    await expect(driver.invoiceLink('INV-S1-MIDDAY')).toBeVisible();
    await expect(driver.directoryRow('INV-S1-EARLY')).toHaveCount(0);
    await expect(driver.directoryRow('INV-S1-LATE')).toHaveCount(0);
    expect(driver.searchParam('from')).toBe('2026-03-15');
    expect(driver.searchParam('till')).toBe('2026-03-15');

    await driver.reload();
    await expect(driver.invoiceLink('INV-S1-MIDDAY')).toBeVisible();
    await expect(driver.directoryRow('INV-S1-EARLY')).toHaveCount(0);
    expect(driver.searchParam('from')).toBe('2026-03-15');
    expect(driver.searchParam('till')).toBe('2026-03-15');

    await driver.clearFiltersButton().click();
    await expect(driver.pagination()).toContainText('Page 1 of 2');
    const pageTwoPromise = driver.waitForApiResponse(
      'GET',
      '/invoices',
      (params) => params.get('skip') === '20' && params.get('take') === '20',
    );
    await driver.pagination().getByRole('button', { name: 'Next', exact: true }).click();
    expect((await pageTwoPromise).status()).toBe(200);
    await expect(driver.pagination()).toContainText('Page 2 of 2');
    expect(driver.searchParam('page')).toBe('2');

    await driver.reload();
    await expect(driver.pagination()).toContainText('Page 2 of 2');
    expect(driver.searchParam('page')).toBe('2');

    traffic.stop();
    expect(traffic.responses.filter((res) => res.status >= 400)).toEqual([]);
  });

  test('S2: An admin sets billing defaults on an invoice account and creates an invoice with live VAT totals', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'inv-s2-admin@sudosos.test',
      firstName: 'InvS2Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const invoiceAccount = await scenario.arrangeUser({
      email: 'inv-s2-account@sudosos.test',
      firstName: 'InvS2Acme',
      lastName: 'Billing',
      type: 'INVOICE',
      canGoIntoDebt: true,
    });
    const inactiveMember = await scenario.arrangeUser({
      email: 'inv-s2-alumnus@sudosos.test',
      firstName: 'InvS2Alumni',
      lastName: 'Member',
      type: 'MEMBER',
      inactive: true,
    });

    await scenario.arrangeInvoice({
      recipientEmail: invoiceAccount.user.email,
      reference: 'INV-S2-PRIOR',
      description: 'Previous settled invoice',
      amountCents: 500,
      date: amsterdamDateIso('2026-04-10'),
      state: 'PAID',
    });

    const multiVatSale = await scenario.arrangeInvoiceSale({
      buyerEmail: invoiceAccount.user.email,
      sellerOrganName: 'InvS2Canteen',
      posName: 'InvS2 Bar',
      createdAt: amsterdamDateIso('2026-05-10'),
      items: [
        { rate: 0, priceCents: 500, qty: 1, name: 'Keg Deposit' },
        { rate: 9, priceCents: 120, qty: 2, name: 'Sparkling Soda' },
        { rate: 21, priceCents: 100, qty: 3, name: 'Craft Snack' },
      ],
    });
    const secondSale = await scenario.arrangeInvoiceSale({
      buyerEmail: invoiceAccount.user.email,
      sellerOrganName: 'InvS2Canteen',
      posName: 'InvS2 Bar',
      createdAt: amsterdamDateIso('2026-05-12'),
      items: [{ rate: 21, priceCents: 200, qty: 1, name: 'Event Poster' }],
    });
    const terminalSale = await scenario.arrangeInvoiceSale({
      buyerEmail: invoiceAccount.user.email,
      sellerOrganName: 'InvS2Canteen',
      posName: 'InvS2 Bar',
      createdAt: amsterdamDateIso('2026-05-12'),
      items: [{ rate: 21, priceCents: 999, qty: 1, name: 'Terminal Coffee' }],
      paidByTerminal: true,
    });

    const beforeInvoice = await scenario.inspectInvoice({
      recipientEmail: invoiceAccount.user.email,
    });
    const balanceBefore = beforeInvoice.recipientBalanceCents ?? 0;

    const driver = new BackofficeInvoicesDriver(page);
    await driver.signInAs(
      admin.credentials.email,
      admin.credentials.password,
      `/backoffice/users/${invoiceAccount.user.id}?tab=invoicing`,
    );

    await expect(driver.heading('InvS2Acme Billing', { level: 1 })).toBeVisible();
    await expect(driver.tab('Invoicing')).toHaveAttribute('aria-selected', 'true');
    const invoicingCard = driver.userInvoicingCard();
    await invoicingCard.getByLabel('Street', { exact: true }).fill('MetaForum 1');
    await invoicingCard.getByLabel('Postal code', { exact: true }).fill('5612 AZ');
    await invoicingCard.getByLabel('City', { exact: true }).fill('Eindhoven');
    await invoicingCard.getByLabel('Country', { exact: true }).fill('Netherlands');
    await driver.setCheckbox(
      invoicingCard.getByRole('checkbox', { name: 'Automatic invoicing', exact: true }),
      true,
    );

    const saveDefaultsPromise = driver.waitForApiResponse(
      'PUT',
      `/invoices/users/${invoiceAccount.user.id}`,
    );
    await invoicingCard.getByRole('button', { name: 'Save changes', exact: true }).click();
    const saveDefaultsResponse = await saveDefaultsPromise;
    expect(saveDefaultsResponse.status()).toBe(200);
    expect(JSON.parse(saveDefaultsResponse.request().postData() ?? '{}')).toEqual({
      street: 'MetaForum 1',
      postalCode: '5612 AZ',
      city: 'Eindhoven',
      country: 'Netherlands',
      automatic: true,
    });
    await expect(invoicingCard.getByRole('button', { name: 'Clear billing details', exact: true })).toBeVisible();
    await driver.saveProofScreenshot('backoffice-invoices-s2-user-invoicing-tab.png');

    await driver.openDirectory();
    await expect(driver.heading('Invoices', { level: 1 })).toBeVisible();
    await driver.toInvoiceTab().click();
    await expect(driver.toInvoiceTab()).toHaveAttribute('aria-selected', 'true');
    expect(driver.searchParam('tab')).toBe('todo');
    const todoRow = driver.toInvoiceRow('InvS2Acme Billing');
    await expect(todoRow).toBeVisible();
    await expect(todoRow).toContainText(moneyPattern(balanceBefore));

    const defaultsPromise = driver.waitForApiResponse(
      'GET',
      `/invoices/users/${invoiceAccount.user.id}`,
    );
    const eligiblePromise = driver.waitForApiResponse(
      'GET',
      '/invoices/eligible-transactions',
      (params) => params.get('forId') === String(invoiceAccount.user.id),
    );
    await todoRow.getByRole('button', { name: 'Create invoice', exact: true }).click();
    expect((await defaultsPromise).status()).toBe(200);
    expect((await eligiblePromise).status()).toBe(200);

    await expect(driver.heading('New invoice', { level: 1 })).toBeVisible();
    expect(driver.pathname()).toBe('/backoffice/invoices/new');
    expect(driver.searchParam('recipientId')).toBe(String(invoiceAccount.user.id));
    expect(driver.searchParam('from')).toBe('todo');
    await expect(driver.datePresetButton('All uninvoiced')).toHaveAttribute('aria-pressed', 'true');
    await expect(driver.datePresetButton('Since last invoice')).toBeVisible();
    await expect(driver.datePresetButton('Custom dates')).toHaveAttribute('aria-pressed', 'false');
    await expect(driver.eligibleCard().getByTestId('last-invoice-hint')).toContainText(
      'INV-S2-PRIOR',
    );
    await expect(driver.billingCard()).toContainText('Latest: INV-S2-PRIOR');

    await expect(driver.field('Addressee')).toHaveValue('InvS2Acme Billing');
    await expect(driver.field('Street')).toHaveValue('MetaForum 1');
    await expect(driver.field('Postal code')).toHaveValue('5612 AZ');
    await expect(driver.field('City')).toHaveValue('Eindhoven');
    await expect(driver.field('Country')).toHaveValue('Netherlands');

    await expect(driver.eligibleSummary()).toBeVisible();
    await expect(driver.matchedSpan()).toHaveText(
      /(?:May 10, 2026 - May 12, 2026|10 May 2026 - 12 May 2026)/,
    );
    await expect(driver.itemsSummary()).toHaveText('4 items \u00B7 2 purchases');
    await expect(driver.itemsToggleButton()).toHaveText('Items (4)');
    await expect(driver.itemsToggleButton()).toHaveAttribute('aria-expanded', 'false');
    await expect(driver.eligibleCard()).not.toContainText('Dates & purchases');
    await expect(driver.aggregatedLinesPreview()).not.toBeVisible();
    await expect(driver.datesPanel()).not.toBeVisible();
    await expect(driver.eligibleCard()).not.toContainText('Terminal Coffee');

    const totalsCard = driver.totalsCard();
    await expect(driver.vatRow(totalsCard, '0%')).toContainText(moneyPattern(500));
    await expect(driver.vatRow(totalsCard, '9%')).toContainText(moneyPattern(220));
    await expect(driver.vatRow(totalsCard, '9%')).toContainText(moneyPattern(20));
    await expect(driver.vatRow(totalsCard, '9%')).toContainText(moneyPattern(240));
    await expect(driver.vatRow(totalsCard, '21%')).toContainText(moneyPattern(414));
    await expect(driver.vatRow(totalsCard, '21%')).toContainText(moneyPattern(86));
    await expect(driver.vatRow(totalsCard, '21%')).toContainText(moneyPattern(500));
    await expect(driver.vatRow(totalsCard, 'Total')).toContainText(moneyPattern(1134));
    await expect(driver.vatRow(totalsCard, 'Total')).toContainText(moneyPattern(106));
    await expect(driver.vatRow(totalsCard, 'Total')).toContainText(moneyPattern(1240));

    await driver.fillBillingFields({
      reference: 'INV-S2-CREATED',
      description: 'Committee refreshments',
      attention: 'Treasurer',
    });
    await driver.field('Attention (optional)').blur();

    await driver.saveProofScreenshot('backoffice-invoices-s2-create.png', {
      maskTimestamps: true,
    });

    await driver.itemsToggleButton().click();
    await expect(driver.itemsToggleButton()).toHaveAttribute('aria-expanded', 'true');
    const preview = driver.aggregatedLinesPreview();
    await expect(preview).toBeVisible();
    const previewRows = preview.getByRole('row');
    await expect(previewRows.nth(1)).toContainText('Keg Deposit');
    await expect(previewRows.nth(2)).toContainText('Craft Snack');
    await expect(previewRows.nth(3)).toContainText('Sparkling Soda');
    await expect(previewRows.nth(4)).toContainText('Event Poster');

    await driver.aggregatedLineButton(/Keg Deposit/).click();
    await expect(driver.itemTransactionsRow()).toBeVisible();
    await expect(driver.itemTransactionsRow()).toContainText('InvS2 Bar');
    await expect(driver.itemTransactionsRow()).toContainText('also includes');
    await expect(driver.purchaseCheckbox(multiVatSale.transactionId)).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(driver.purchaseCheckbox(terminalSale.transactionId)).toHaveCount(0);

    await driver.aggregatedLineButton(/Event Poster/).click();
    await expect(driver.itemTransactionsRow()).toBeVisible();
    await expect(driver.purchaseCheckbox(secondSale.transactionId)).toBeVisible();
    await expect(driver.purchaseCheckbox(secondSale.transactionId)).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(driver.itemTransactionsRow()).not.toContainText('also includes');

    await driver.purchaseCheckbox(secondSale.transactionId).click();
    await expect(driver.purchaseCheckbox(secondSale.transactionId)).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(driver.itemsSummary()).toHaveText('3 items \u00B7 1 of 2 purchases (1 excluded)');
    await expect(driver.matchedSpan()).toHaveText(/(?:May 10, 2026|10 May 2026)/);
    await expect(driver.aggregatedLineButton(/Event Poster/)).toBeVisible();
    await expect(driver.vatRow(totalsCard, '0%')).toContainText(moneyPattern(500));
    await expect(driver.vatRow(totalsCard, '9%')).toContainText(moneyPattern(220));
    await expect(driver.vatRow(totalsCard, '9%')).toContainText(moneyPattern(20));
    await expect(driver.vatRow(totalsCard, '9%')).toContainText(moneyPattern(240));
    await expect(driver.vatRow(totalsCard, '21%')).toContainText(moneyPattern(249));
    await expect(driver.vatRow(totalsCard, '21%')).toContainText(moneyPattern(51));
    await expect(driver.vatRow(totalsCard, '21%')).toContainText(moneyPattern(300));
    await expect(driver.vatRow(totalsCard, 'Total')).toContainText(moneyPattern(969));
    await expect(driver.vatRow(totalsCard, 'Total')).toContainText(moneyPattern(71));
    await expect(driver.vatRow(totalsCard, 'Total')).toContainText(moneyPattern(1040));

    await driver.purchaseCheckbox(secondSale.transactionId).click();
    await expect(driver.purchaseCheckbox(secondSale.transactionId)).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(driver.itemsSummary()).toHaveText('4 items \u00B7 2 purchases');
    await expect(driver.vatRow(totalsCard, 'Total')).toContainText(moneyPattern(1240));

    await driver.datePresetButton('Custom dates').click();
    await expect(driver.datePresetButton('All uninvoiced')).toHaveAttribute('aria-pressed', 'false');
    await expect(driver.datePresetButton('Custom dates')).toHaveAttribute('aria-pressed', 'true');
    await expect(driver.itemsToggleButton()).toHaveAttribute('aria-expanded', 'true');
    await expect(driver.datesPanel()).toBeVisible();
    await expect(driver.datesPanel().getByRole('table')).toHaveCount(0);
    await expect(driver.itemsSummary()).toHaveText('0 items \u00B7 0 of 2 purchases included');
    await expect(driver.vatRow(totalsCard, 'Total')).toContainText(moneyPattern(0));
    await expect(driver.fromInput()).toHaveValue('2026-05-10');
    await expect(driver.tillInput()).toHaveValue('2026-05-12');

    await expect(driver.purchaseHeatmap()).toBeVisible();
    const firstBucket = driver.heatmapBucket('2026-05-10');
    const secondBucket = driver.heatmapBucket('2026-05-12');
    await expect(firstBucket).toHaveAttribute('aria-pressed', 'false');
    await expect(secondBucket).toHaveAttribute('aria-pressed', 'false');

    await firstBucket.click();
    await expect(firstBucket).toHaveAttribute('aria-pressed', 'true');
    await expect(secondBucket).toHaveAttribute('aria-pressed', 'false');
    await expect(driver.itemsSummary()).toHaveText('3 items \u00B7 1 of 2 purchases (1 excluded)');
    await expect(driver.vatRow(totalsCard, 'Total')).toContainText(moneyPattern(1040));

    await expect(driver.itemsToggleButton()).toHaveAttribute('aria-expanded', 'true');
    await expect(driver.datePresetButton('Custom dates')).toHaveAttribute('aria-pressed', 'true');
    await expect(driver.datesPanel()).toBeVisible();
    await expect(driver.aggregatedLinesPreview()).toBeVisible();
    await expect(driver.itemsSummary()).toHaveText('3 items \u00B7 1 of 2 purchases (1 excluded)');
    await expect(firstBucket).toHaveAttribute('aria-pressed', 'true');
    await expect(secondBucket).toHaveAttribute('aria-pressed', 'false');

    await secondBucket.click();
    await expect(secondBucket).toHaveAttribute('aria-pressed', 'true');
    await expect(driver.itemsSummary()).toHaveText('4 items \u00B7 2 purchases');
    await expect(driver.vatRow(totalsCard, 'Total')).toContainText(moneyPattern(1240));

    const sinceLastPromise = driver.waitForApiResponse(
      'GET',
      '/invoices/eligible-transactions',
      (params) =>
        params.get('forId') === String(invoiceAccount.user.id) &&
        params.get('fromDate') === '2026-04-10T22:00:00.000Z',
    );
    await driver.datePresetButton('Since last invoice').click();
    expect((await sinceLastPromise).status()).toBe(200);
    await expect(driver.datePresetButton('Since last invoice')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(driver.datePresetButton('Custom dates')).toHaveAttribute('aria-pressed', 'false');
    await expect(driver.datesPanel()).not.toBeVisible();
    await expect(driver.vatRow(totalsCard, 'Total')).toContainText(moneyPattern(1240));

    const createPromise = driver.waitForApiResponse('POST', '/invoices');
    await driver.button('Create invoice').click();
    const createResponse = await createPromise;
    expect(createResponse.status()).toBe(201);
    const created = (await createResponse.json()) as { id: number };

    await expect(driver.heading('INV-S2-CREATED', { level: 1 })).toBeVisible();
    expect(driver.pathname()).toBe(`/backoffice/invoices/${created.id}`);
    await expect(driver.backToTodoLink()).toBeVisible();
    await driver.backToTodoLink().click();
    expect(driver.pathname()).toBe('/backoffice/invoices');
    expect(driver.searchParam('tab')).toBe('todo');
    await expect(driver.toInvoiceCard()).toBeVisible();

    const inspected = await scenario.inspectInvoice({ invoiceId: created.id });
    expect(inspected.invoice?.state).toBe('CREATED');
    expect(inspected.invoice?.transferCents).toBe(1240);
    expect(inspected.invoice?.linkedRowCount).toBe(4);
    expect(inspected.invoice?.recipientBalanceCents).toBe(balanceBefore + 1240);

    await driver.openCreate();
    await driver.pickRecipient('InvS2Alumni', /InvS2Alumni Member/);
    await expect(driver.datePresetButton('This month')).toHaveAttribute('aria-pressed', 'true');
    await expect(driver.eligibleCard()).toContainText('Inactive');
    await expect(driver.eligibleCard()).toContainText('No unpaid purchases in this period.');

    await driver.pickRecipient('InvS2Acme', /InvS2Acme Billing/);
    await expect(driver.datePresetButton('All uninvoiced')).toHaveAttribute('aria-pressed', 'true');
    await expect(driver.eligibleCard()).toContainText('No unpaid purchases in this period.');
    await driver.datePresetButton('Custom dates').click();
    await expect(driver.datesPanel()).toBeVisible();
    await expect(driver.fromInput()).toHaveValue('');
    expect(inactiveMember.user.active).toBe(false);
  });

  test('S3: An admin edits a created invoice, hits the unsaved-changes guard, and moves it from sent to paid', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'inv-s3-admin@sudosos.test',
      firstName: 'InvS3Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const recipient = await scenario.arrangeUser({
      email: 'inv-s3-recipient@sudosos.test',
      firstName: 'InvS3Beta',
      lastName: 'Org',
      type: 'INVOICE',
    });
    const sale = await scenario.arrangeInvoiceSale({
      buyerEmail: recipient.user.email,
      items: [
        { rate: 9, priceCents: 350, qty: 2, name: 'Lunch Box' },
        { rate: 21, priceCents: 1250, qty: 1, name: 'Room Rental' },
      ],
    });
    const invoice = await scenario.arrangeInvoice({
      recipientEmail: recipient.user.email,
      reference: 'INV-S3-EDIT',
      description: 'Original seminar invoice',
      transactionIds: [sale.transactionId],
      date: amsterdamDateIso('2026-03-15'),
      state: 'CREATED',
    });

    const driver = new BackofficeInvoicesDriver(page);
    await driver.signInAs(
      admin.credentials.email,
      admin.credentials.password,
      `/backoffice/invoices/${invoice.invoiceId}`,
    );

    await expect(driver.heading('INV-S3-EDIT', { level: 1 })).toBeVisible();
    await expect(driver.button('Save changes')).toBeDisabled();
    await expect(driver.detailOverdueBadge()).toHaveCount(0);
    await driver.saveProofScreenshot('backoffice-invoices-s3-detail.png');

    await driver.fillBillingFields({
      description: 'Updated seminar invoice',
      attention: 'Board Treasurer',
      street: 'Den Dolech 2',
    });
    await expect(driver.button('Save changes')).toBeEnabled();

    await driver.sidebarNav().getByRole('link', { name: 'Invoices', exact: true }).click();
    const unsavedDialog = driver.dialog('Leave without saving?');
    await expect(unsavedDialog).toBeVisible();
    await unsavedDialog.getByRole('button', { name: 'Stay', exact: true }).click();
    await expect(unsavedDialog).toHaveCount(0);
    expect(driver.pathname()).toBe(`/backoffice/invoices/${invoice.invoiceId}`);
    await expect(driver.field('Description')).toHaveValue('Updated seminar invoice');

    const savePromise = driver.waitForApiResponse('PATCH', `/invoices/${invoice.invoiceId}`);
    await driver.button('Save changes').click();
    const saveResponse = await savePromise;
    expect(saveResponse.status()).toBe(200);
    await expect(driver.button('Save changes')).toBeDisabled();

    const afterSave = await scenario.inspectInvoice({ invoiceId: invoice.invoiceId });
    expect(afterSave.invoice?.description).toBe('Updated seminar invoice');
    expect(afterSave.invoice?.attention).toBe('Board Treasurer');
    expect(afterSave.invoice?.street).toBe('Den Dolech 2');

    const sentPromise = driver.waitForApiResponse('PATCH', `/invoices/${invoice.invoiceId}`);
    await driver.button('Mark as sent').click();
    const sentResponse = await sentPromise;
    expect(sentResponse.status()).toBe(200);
    expect(JSON.parse(sentResponse.request().postData() ?? '{}')).toEqual({ state: 'SENT' });

    await expect(driver.summaryCard()).toContainText('Sent');
    await expect(driver.detailOverdueBadge()).toBeVisible();
    await expect(driver.detailOverdueBadge()).toHaveText(/^Overdue \(\d+ days?\)$/);
    await expect(
      driver.formCard().getByText('This invoice has been sent, so its details can no longer be changed.'),
    ).toBeVisible();
    await expect(driver.field('Description')).toBeDisabled();
    await expect(driver.button('Save changes')).toHaveCount(0);
    await expect(driver.button('Mark as paid')).toBeEnabled();
    await expect(driver.button('Cancel invoice')).toBeEnabled();

    const afterSent = await scenario.inspectInvoice({ invoiceId: invoice.invoiceId });
    expect(afterSent.invoice?.state).toBe('SENT');

    const paidPromise = driver.waitForApiResponse('PATCH', `/invoices/${invoice.invoiceId}`);
    await driver.button('Mark as paid').click();
    const paidResponse = await paidPromise;
    expect(paidResponse.status()).toBe(200);
    expect(JSON.parse(paidResponse.request().postData() ?? '{}')).toEqual({ state: 'PAID' });

    await expect(driver.summaryCard()).toContainText('Paid');
    await expect(driver.detailOverdueBadge()).toHaveCount(0);
    await expect(
      driver.formCard().getByText('This invoice is paid, so its details can no longer be changed.'),
    ).toBeVisible();
    await expect(driver.field('Description')).toBeDisabled();
    await expect(driver.button('Mark as paid')).toHaveCount(0);
    await expect(driver.button('Cancel invoice')).toHaveCount(0);

    const afterPaid = await scenario.inspectInvoice({ invoiceId: invoice.invoiceId });
    expect(afterPaid.invoice?.state).toBe('PAID');
  });

  test('S4: Cancelling a sent invoice records a reversal transfer, preserves its lines, and frees the purchases', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'inv-s4-admin@sudosos.test',
      firstName: 'InvS4Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const recipient = await scenario.arrangeUser({
      email: 'inv-s4-recipient@sudosos.test',
      firstName: 'InvS4Gamma',
      lastName: 'Club',
      type: 'INVOICE',
    });
    const sale = await scenario.arrangeInvoiceSale({
      buyerEmail: recipient.user.email,
      items: [{ rate: 21, priceCents: 1850, qty: 1, name: 'Preserved Audio Kit' }],
    });
    const invoice = await scenario.arrangeInvoice({
      recipientEmail: recipient.user.email,
      reference: 'INV-S4-CANCEL',
      description: 'Cancellable order',
      transactionIds: [sale.transactionId],
      state: 'SENT',
    });

    const beforeCancel = await scenario.inspectInvoice({ invoiceId: invoice.invoiceId });
    const balanceBefore = beforeCancel.invoice?.recipientBalanceCents ?? 0;

    const driver = new BackofficeInvoicesDriver(page);
    await driver.signInAs(
      admin.credentials.email,
      admin.credentials.password,
      `/backoffice/invoices/${invoice.invoiceId}`,
    );

    await expect(driver.heading('INV-S4-CANCEL', { level: 1 })).toBeVisible();
    await driver.button('Cancel invoice').click();
    const cancelDialog = driver.dialog('Cancel this invoice?');
    await expect(cancelDialog).toBeVisible();
    await expect(cancelDialog).toContainText('InvS4Gamma Club');
    await expect(cancelDialog).toContainText(moneyPattern(1850));

    const deletePromise = driver.waitForApiResponse('DELETE', `/invoices/${invoice.invoiceId}`);
    await cancelDialog.getByRole('button', { name: 'Cancel the invoice', exact: true }).click();
    expect((await deletePromise).status()).toBe(204);
    await expect(cancelDialog).toHaveCount(0);

    await expect(driver.summaryCard()).toContainText('Deleted');
    await expect(driver.summaryCard()).toContainText('Reversal');
    await expect(driver.summaryCard()).toContainText(moneyPattern(1850));

    await driver.openTab('Entries');
    await expect(
      page.getByText(
        'This invoice was cancelled. These lines were saved when the invoice was cancelled, and the original transactions can be invoiced again.',
      ),
    ).toBeVisible();
    await expect(
      page.getByRole('cell', { name: 'Preserved Audio Kit', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Source transactions', { exact: true })).toHaveCount(0);

    const afterCancel = await scenario.inspectInvoice({ invoiceId: invoice.invoiceId });
    expect(afterCancel.invoice?.state).toBe('DELETED');
    expect(afterCancel.invoice?.creditTransferCents).toBe(1850);
    expect(afterCancel.invoice?.linkedRowCount).toBe(0);
    expect(afterCancel.invoice?.deletedEntryCount).toBe(1);
    expect(afterCancel.invoice?.recipientBalanceCents).toBe(balanceBefore - 1850);

    await driver.openCreate();
    await driver.pickRecipient('InvS4Gamma', /InvS4Gamma Club/);
    await expect(driver.itemsSummary()).toHaveText('1 item \u00B7 1 purchase');
    await driver.itemsToggleButton().click();
    await expect(driver.aggregatedLinesPreview()).toContainText('Preserved Audio Kit');
    await driver.aggregatedLineButton(/Preserved Audio Kit/).click();
    await expect(driver.purchaseCheckbox(sale.transactionId)).toBeVisible();
    await expect(driver.purchaseCheckbox(sale.transactionId)).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('S5: An admin previews a draft PDF, downloads and regenerates invoice PDFs, and sees clean errors when compilation fails', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'inv-s5-admin@sudosos.test',
      firstName: 'InvS5Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const recipient = await scenario.arrangeUser({
      email: 'inv-s5-recipient@sudosos.test',
      firstName: 'InvS5Delta',
      lastName: 'Press',
      type: 'INVOICE',
    });
    await scenario.arrangeInvoiceSale({
      buyerEmail: recipient.user.email,
      items: [{ rate: 21, priceCents: 600, qty: 1, name: 'Draft Flyer' }],
    });
    const activeInvoice = await scenario.arrangeInvoice({
      recipientEmail: recipient.user.email,
      reference: 'INV-S5-ACTIVE',
      description: 'Active PDF invoice',
      amountCents: 1200,
      state: 'SENT',
    });
    const deletedInvoice = await scenario.arrangeInvoice({
      recipientEmail: recipient.user.email,
      reference: 'INV-S5-DELETED',
      description: 'Cancelled PDF invoice',
      amountCents: 800,
      state: 'DELETED',
    });
    const failingInvoice = await scenario.arrangeInvoice({
      recipientEmail: recipient.user.email,
      reference: 'INV-S5-PDF-STUB-FAIL',
      description: 'Failing PDF invoice',
      amountCents: 500,
      state: 'CREATED',
    });

    const beforePreview = await scenario.inspectInvoice();

    const driver = new BackofficeInvoicesDriver(page);
    await driver.signInAs(
      admin.credentials.email,
      admin.credentials.password,
      '/backoffice/invoices/new',
    );

    await driver.pickRecipient('InvS5Delta', /InvS5Delta Press/);
    await expect(driver.eligibleSummary()).toBeVisible();
    await driver.itemsToggleButton().click();
    await expect(driver.aggregatedLinesPreview()).toContainText('Draft Flyer');
    await expect(driver.vatRow(driver.totalsCard(), 'Total')).toContainText(moneyPattern(1400));
    await driver.fillBillingFields({
      reference: 'INV-S5-DRAFT',
      description: 'Stateless draft preview',
      addressee: 'InvS5Delta Press',
      street: 'Groene Loper 5',
      postalCode: '5612 AE',
      city: 'Eindhoven',
      country: 'Netherlands',
    });

    const previewResponsePromise = driver.waitForApiResponse('POST', '/invoices/preview');
    await driver.button('Preview PDF').click();
    const previewResponse = await previewResponsePromise;
    expect(previewResponse.status()).toBe(200);
    expect(previewResponse.headers()['content-type']).toMatch(/^application\/pdf/);
    expect((await previewResponse.body()).subarray(0, 8).toString('ascii')).toContain('%PDF-1.4');

    const previewDialog = driver.dialog('Invoice preview');
    await expect(previewDialog).toBeVisible();
    await expect(previewDialog.locator('iframe[title="Invoice preview PDF"]')).toHaveAttribute(
      'src',
      /^blob:/,
    );

    const afterPreview = await scenario.inspectInvoice();
    expect(afterPreview.totalInvoiceCount).toBe(beforePreview.totalInvoiceCount);
    expect(afterPreview.totalTransferCount).toBe(beforePreview.totalTransferCount);

    await previewDialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(previewDialog).toHaveCount(0);

    await driver.field('Reference').fill('PDF-STUB-FAIL-DRAFT');
    const failedPreviewPromise = driver.waitForApiResponse('POST', '/invoices/preview');
    await driver.button('Preview PDF').click();
    expect((await failedPreviewPromise).status()).toBe(502);
    await expect(
      driver.totalsCard().getByRole('alert'),
    ).toContainText('The PDF service could not make this invoice. Try again in a moment.');

    await driver.openDetail(activeInvoice.invoiceId);
    await expect(driver.heading('INV-S5-ACTIVE', { level: 1 })).toBeVisible();

    const activeDownload = await driver.triggerPdfDownload(
      'Download PDF',
      activeInvoice.invoiceId,
      false,
    );
    expect(activeDownload.response.status()).toBe(200);
    expect(activeDownload.response.headers()['content-type']).toMatch(/^application\/pdf/);
    expect(activeDownload.download.suggestedFilename()).toBe(
      `invoice-${activeInvoice.invoiceId}.pdf`,
    );
    expect(activeDownload.body.subarray(0, 8).toString('ascii')).toContain('%PDF-1.4');

    const inspectedActiveDownload = await scenario.inspectInvoice({
      invoiceId: activeInvoice.invoiceId,
    });
    expect(inspectedActiveDownload.invoice?.pdfDownloadName).toBeTruthy();
    expect(inspectedActiveDownload.invoice?.pdfHash).toBeTruthy();

    const activeRegen = await driver.triggerPdfDownload(
      'Regenerate PDF',
      activeInvoice.invoiceId,
      true,
    );
    expect(activeRegen.response.status()).toBe(200);
    expect(activeRegen.body.subarray(0, 8).toString('ascii')).toContain('%PDF-1.4');

    const inspectedActiveRegen = await scenario.inspectInvoice({
      invoiceId: activeInvoice.invoiceId,
    });
    expect(inspectedActiveRegen.invoice?.pdfDownloadName).toBeTruthy();
    expect(inspectedActiveRegen.invoice?.pdfHash).toBeTruthy();
    expect(inspectedActiveRegen.invoice?.pdfDownloadName).not.toBe(
      inspectedActiveDownload.invoice?.pdfDownloadName,
    );

    await driver.openDetail(deletedInvoice.invoiceId);
    await expect(driver.heading('INV-S5-DELETED', { level: 1 })).toBeVisible();

    const deletedDownload = await driver.triggerPdfDownload(
      'Download PDF',
      deletedInvoice.invoiceId,
      false,
    );
    expect(deletedDownload.response.status()).toBe(200);
    expect(deletedDownload.body.subarray(0, 8).toString('ascii')).toContain('%PDF-1.4');

    const inspectedDeletedDownload = await scenario.inspectInvoice({
      invoiceId: deletedInvoice.invoiceId,
    });
    expect(inspectedDeletedDownload.invoice?.pdfDownloadName).toBeTruthy();
    expect(inspectedDeletedDownload.invoice?.pdfHash).toBeTruthy();

    const deletedRegen = await driver.triggerPdfDownload(
      'Regenerate PDF',
      deletedInvoice.invoiceId,
      true,
    );
    expect(deletedRegen.response.status()).toBe(200);
    expect(deletedRegen.body.subarray(0, 8).toString('ascii')).toContain('%PDF-1.4');

    const inspectedDeletedRegen = await scenario.inspectInvoice({
      invoiceId: deletedInvoice.invoiceId,
    });
    expect(inspectedDeletedRegen.invoice?.pdfDownloadName).toBeTruthy();
    expect(inspectedDeletedRegen.invoice?.pdfHash).toBeTruthy();
    expect(inspectedDeletedRegen.invoice?.pdfDownloadName).not.toBe(
      inspectedDeletedDownload.invoice?.pdfDownloadName,
    );

    await driver.openDetail(failingInvoice.invoiceId);
    await expect(driver.heading('INV-S5-PDF-STUB-FAIL', { level: 1 })).toBeVisible();
    const failDownloadPromise = driver.waitForApiResponse(
      'GET',
      `/invoices/${failingInvoice.invoiceId}/pdf/download`,
    );
    await driver.button('Download PDF').click();
    expect((await failDownloadPromise).status()).toBe(502);
    await expect(driver.alert()).toContainText(
      'The PDF service could not make this invoice. Try again in a moment.',
    );
  });

  test('S6: A historical invoice with transfer drift surfaces the directory banner and shows the exact delta in Overview', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'inv-s6-admin@sudosos.test',
      firstName: 'InvS6Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const recipient = await scenario.arrangeUser({
      email: 'inv-s6-recipient@sudosos.test',
      firstName: 'InvS6Drift',
      lastName: 'Account',
      type: 'INVOICE',
    });
    const drifted = await scenario.arrangeInvoice({
      recipientEmail: recipient.user.email,
      reference: 'INV-S6-DRIFT-250',
      description: 'Legacy drifted transfer',
      amountCents: 1000,
      state: 'SENT',
      driftCents: 250,
    });

    const driver = new BackofficeInvoicesDriver(page);
    await driver.signInAs(admin.credentials.email, admin.credentials.password);

    const banner = driver.driftBanner();
    await expect(banner).toBeVisible();
    await banner.getByRole('button', { name: 'Show invoices', exact: true }).click();
    const driftLink = banner.getByRole('link', { name: 'INV-S6-DRIFT-250', exact: true });
    await expect(driftLink).toBeVisible();
    await driftLink.click();

    await expect(driver.heading('INV-S6-DRIFT-250', { level: 1 })).toBeVisible();
    expect(driver.pathname()).toBe(`/backoffice/invoices/${drifted.invoiceId}`);
    await expect(driver.detailDriftAlert()).toBeVisible();
    await expect(driver.detailDriftAlert()).toContainText(moneyPattern(250));
    await expect(driver.detailDriftAlert()).toContainText('more than the lines add up to.');

    const inspectedDrifted = await scenario.inspectInvoice({ invoiceId: drifted.invoiceId });
    expect(inspectedDrifted.invoice?.state).toBe('SENT');
    expect(inspectedDrifted.invoice?.transferCents).toBe(1250);
    expect(inspectedDrifted.invoice?.linkedRowCount).toBe(1);
    expect(inspectedDrifted.invoice?.recipientBalanceCents).toBe(250);
  });

  test('S7: Regular users, committee sellers and invoice accounts cannot open Invoices or see the Invoicing tab', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const targetInvoiceAccount = await scenario.arrangeUser({
      email: 'inv-s7-target@sudosos.test',
      firstName: 'InvS7Target',
      lastName: 'Billing',
      type: 'INVOICE',
    });
    const regularUser = await scenario.arrangeUser({
      email: 'inv-s7-user@sudosos.test',
      firstName: 'InvS7Regular',
      lastName: 'User',
      type: 'LOCAL_USER',
    });
    const invoiceOwnUser = await scenario.arrangeUser({
      email: 'inv-s7-own@sudosos.test',
      firstName: 'InvS7Own',
      lastName: 'Invoice',
      type: 'INVOICE',
      testLogin: true,
    });
    const seller = await scenario.arrangeUser({
      email: 'inv-s7-seller@sudosos.test',
      firstName: 'InvS7Seller',
      lastName: 'Member',
      type: 'MEMBER',
    });
    await scenario.arrangeOrganMember({
      email: seller.user.email,
      organName: 'InvS7Organ',
    });

    const driver = new BackofficeInvoicesDriver(page);

    const userTraffic = driver.recordDetailedApiTraffic();
    await driver.signInAs(regularUser.credentials.email, regularUser.credentials.password);
    await expect(driver.sidebarNav()).toHaveCount(0);
    await expect(driver.directoryCard()).toHaveCount(0);
    userTraffic.stop();
    expect(
      userTraffic.requests.filter((req) => req.path.startsWith('/invoices')),
    ).toEqual([]);

    const ownAuth = await loginMockViaApi(invoiceOwnUser.user.id);
    const ownTraffic = driver.recordDetailedApiTraffic();
    await driver.open('/backoffice/login');
    await driver.storeToken(ownAuth.token);
    await driver.openDirectory();
    await expect(driver.sidebarNav()).toHaveCount(0);
    await expect(driver.directoryCard()).toHaveCount(0);
    ownTraffic.stop();
    expect(
      ownTraffic.requests.filter((req) => req.path.startsWith('/invoices')),
    ).toEqual([]);

    const sellerAuth = await loginMockViaApi(seller.user.id);
    const sellerTraffic = driver.recordDetailedApiTraffic();
    await driver.open('/backoffice/login');
    await driver.storeToken(sellerAuth.token);
    await driver.open('/backoffice/users');

    await expect(driver.sidebarNav()).toBeVisible();
    await expect(
      driver.sidebarNav().getByRole('link', { name: 'Invoices', exact: true }),
    ).toHaveCount(0);

    await driver.openDirectory();
    await expect(
      page.getByText('You cannot view invoices, so the list is not shown.', { exact: true }),
    ).toBeVisible();
    await expect(driver.directoryCard()).toHaveCount(0);

    await driver.open(`/backoffice/users/${targetInvoiceAccount.user.id}`);
    await expect(driver.heading('InvS7Target Billing', { level: 1 })).toBeVisible();
    await expect(driver.tab('Invoicing')).toHaveCount(0);

    sellerTraffic.stop();
    expect(
      sellerTraffic.requests.filter((req) => req.path.startsWith('/invoices')),
    ).toEqual([]);
    expect(sellerTraffic.responses.filter((res) => res.status === 403)).toEqual([]);
  });

  test('S8: A read-only invoice role views invoices, entries, billing defaults and PDFs without seeing write controls or source transactions', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const targetInvoiceAccount = await scenario.arrangeUser({
      email: 'inv-s8-account@sudosos.test',
      firstName: 'InvS8Client',
      lastName: 'Billing',
      type: 'INVOICE',
    });
    const sale = await scenario.arrangeInvoiceSale({
      buyerEmail: targetInvoiceAccount.user.email,
      items: [{ rate: 21, priceCents: 1450, qty: 1, name: 'Read Only Line' }],
    });
    const invoice = await scenario.arrangeInvoice({
      recipientEmail: targetInvoiceAccount.user.email,
      reference: 'INV-S8-READONLY',
      description: 'Read only inspection',
      transactionIds: [sale.transactionId],
      state: 'CREATED',
    });

    const viewer = await scenario.arrangeUser({
      email: 'inv-s8-viewer@sudosos.test',
      firstName: 'InvS8Viewer',
      lastName: 'Auditor',
      type: 'LOCAL_USER',
    });
    await scenario.arrangeCustomRole({
      email: viewer.user.email,
      roleName: 'S8 Read Only Invoice Auditor',
      permissions: ['get:all:Invoice:*', 'get:all:User:*'],
    });

    const driver = new BackofficeInvoicesDriver(page);
    const viewerAuth = await loginLocalViaApi(viewer.credentials.email, viewer.credentials.password);
    await driver.open('/backoffice/login');
    await driver.storeToken(viewerAuth.token);

    const traffic = driver.recordDetailedApiTraffic();
    await driver.openDirectory();

    await expect(driver.heading('Invoices', { level: 1 })).toBeVisible();
    await expect(driver.newInvoiceButton()).toHaveCount(0);
    await expect(driver.directoryTabs()).toHaveCount(0);
    await expect(driver.toInvoiceTab()).toHaveCount(0);
    await expect(driver.invoiceLink('INV-S8-READONLY')).toBeVisible();

    await driver.invoiceLink('INV-S8-READONLY').click();
    await expect(driver.heading('INV-S8-READONLY', { level: 1 })).toBeVisible();
    await expect(
      driver.formCard().getByText('You can view this invoice, but not change it.'),
    ).toBeVisible();
    await expect(driver.field('Description')).toBeDisabled();
    await expect(driver.button('Save changes')).toHaveCount(0);
    await expect(driver.button('Mark as sent')).toHaveCount(0);
    await expect(driver.button('Mark as paid')).toHaveCount(0);
    await expect(driver.button('Cancel invoice')).toHaveCount(0);

    const download = await driver.triggerPdfDownload('Download PDF', invoice.invoiceId, false);
    expect(download.response.status()).toBe(200);
    expect(download.body.subarray(0, 8).toString('ascii')).toContain('%PDF-1.4');

    await driver.openTab('Entries');
    await expect(
      page.getByRole('cell', { name: 'Read Only Line', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Source transactions', { exact: true })).toHaveCount(0);

    await driver.openUserInvoicing(targetInvoiceAccount.user.id);
    await expect(driver.heading('InvS8Client Billing', { level: 1 })).toBeVisible();
    await expect(driver.tab('Invoicing')).toHaveAttribute('aria-selected', 'true');
    const invoicingCard = driver.userInvoicingCard();
    await expect(
      invoicingCard.getByText('You do not have permission to change these details.'),
    ).toBeVisible();
    await expect(invoicingCard.getByLabel('Street', { exact: true })).toBeDisabled();
    await expect(invoicingCard.getByRole('button', { name: 'Save changes', exact: true })).toHaveCount(0);
    await expect(
      invoicingCard.getByRole('button', { name: 'Clear billing details', exact: true }),
    ).toHaveCount(0);

    traffic.stop();
    expect(
      traffic.requests.filter((req) => req.path.startsWith('/transactions')),
    ).toEqual([]);
    expect(
      traffic.requests.filter((req) => req.path.startsWith('/balances/all')),
    ).toEqual([]);
    expect(traffic.responses.filter((res) => res.status === 403)).toEqual([]);
  });

  test('S9: Switching the language to Dutch translates every invoices screen, filter, form, badge and empty state', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'inv-s9-admin@sudosos.test',
      firstName: 'InvS9Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const recipient = await scenario.arrangeUser({
      email: 'inv-s9-account@sudosos.test',
      firstName: 'InvS9Dutch',
      lastName: 'Klant',
      type: 'INVOICE',
      canGoIntoDebt: true,
    });
    await scenario.arrangeInvoiceSale({
      buyerEmail: recipient.user.email,
      sellerOrganName: 'InvS9Bar',
      posName: 'InvS9 Kassa',
      items: [{ rate: 9, priceCents: 350, qty: 2, name: 'Bitterballen' }],
    });
    const createdInvoice = await scenario.arrangeInvoice({
      recipientEmail: recipient.user.email,
      reference: 'INV-S9-CREATED',
      description: 'Nederlandse testfactuur',
      amountCents: 1000,
      state: 'CREATED',
    });
    await scenario.arrangeInvoice({
      recipientEmail: recipient.user.email,
      reference: 'INV-S9-SENT',
      description: 'Verstuurde factuur',
      amountCents: 1200,
      date: amsterdamDateIso('2026-03-15'),
      state: 'SENT',
    });
    await scenario.arrangeInvoice({
      recipientEmail: recipient.user.email,
      reference: 'INV-S9-PAID',
      description: 'Betaalde factuur',
      amountCents: 1300,
      state: 'PAID',
    });
    await scenario.arrangeInvoice({
      recipientEmail: recipient.user.email,
      reference: 'INV-S9-DELETED',
      description: 'Verwijderde factuur',
      amountCents: 1400,
      state: 'DELETED',
    });

    const driver = new BackofficeInvoicesDriver(page);
    await driver.signInAs(admin.credentials.email, admin.credentials.password);

    await driver.switchLanguage('Nederlands');

    await expect(
      driver.sidebarNav().getByRole('link', { name: 'Facturen', exact: true }),
    ).toBeVisible();
    await expect(driver.heading('Facturen', { level: 1 })).toBeVisible();
    await expect(driver.button('Nieuwe factuur')).toBeVisible();
    await expect(driver.toInvoiceTab('Te factureren')).toBeVisible();
    await expect(driver.field('Zoeken')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Status', exact: true })).toContainText(
      'Alle statussen',
    );
    await expect(page.getByRole('combobox', { name: 'Ontvanger', exact: true })).toBeVisible();
    await expect(driver.field('Vanaf')).toBeVisible();
    await expect(driver.field('Tot en met')).toBeVisible();
    await expect(driver.directoryRow('INV-S9-CREATED')).toContainText('Aangemaakt');
    await expect(driver.directoryRow('INV-S9-SENT')).toContainText('Verstuurd');
    await expect(driver.overdueBadge(driver.directoryRow('INV-S9-SENT'))).toHaveText('Verlopen');
    await expect(driver.overdueBadge(driver.directoryRow('INV-S9-CREATED'))).toHaveCount(0);
    await expect(driver.overdueBadge(driver.directoryRow('INV-S9-PAID'))).toHaveCount(0);
    await expect(driver.overdueBadge(driver.directoryRow('INV-S9-DELETED'))).toHaveCount(0);
    await expect(driver.directoryRow('INV-S9-PAID')).toContainText('Betaald');
    await expect(driver.directoryRow('INV-S9-DELETED')).toContainText('Verwijderd');
    expect(hasRawTranslationKey(await driver.main().innerText())).toBe(false);

    await driver.toInvoiceTab('Te factureren').click();
    await expect(driver.toInvoiceCard()).toBeVisible();
    await expect(driver.toInvoiceCard()).toContainText('Factuuraccounts met een negatief saldo');
    expect(hasRawTranslationKey(await driver.main().innerText())).toBe(false);
    await driver.openTab('Alle facturen');

    await driver.field('Zoeken').fill('NO-MATCH-DUTCH-XYZ');
    await expect(
      page.getByText('Geen facturen passen bij deze filters.', { exact: true }),
    ).toBeVisible();

    await driver.openCreate();
    await expect(driver.heading('Nieuwe factuur', { level: 1 })).toBeVisible();
    await expect(page.getByText('Te factureren aankopen', { exact: true })).toBeVisible();
    await expect(
      page.getByText('Kies een ontvanger om de openstaande aankopen te zien.', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Factuurgegevens', { exact: true })).toBeVisible();
    await expect(page.getByText('Totaal incl. btw', { exact: true })).toBeVisible();
    await expect(driver.button('PDF-voorbeeld')).toBeVisible();
    await expect(driver.button('Factuur aanmaken')).toBeVisible();
    expect(hasRawTranslationKey(await driver.main().innerText())).toBe(false);

    await driver.pickRecipient('InvS9Dutch', /InvS9Dutch Klant/, 'Ontvanger');
    await expect(driver.datePresetButton('Alles ongefactureerd')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(driver.datePresetButton('Aangepaste datums')).toBeVisible();
    await expect(driver.itemsSummary()).toContainText('2 aankopen');
    await expect(driver.itemsToggleButton()).toHaveText(/^Producten \(\d+\)$/);
    await expect(driver.itemsToggleButton()).toHaveAttribute('aria-expanded', 'false');
    await expect(driver.eligibleCard()).not.toContainText('Datums en aankopen');
    expect(hasRawTranslationKey(await driver.main().innerText())).toBe(false);

    await driver.itemsToggleButton().click();
    await expect(driver.itemsToggleButton()).toHaveAttribute('aria-expanded', 'true');
    await expect(driver.aggregatedLinesPreview()).toContainText('Bitterballen');
    await expect(driver.aggregatedLinesPreview()).toContainText(
      'Klik op een product om de aankopen te bekijken of uit te sluiten.',
    );
    expect(hasRawTranslationKey(await driver.main().innerText())).toBe(false);

    await driver.aggregatedLineButton(/Bitterballen/).click();
    await expect(driver.itemTransactionsRow()).toBeVisible();
    await expect(driver.itemTransactionsRow()).toContainText('InvS9 Kassa');
    expect(hasRawTranslationKey(await driver.main().innerText())).toBe(false);

    await driver.datePresetButton('Aangepaste datums').click();
    await expect(driver.itemsToggleButton()).toHaveAttribute('aria-expanded', 'true');
    await expect(driver.datePresetButton('Alles ongefactureerd')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(driver.datePresetButton('Aangepaste datums')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(driver.datesPanel()).toBeVisible();
    await expect(driver.datesPanel().getByRole('table')).toHaveCount(0);
    await expect(driver.field('Vanaf')).not.toHaveValue('2000-01-01');
    await expect(driver.field('Vanaf')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
    await expect(driver.field('Tot en met')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
    await expect(driver.purchaseHeatmap()).toContainText(
      'Klik op een dag om die aankopen te selecteren',
    );
    expect(hasRawTranslationKey(await driver.main().innerText())).toBe(false);

    await driver.openDetail(createdInvoice.invoiceId);
    await expect(driver.heading('INV-S9-CREATED', { level: 1 })).toBeVisible();
    await expect(driver.tab('Overzicht')).toBeVisible();
    await expect(driver.tab('Regels')).toBeVisible();
    await expect(driver.button('PDF downloaden')).toBeVisible();
    await expect(driver.button('PDF opnieuw maken')).toBeVisible();
    await expect(driver.button('Markeer als verzonden')).toBeVisible();
    await expect(driver.button('Factuur annuleren')).toBeVisible();
    await expect(driver.summaryCard()).toContainText('Samenvatting');
    await expect(driver.summaryCard()).toContainText('Btw-tarief');
    expect(hasRawTranslationKey(await driver.main().innerText())).toBe(false);

    await driver.openUserInvoicing(recipient.user.id);
    await expect(driver.tab('Facturatie')).toHaveAttribute('aria-selected', 'true');
    const invoicingCard = driver.userInvoicingCard();
    await expect(invoicingCard).toContainText('Factuurgegevens');
    await expect(invoicingCard.getByLabel('Straat', { exact: true })).toBeVisible();
    await expect(invoicingCard.getByLabel('Postcode', { exact: true })).toBeVisible();
    await expect(invoicingCard.getByLabel('Plaats', { exact: true })).toBeVisible();
    await expect(invoicingCard.getByLabel('Land', { exact: true })).toBeVisible();
    await expect(
      invoicingCard.getByRole('checkbox', { name: 'Automatisch factureren', exact: true }),
    ).toBeVisible();
    expect(hasRawTranslationKey(await driver.main().innerText())).toBe(false);
  });
});
