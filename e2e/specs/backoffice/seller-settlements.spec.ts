import * as fs from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  BackofficeSellerSettlementsDriver,
  settlementRef,
} from '../../drivers/backoffice-seller-settlements-driver';
import { getVerifyEnv, loginLocalViaApi, loginMockViaApi, scenario } from '../../fixtures/scenario';

const TREASURER_ROLE = 'SudoSOS - BAC PM';
const TREASURER_PERMISSIONS = [
  'get:all:SellerPayout:*',
  'create:all:SellerPayout:*',
  'update:all:SellerPayout:*',
  'delete:all:SellerPayout:*',
  'get:all:User:id,firstName,lastName',
  'get:all:Balance:*',
];

async function arrangeTreasurer(email: string, firstName: string, lastName: string) {
  const created = await scenario.arrangeUser({
    email,
    firstName,
    lastName,
    type: 'MEMBER',
  });
  await scenario.arrangeCustomRole({
    email: created.user.email,
    roleName: TREASURER_ROLE,
    permissions: TREASURER_PERMISSIONS,
  });
  return created;
}

async function readDownloadHeader(downloadPath: string | null): Promise<string> {
  if (!downloadPath) throw new Error('Expected Playwright download path to exist.');
  const buf = await fs.readFile(downloadPath);
  return buf.subarray(0, 5).toString('utf8');
}

test.describe('Backoffice seller settlements (Stage B)', () => {
  test.beforeEach(async () => {
    await scenario.reset();
  });

  test('S1: Directory renders settlements, persists organ/date filters, and Ready to settle links to create', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const treasurer = await arrangeTreasurer(
      'ss-s1-treasurer@sudosos.test',
      'Tessa',
      'Treasurer',
    );
    const buyer = await scenario.arrangeUser({
      email: 'ss-s1-buyer@sudosos.test',
      firstName: 'Bram',
      lastName: 'Buyer',
      type: 'MEMBER',
      balanceCents: 25000,
    });

    const bacSale1 = await scenario.arrangeInvoiceSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'BAC',
      createdAt: '2026-04-10T14:00:00.000Z',
      items: [{ rate: 21, priceCents: 350, qty: 4, name: 'Hertog Jan' }],
    });
    await scenario.arrangeInvoiceSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'BAC',
      createdAt: '2026-05-12T15:00:00.000Z',
      items: [{ rate: 21, priceCents: 400, qty: 3, name: 'Speciaalbier' }],
    });
    const ivvSale = await scenario.arrangeInvoiceSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'I.V.V.',
      createdAt: '2026-04-18T19:00:00.000Z',
      items: [{ rate: 9, priceCents: 250, qty: 4, name: 'Tosti' }],
    });

    const bacPayout = await scenario.arrangeSellerPayout({
      organId: bacSale1.sellerOrganId,
      actorUserId: treasurer.user.id,
      startDate: '2026-03-31T22:00:00.000Z',
      endDate: '2026-04-30T22:00:00.000Z',
      reference: 'Payout April 2026',
    });
    const ivvReversed = await scenario.arrangeSellerPayout({
      organId: ivvSale.sellerOrganId,
      actorUserId: treasurer.user.id,
      startDate: '2026-04-17T22:00:00.000Z',
      endDate: '2026-04-18T22:00:00.000Z',
      reference: 'Sales I.V.V Borrel April',
      reversed: true,
    });

    const driver = new BackofficeSellerSettlementsDriver(page);
    await driver.signInMock(treasurer.user.id);

    await expect(driver.heading('Seller settlements', { level: 1 })).toBeVisible();
    await expect(driver.settlementLink(bacPayout.payout.id)).toBeVisible();
    await expect(driver.settlementLink(ivvReversed.payout.id)).toBeVisible();
    await expect(driver.main().getByText('Payout April 2026')).toBeVisible();
    await expect(driver.main().getByText('Reversed', { exact: true })).toBeVisible();

    await driver.saveProofScreenshot('backoffice-seller-settlements-s1-directory.png');

    await driver.pickOrgan('BAC', 'BAC');
    await expect(driver.settlementLink(bacPayout.payout.id)).toBeVisible();
    await expect(driver.settlementLink(ivvReversed.payout.id)).toHaveCount(0);
    expect(driver.searchParams().get('organId')).toBe(String(bacSale1.sellerOrganId));

    await driver.reload();
    await expect(driver.settlementLink(bacPayout.payout.id)).toBeVisible();
    await expect(driver.settlementLink(ivvReversed.payout.id)).toHaveCount(0);

    await driver.clearFiltersButton().click();
    await expect(driver.settlementLink(ivvReversed.payout.id)).toBeVisible();

    await driver.referenceInput().fill('Borrel');
    await expect(driver.settlementLink(ivvReversed.payout.id)).toBeVisible();
    await expect(driver.settlementLink(bacPayout.payout.id)).toHaveCount(0);
    expect(driver.searchParams().get('q')).toBe('Borrel');

    await driver.reload();
    await expect(driver.settlementLink(ivvReversed.payout.id)).toBeVisible();
    await expect(driver.settlementLink(bacPayout.payout.id)).toHaveCount(0);

    await driver.clearFiltersButton().click();
    await expect(driver.settlementLink(bacPayout.payout.id)).toBeVisible();

    await driver.selectStatus('Reversed');
    await expect(driver.settlementLink(ivvReversed.payout.id)).toBeVisible();
    await expect(driver.settlementLink(bacPayout.payout.id)).toHaveCount(0);
    expect(driver.searchParams().get('status')).toBe('reversed');

    await driver.reload();
    await expect(driver.settlementLink(ivvReversed.payout.id)).toBeVisible();
    await expect(driver.settlementLink(bacPayout.payout.id)).toHaveCount(0);

    await driver.selectStatus('Settled');
    await expect(driver.settlementLink(bacPayout.payout.id)).toBeVisible();
    await expect(driver.settlementLink(ivvReversed.payout.id)).toHaveCount(0);
    expect(driver.searchParams().get('status')).toBe('active');

    await driver.clearFiltersButton().click();
    await expect(driver.settlementLink(ivvReversed.payout.id)).toBeVisible();

    await driver.tab('Ready to settle').click();
    await expect(driver.main().getByTestId('seller-settlements-ready-card')).toBeVisible();
    await expect(driver.main().getByText('BAC', { exact: true })).toBeVisible();
    await driver
      .main()
      .getByRole('row', { name: /BAC/ })
      .getByRole('button', { name: 'Settle', exact: true })
      .click();
    await expect(driver.heading('New settlement', { level: 1 })).toBeVisible();
    expect(driver.searchParams().get('organId')).toBe(String(bacSale1.sellerOrganId));
  });

  test('S2: Monthly BAC settlement creation debits organ balance, stores PDF, and holds balance invariant', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const treasurer = await arrangeTreasurer(
      'ss-s2-treasurer@sudosos.test',
      'Tessa',
      'Treasurer',
    );
    const buyer = await scenario.arrangeUser({
      email: 'ss-s2-buyer@sudosos.test',
      firstName: 'Bram',
      lastName: 'Buyer',
      type: 'MEMBER',
      balanceCents: 20000,
    });

    const sale1 = await scenario.arrangeInvoiceSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'BAC',
      createdAt: '2026-05-05T14:00:00.000Z',
      items: [
        { rate: 21, priceCents: 250, qty: 4, name: 'Hertog Jan 0.33L' },
        { rate: 9, priceCents: 300, qty: 2, name: 'Tosti Ham Kaas' },
      ],
    });
    await scenario.arrangeInvoiceSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'BAC',
      createdAt: '2026-05-20T16:00:00.000Z',
      items: [{ rate: 21, priceCents: 400, qty: 2, name: 'Tripel' }],
    });

    const driver = new BackofficeSellerSettlementsDriver(page);
    await driver.signInMock(treasurer.user.id, '/backoffice/seller-settlements/new');

    await driver.pickOrgan('BAC', 'BAC');
    await driver.button('Pick month').click();
    await driver.field('Calendar month').fill('2026-05');

    await expect(driver.field('Reference')).toHaveValue('Payout May 2026');
    await expect(driver.main().getByText('Hertog Jan 0.33L')).toBeVisible();
    await expect(driver.main().getByText('Tripel')).toBeVisible();

    await driver.button('Create settlement').click();
    await expect(driver.main().getByTestId('seller-settlement-detail-ready')).toBeVisible();

    const idMatch = driver.pathname().match(/\/seller-settlements\/(\d+)$/);
    expect(idMatch).not.toBeNull();
    const createdId = Number(idMatch![1]);

    await expect(driver.heading(settlementRef(createdId), { level: 1 })).toBeVisible();
    await expect(driver.main().getByText('Payout May 2026')).toBeVisible();

    const inspected = await scenario.inspectSellerPayout(createdId);
    expect(inspected.exists).toBe(true);
    expect(inspected.payout?.amount.amount).toBe(2400);
    expect(inspected.payout?.requestedBy.id).toBe(sale1.sellerOrganId);
    expect(inspected.linkedSubTransactionIds?.length).toBe(2);
    expect(inspected.pdfIds?.length).toBeGreaterThanOrEqual(1);
    expect(inspected.organBalanceCents).toBe(0);
    expect(inspected.auditActions).toContain('seller_payout.create');

    const balances = await scenario.verifyBalances();
    expect(balances.ok).toBe(true);

    await driver.saveProofScreenshot('backoffice-seller-settlements-s2-detail-settled.png');
  });

  test('S3: Per-activity I.V.V. settlement uses Since last settlement and clickable daily sales strip', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const treasurer = await arrangeTreasurer(
      'ss-s3-treasurer@sudosos.test',
      'Tessa',
      'Treasurer',
    );
    const buyer = await scenario.arrangeUser({
      email: 'ss-s3-buyer@sudosos.test',
      firstName: 'Bram',
      lastName: 'Buyer',
      type: 'MEMBER',
      balanceCents: 25000,
    });

    const priorSale = await scenario.arrangeInvoiceSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'I.V.V.',
      createdAt: '2026-09-10T18:00:00.000Z',
      items: [{ rate: 21, priceCents: 200, qty: 5, name: 'Borrel Pils' }],
    });
    await scenario.arrangeSellerPayout({
      organId: priorSale.sellerOrganId,
      actorUserId: treasurer.user.id,
      startDate: '2026-09-09T22:00:00.000Z',
      endDate: '2026-09-10T22:00:00.000Z',
      reference: 'Sales I.V.V Borrel September',
    });

    await scenario.arrangeInvoiceSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'I.V.V.',
      createdAt: '2026-10-14T18:00:00.000Z',
      items: [{ rate: 21, priceCents: 300, qty: 4, name: 'October Borrel Beer' }],
    });
    await scenario.arrangeInvoiceSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'I.V.V.',
      createdAt: '2026-10-21T18:00:00.000Z',
      items: [{ rate: 9, priceCents: 250, qty: 2, name: 'Late October Snack' }],
    });

    const driver = new BackofficeSellerSettlementsDriver(page);
    await driver.signInMock(
      treasurer.user.id,
      `/backoffice/seller-settlements/new?organId=${priorSale.sellerOrganId}`,
    );

    await expect(driver.main().getByText(/Sales I\.V\.V Borrel September/)).toBeVisible();
    await driver.button('Since last settlement').click();

    const dayStrip = driver.main().getByTestId('sales-activity-day-strip');
    await expect(dayStrip).toBeVisible();
    await expect(dayStrip.getByRole('button', { name: /14 Oct/ })).toBeVisible();
    await expect(dayStrip.getByRole('button', { name: /21 Oct/ })).toBeVisible();

    await dayStrip.getByRole('button', { name: /14 Oct/ }).click();
    await driver.field('Reference').fill('Sales I.V.V Borrel October');

    await expect(driver.main().getByText('October Borrel Beer')).toBeVisible();
    await expect(driver.main().getByText('Late October Snack')).toHaveCount(0);

    await driver.saveProofScreenshot('backoffice-seller-settlements-s3-create-day-strip.png');

    await driver.button('Create settlement').click();
    await expect(driver.main().getByTestId('seller-settlement-detail-ready')).toBeVisible();

    const idMatch = driver.pathname().match(/\/seller-settlements\/(\d+)$/);
    const createdId = Number(idMatch![1]);
    const inspected = await scenario.inspectSellerPayout(createdId);
    expect(inspected.payout?.amount.amount).toBe(1200);
    expect(inspected.payout?.reference).toBe('Sales I.V.V Borrel October');
    expect(inspected.organBalanceCents).toBe(500);
  });

  test('S4: Overlap warning blocks duplicate window creation and zero-sales windows are rejected', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer(
      'ss-s4-treasurer@sudosos.test',
      'Tessa',
      'Treasurer',
    );
    const buyer = await scenario.arrangeUser({
      email: 'ss-s4-buyer@sudosos.test',
      firstName: 'Bram',
      lastName: 'Buyer',
      type: 'MEMBER',
      balanceCents: 15000,
    });

    const sale = await scenario.arrangeInvoiceSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'BAC',
      createdAt: '2026-05-12T15:00:00.000Z',
      items: [{ rate: 21, priceCents: 300, qty: 3, name: 'Pils' }],
    });
    const existing = await scenario.arrangeSellerPayout({
      organId: sale.sellerOrganId,
      actorUserId: treasurer.user.id,
      startDate: '2026-04-30T22:00:00.000Z',
      endDate: '2026-05-31T22:00:00.000Z',
      reference: 'Payout May 2026',
    });

    const driver = new BackofficeSellerSettlementsDriver(page);
    const token = await driver.signInMock(
      treasurer.user.id,
      `/backoffice/seller-settlements/new?organId=${sale.sellerOrganId}`,
    );

    await driver.button('Pick month').click();
    await driver.field('Calendar month').fill('2026-05');
    await expect(driver.main().getByText(new RegExp(settlementRef(existing.payout.id)))).toBeVisible();

    await driver.button('Create settlement').click();
    await expect(
      driver.main().getByText('Choose a period that does not overlap an existing active settlement.'),
    ).toBeVisible();
    expect(driver.pathname()).toBe('/backoffice/seller-settlements/new');

    await driver.field('Calendar month').fill('2026-03');
    await expect(driver.main().getByText('No sales were recorded in this period.')).toBeVisible();
    await driver.button('Create settlement').click();
    await expect(driver.main().getByText('This period has EUR 0.00 in sales.')).toBeVisible();

    const { backendUrl } = getVerifyEnv();
    const conflictRes = await fetch(`${backendUrl}/seller-payouts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        requestedById: sale.sellerOrganId,
        reference: 'Duplicate May',
        startDate: '2026-04-30T22:00:00.000Z',
        endDate: '2026-05-31T22:00:00.000Z',
      }),
    });
    expect(conflictRes.status).toBe(409);
  });

  test('S5 & S6: Detail shows 5-tab breakdown, detects sales drift, reconciles to live total, and adds PDF version', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const treasurer = await arrangeTreasurer(
      'ss-s5-treasurer@sudosos.test',
      'Tessa',
      'Treasurer',
    );
    const buyer = await scenario.arrangeUser({
      email: 'ss-s5-buyer@sudosos.test',
      firstName: 'Bram',
      lastName: 'Buyer',
      type: 'MEMBER',
      balanceCents: 25000,
    });

    const firstSale = await scenario.arrangeInvoiceSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'BAC',
      createdAt: '2026-05-10T14:00:00.000Z',
      items: [{ rate: 21, priceCents: 500, qty: 2, name: 'Blond' }],
    });
    const payout = await scenario.arrangeSellerPayout({
      organId: firstSale.sellerOrganId,
      actorUserId: treasurer.user.id,
      startDate: '2026-04-30T22:00:00.000Z',
      endDate: '2026-05-31T22:00:00.000Z',
      reference: 'Payout May 2026',
    });

    await scenario.arrangeInvoiceSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'BAC',
      createdAt: '2026-05-22T18:00:00.000Z',
      items: [{ rate: 9, priceCents: 250, qty: 2, name: 'Late Tosti' }],
    });

    const driver = new BackofficeSellerSettlementsDriver(page);
    await driver.signInMock(
      treasurer.user.id,
      `/backoffice/seller-settlements/${payout.payout.id}`,
    );

    await expect(driver.main().getByText('Sales drift detected')).toBeVisible();
    await driver.tab('Sales breakdown').click();
    await expect(driver.main().getByText('Blond')).toBeVisible();
    await expect(driver.main().getByText('Late Tosti')).toBeVisible();

    await driver.tab('VAT').click();
    await expect(driver.main().getByText(/21%/)).toBeVisible();
    await driver.tab('Categories').click();
    await driver.tab('Points of sale').click();
    await driver.tab('Containers').click();
    await driver.tab('Products').click();

    await driver.saveProofScreenshot('backoffice-seller-settlements-s5-detail-drifted.png');

    await driver.reconcileBannerButton().click();
    await expect(driver.confirmReconcileButton()).toBeVisible();
    await driver.confirmReconcileButton().click();

    await expect(driver.main().getByText('Sales drift detected')).toHaveCount(0);
    await driver.tab('Overview').click();
    await expect(driver.main().getByTestId('seller-settlement-summary')).toContainText('€15,00');
    await expect(driver.main().getByText(/^Version #\d+$/)).toHaveCount(2);

    const inspected = await scenario.inspectSellerPayout(payout.payout.id);
    expect(inspected.payout?.amount.amount).toBe(1500);
    expect(inspected.linkedSubTransactionIds?.length).toBe(2);
    expect(inspected.pdfIds?.length).toBeGreaterThanOrEqual(2);
    expect(inspected.organBalanceCents).toBe(0);

    const balances = await scenario.verifyBalances();
    expect(balances.ok).toBe(true);
  });

  test('S7: Reversing a settlement restores organ balance, unlinks sales, and allows re-settlement', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer(
      'ss-s7-treasurer@sudosos.test',
      'Tessa',
      'Treasurer',
    );
    const buyer = await scenario.arrangeUser({
      email: 'ss-s7-buyer@sudosos.test',
      firstName: 'Bram',
      lastName: 'Buyer',
      type: 'MEMBER',
      balanceCents: 20000,
    });

    const sale = await scenario.arrangeInvoiceSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'BAC',
      createdAt: '2026-06-10T15:00:00.000Z',
      items: [{ rate: 21, priceCents: 400, qty: 3, name: 'Weizen' }],
    });
    const payout = await scenario.arrangeSellerPayout({
      organId: sale.sellerOrganId,
      actorUserId: treasurer.user.id,
      startDate: '2026-05-31T22:00:00.000Z',
      endDate: '2026-06-30T22:00:00.000Z',
      reference: 'Payout June 2026',
    });

    const driver = new BackofficeSellerSettlementsDriver(page);
    await driver.signInMock(
      treasurer.user.id,
      `/backoffice/seller-settlements/${payout.payout.id}`,
    );

    await driver.reverseButton().click();
    await driver.confirmReverseButton().click();

    await expect(driver.main().getByText('This settlement was reversed.')).toBeVisible();
    await expect(driver.reverseButton()).toHaveCount(0);

    const inspected = await scenario.inspectSellerPayout(payout.payout.id);
    expect(inspected.payout?.reversedAt).not.toBeNull();
    expect(inspected.linkedSubTransactionIds).toEqual([]);
    expect(inspected.organBalanceCents).toBe(1200);

    await driver.openCreate(`?organId=${sale.sellerOrganId}`);
    await driver.button('Pick month').click();
    await driver.field('Calendar month').fill('2026-06');
    await driver.button('Create settlement').click();
    await expect(driver.main().getByTestId('seller-settlement-detail-ready')).toBeVisible();

    const balances = await scenario.verifyBalances();
    expect(balances.ok).toBe(true);
  });

  test('S8: Authenticated PDF download fetches valid PDFs, keeps historical versions, and rejects unauthenticated requests with 401', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer(
      'ss-s8-treasurer@sudosos.test',
      'Tessa',
      'Treasurer',
    );
    const buyer = await scenario.arrangeUser({
      email: 'ss-s8-buyer@sudosos.test',
      firstName: 'Bram',
      lastName: 'Buyer',
      type: 'MEMBER',
      balanceCents: 20000,
    });

    const sale = await scenario.arrangeInvoiceSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'BAC',
      createdAt: '2026-05-10T14:00:00.000Z',
      items: [{ rate: 21, priceCents: 300, qty: 2, name: 'Pils' }],
    });
    const payout = await scenario.arrangeSellerPayout({
      organId: sale.sellerOrganId,
      actorUserId: treasurer.user.id,
      startDate: '2026-04-30T22:00:00.000Z',
      endDate: '2026-05-31T22:00:00.000Z',
      reference: 'Payout May 2026',
    });

    const driver = new BackofficeSellerSettlementsDriver(page);
    await driver.signInMock(
      treasurer.user.id,
      `/backoffice/seller-settlements/${payout.payout.id}`,
    );

    const recorder = driver.recordDetailedRequests();
    const download = await driver.waitForDownload(async () => {
      await driver.downloadPdfButton().click();
    });
    recorder.stop();

    expect(download.suggestedFilename()).toContain(`seller-payout-${payout.payout.id}`);
    expect(await readDownloadHeader(await download.path())).toBe('%PDF-');
    expect(recorder.requests.some((r) => r.path.includes('/static/'))).toBe(false);
    expect(
      recorder.requests.some((r) => /\/seller-payouts\/\d+\/report\/pdf\/download$/.test(r.path)),
    ).toBe(true);

    const { backendUrl } = getVerifyEnv();
    const unauthCurrentRes = await fetch(
      `${backendUrl}/seller-payouts/${payout.payout.id}/report/pdf/download`,
    );
    expect(unauthCurrentRes.status).toBe(401);
    const unauthVersionRes = await fetch(
      `${backendUrl}/seller-payouts/${payout.payout.id}/report/pdfs/${payout.pdfId}/download`,
    );
    expect(unauthVersionRes.status).toBe(401);
  });

  test('S9: Seller member sees only their active organ read-only with zero 403s; plain member sees no-access', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer(
      'ss-s9-treasurer@sudosos.test',
      'Tessa',
      'Treasurer',
    );
    const seller = await scenario.arrangeUser({
      email: 'ss-s9-seller@sudosos.test',
      firstName: 'Sanne',
      lastName: 'Seller',
      type: 'MEMBER',
    });
    const plain = await scenario.arrangeUser({
      email: 'ss-s9-plain@sudosos.test',
      firstName: 'Owen',
      lastName: 'Ordinary',
      type: 'MEMBER',
      balanceCents: 20000,
    });

    const bacSale = await scenario.arrangeInvoiceSale({
      buyerEmail: plain.user.email,
      sellerOrganName: 'BAC',
      createdAt: '2026-05-10T14:00:00.000Z',
      items: [{ rate: 21, priceCents: 300, qty: 2, name: 'BAC Pils' }],
    });
    const ivvSale = await scenario.arrangeInvoiceSale({
      buyerEmail: plain.user.email,
      sellerOrganName: 'I.V.V.',
      createdAt: '2026-05-11T14:00:00.000Z',
      items: [{ rate: 21, priceCents: 300, qty: 2, name: 'IVV Pils' }],
    });

    await scenario.arrangeOrganMember({ email: seller.user.email, organName: 'BAC' });

    const bacPayout = await scenario.arrangeSellerPayout({
      organId: bacSale.sellerOrganId,
      actorUserId: treasurer.user.id,
      startDate: '2026-04-30T22:00:00.000Z',
      endDate: '2026-05-31T22:00:00.000Z',
      reference: 'BAC May 2026',
    });
    const ivvPayout = await scenario.arrangeSellerPayout({
      organId: ivvSale.sellerOrganId,
      actorUserId: treasurer.user.id,
      startDate: '2026-04-30T22:00:00.000Z',
      endDate: '2026-05-31T22:00:00.000Z',
      reference: 'IVV May 2026',
    });

    const driver = new BackofficeSellerSettlementsDriver(page);
    const traffic = driver.recordApiTraffic();
    const detailed = driver.recordDetailedRequests();
    await driver.signInMock(seller.user.id);

    await expect(driver.settlementLink(bacPayout.payout.id)).toBeVisible();
    await expect(driver.settlementLink(ivvPayout.payout.id)).toHaveCount(0);
    await expect(driver.newSettlementButton()).toHaveCount(0);
    await expect(driver.tab('Ready to settle')).toHaveCount(0);
    traffic.stop();
    detailed.stop();

    expect(traffic.responses.filter((r) => r.status === 403)).toEqual([]);
    expect(detailed.requests.some((r) => r.path.endsWith('/v1/users'))).toBe(false);

    await driver.settlementLink(bacPayout.payout.id).click();
    await expect(driver.heading(settlementRef(bacPayout.payout.id), { level: 1 })).toBeVisible();
    await expect(driver.reverseButton()).toHaveCount(0);
    await expect(driver.downloadPdfButton()).toBeVisible();

    await driver.openDetail(ivvPayout.payout.id);
    await expect(driver.main().getByText('No access to seller settlements').first()).toBeVisible();

    const sellerAuth = await loginMockViaApi(seller.user.id);
    const { backendUrl } = getVerifyEnv();
    const deniedList = await fetch(`${backendUrl}/seller-payouts`, {
      headers: { Authorization: `Bearer ${sellerAuth.token}` },
    });
    expect(deniedList.status).toBe(403);

    await driver.signInMock(plain.user.id);
    await expect(driver.heading('No backoffice access', { level: 1 })).toBeVisible();
  });

  test('S10: Maintenance mode gates regular treasurers while override admins keep access', async ({
    page,
  }) => {
    const treasurer = await arrangeTreasurer(
      'ss-s10-treasurer@sudosos.test',
      'Tessa',
      'Treasurer',
    );
    const admin = await scenario.arrangeUser({
      email: 'ss-s10-admin@sudosos.test',
      firstName: 'Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
      password: 'override-admin-pass',
    });

    const driver = new BackofficeSellerSettlementsDriver(page);
    const treasurerToken = await driver.signInMock(treasurer.user.id);
    await expect(driver.heading('Seller settlements', { level: 1 })).toBeVisible();

    await scenario.setMaintenance(true);
    try {
      const { backendUrl } = getVerifyEnv();
      const blocked = await fetch(`${backendUrl}/seller-payouts`, {
        headers: { Authorization: `Bearer ${treasurerToken}` },
      });
      expect(blocked.status).toBe(503);

      await driver.reload();
      await expect(page.getByText(/maintenance/i).first()).toBeVisible();

      const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
      await driver.open('/backoffice/login');
      await driver.storeToken(adminAuth.token);
      await driver.openDirectory();
      await expect(driver.heading('Seller settlements', { level: 1 })).toBeVisible();
    } finally {
      await scenario.setMaintenance(false);
    }
  });
});
