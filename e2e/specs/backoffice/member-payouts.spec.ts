import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  BackofficeMemberPayoutsDriver,
  payoutRef,
} from '../../drivers/backoffice-member-payouts-driver';
import {
  getVerifyEnv,
  loginLocalViaApi,
  runScenario,
  scenario,
} from '../../fixtures/scenario';

const TREASURER_PERMISSIONS = [
  'get:all:PayoutRequest:*',
  'create:all:PayoutRequest:*',
  'update:all:PayoutRequest:*',
  'get:all:User:id,firstName,lastName',
  'get:all:Balance:*',
];

async function arrangeTreasurer(email: string, firstName: string, lastName: string, balanceCents = 0) {
  const created = await scenario.arrangeUser({
    email,
    firstName,
    lastName,
    type: 'MEMBER',
    balanceCents,
  });
  await scenario.arrangeCustomRole({
    email,
    roleName: 'SudoSOS - BAC PM',
    permissions: TREASURER_PERMISSIONS,
  });
  return created;
}

async function apiProbe(
  path: string,
  options: { token?: string; method?: string; body?: unknown } = {},
) {
  const { backendUrl } = getVerifyEnv();
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(`${backendUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

test.describe('backoffice/member-payouts', () => {
  test.beforeEach(async () => {
    await scenario.reset();
  });

  test('S1: A treasurer filters member payout requests by status, requester, approver, and date, and the view survives reload', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const treasurer = await arrangeTreasurer('mp-s1-treasurer@sudosos.test', 'MpS1', 'Treasurer');
    const secondAdmin = await arrangeTreasurer('mp-s1-admin2@sudosos.test', 'MpS1Second', 'Approver');
    const anna = await scenario.arrangeUser({
      email: 'mp-s1-anna@sudosos.test',
      firstName: 'MpS1Anna',
      lastName: 'Alpha',
      type: 'MEMBER',
      balanceCents: 4000,
    });
    const bram = await scenario.arrangeUser({
      email: 'mp-s1-bram@sudosos.test',
      firstName: 'MpS1Bram',
      lastName: 'Beta',
      type: 'MEMBER',
      inactive: true,
      balanceCents: 1500,
    });
    const carla = await scenario.arrangeUser({
      email: 'mp-s1-carla@sudosos.test',
      firstName: 'MpS1Carla',
      lastName: 'Gamma',
      type: 'MEMBER',
      balanceCents: 1250,
    });

    const daan = await scenario.arrangeUser({
      email: 'mp-s1-daan@sudosos.test',
      firstName: 'MpS1Daan',
      lastName: 'Delta',
      type: 'MEMBER',
      balanceCents: 500,
    });

    const annaApproved = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
      actorUserId: secondAdmin.user.id,
      state: 'approved',
      createdAt: '2026-03-01T10:00:00.000Z',
    });
    await scenario.arrangeUser({ email: anna.user.email, type: 'MEMBER', balanceCents: 2500 });
    const annaPending = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
      createdAt: '2026-03-05T10:00:00.000Z',
    });
    const bramDenied = await scenario.arrangePayoutRequest({
      forUserId: bram.user.id,
      actorUserId: treasurer.user.id,
      state: 'denied',
      createdAt: '2026-03-08T10:00:00.000Z',
    });
    const bramCancelled = await scenario.arrangePayoutRequest({
      forUserId: bram.user.id,
      state: 'cancelled',
      createdAt: '2026-03-10T10:00:00.000Z',
    });
    const carlaPending = await scenario.arrangePayoutRequest({
      forUserId: carla.user.id,
      createdAt: '2026-03-12T10:00:00.000Z',
    });
    const lateOutsideRange = await scenario.arrangePayoutRequest({
      forUserId: daan.user.id,
      createdAt: '2026-03-20T10:00:00.000Z',
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    await driver.signInMock(treasurer.user.id);

    await expect(driver.heading('Member payouts', { level: 1 })).toBeVisible();
    await expect(
      driver.sidebarNav().getByRole('link', { name: 'Member payouts', exact: true }),
    ).toHaveAttribute('aria-current', 'page');

    await expect(driver.payoutLink(annaPending.id)).toBeVisible();
    await expect(driver.payoutLink(annaApproved.id)).toBeVisible();
    await expect(driver.payoutLink(bramDenied.id)).toBeVisible();
    await expect(driver.payoutLink(bramCancelled.id)).toBeVisible();
    await expect(driver.payoutLink(carlaPending.id)).toBeVisible();

    await driver.saveProofScreenshot('backoffice-member-payouts-s1-directory.png');

    await driver.statusChip('Pending').click();
    await driver.statusChip('Approved').click();
    await expect(driver.payoutLink(annaPending.id)).toBeVisible();
    await expect(driver.payoutLink(annaApproved.id)).toBeVisible();
    await expect(driver.payoutLink(bramDenied.id)).toHaveCount(0);
    await expect(driver.payoutLink(bramCancelled.id)).toHaveCount(0);
    expect(driver.searchParams().getAll('status')).toEqual(['CREATED', 'APPROVED']);

    await driver.requesterFilter().fill('MpS1Anna');
    await page.getByRole('option', { name: /MpS1Anna Alpha/ }).click();
    await expect(driver.payoutLink(annaPending.id)).toBeVisible();
    await expect(driver.payoutLink(carlaPending.id)).toHaveCount(0);

    await driver.clearFiltersButton().click();
    await driver.approverFilter().fill('MpS1Second');
    await page.getByRole('option', { name: /MpS1Second Approver/ }).click();
    await expect(driver.payoutLink(annaApproved.id)).toBeVisible();
    await expect(driver.payoutLink(annaPending.id)).toHaveCount(0);

    await driver.clearFiltersButton().click();
    await driver.fromInput().fill('2026-03-01');
    await driver.tillInput().fill('2026-03-12');
    await expect(driver.payoutLink(carlaPending.id)).toBeVisible();
    await expect(driver.payoutLink(lateOutsideRange.id)).toHaveCount(0);

    await driver.clearFiltersButton().click();
    await driver.openDirectory('?pageSize=5&page=2');
    await expect(page.getByText(/Page 2 of/)).toBeVisible();
    await driver.reload();
    await expect(page.getByText(/Page 2 of/)).toBeVisible();
    await driver.goBack();
    expect(driver.searchParams().get('page')).toBeNull();
  });

  test('S2: A treasurer sees the balance to pay out, the bank details and the status history of a payout request', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);

    const treasurer = await arrangeTreasurer('mp-s2-treasurer@sudosos.test', 'MpS2', 'Treasurer');
    const secondAdmin = await arrangeTreasurer('mp-s2-admin2@sudosos.test', 'MpS2Second', 'Admin');
    const bram = await scenario.arrangeUser({
      email: 'mp-s2-bram@sudosos.test',
      firstName: 'MpS2Bram',
      lastName: 'Berg',
      type: 'MEMBER',
      inactive: true,
      balanceCents: 3250,
    });
    const anna = await scenario.arrangeUser({
      email: 'mp-s2-anna@sudosos.test',
      firstName: 'MpS2Anna',
      lastName: 'Approved',
      type: 'MEMBER',
      balanceCents: 4000,
    });
    const carla = await scenario.arrangeUser({
      email: 'mp-s2-carla@sudosos.test',
      firstName: 'MpS2Carla',
      lastName: 'Denied',
      type: 'MEMBER',
      balanceCents: 2000,
    });
    const deletedMember = await scenario.arrangeUser({
      email: 'mp-s2-deleted@sudosos.test',
      firstName: 'MpS2Ghost',
      lastName: 'Member',
      type: 'MEMBER',
      balanceCents: 1000,
    });

    const bramPending = await scenario.arrangePayoutRequest({
      forUserId: bram.user.id,
      bankAccountName: 'B. van den Berg',
      bankAccountNumber: 'NL22ABNA0528195913',
    });
    const annaApproved = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
      actorUserId: secondAdmin.user.id,
      state: 'approved',
    });
    const carlaDenied = await scenario.arrangePayoutRequest({
      forUserId: carla.user.id,
      actorUserId: secondAdmin.user.id,
      state: 'denied',
    });
    const deletedPending = await scenario.arrangePayoutRequest({
      forUserId: deletedMember.user.id,
      markRequesterDeleted: true,
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    const token = await driver.signInMock(
      treasurer.user.id,
      `/backoffice/member-payouts/${bramPending.id}`,
    );

    await expect(
      driver.heading(payoutRef(bramPending.id), { level: 1 }),
    ).toBeVisible();
    await expect(page.getByTestId('payout-transfer-card')).toContainText('€32,50');
    await expect(page.getByText('B. van den Berg')).toBeVisible();
    await expect(page.getByText('NL22 ABNA 0528 1959 13')).toBeVisible();
    await expect(page.getByText('Inactive', { exact: true })).toBeVisible();
    await expect(driver.approveButton()).toBeEnabled();
    await expect(driver.denyButton()).toBeEnabled();
    await expect(driver.cancelButton()).toHaveCount(0);
    await expect(driver.downloadPdfButton()).toHaveCount(0);

    await page.getByRole('button', { name: 'Copy IBAN' }).click();
    await expect(page.getByText('Copied').first()).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('NL22 ABNA 0528 1959 13');
    await driver.saveProofScreenshot('backoffice-member-payouts-s2-detail-pending.png');

    await driver.openDetail(annaApproved.id);
    await expect(page.getByText('by MpS2Second Admin')).toBeVisible();
    await expect(driver.downloadPdfButton()).toBeVisible();
    await expect(driver.approveButton()).toHaveCount(0);

    await driver.openDetail(carlaDenied.id);
    await expect(page.getByText('by MpS2Second Admin')).toBeVisible();
    await expect(driver.approveButton()).toHaveCount(0);
    await expect(driver.downloadPdfButton()).toHaveCount(0);

    await driver.openDetail(deletedPending.id);
    await expect(page.getByText('Deleted', { exact: true })).toBeVisible();
    await expect(driver.approveButton()).toHaveCount(0);
    await expect(driver.denyButton()).toBeEnabled();

    const deletedApproveProbe = await apiProbe(
      `/payout-requests/${deletedPending.id}/approve`,
      { token, method: 'POST', body: { amount: { amount: 1000, currency: 'EUR', precision: 2 } } },
    );
    expect(deletedApproveProbe.status).toBe(409);
    expect(await deletedApproveProbe.json()).toMatchObject({ code: 'USER_DELETED' });

    await driver.openDetail(999999);
    await expect(page.getByText('This payout request does not exist or the link is invalid.')).toBeVisible();
  });

  test("S3: A treasurer approves a pending payout request and the full balance is taken off once", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const treasurer = await arrangeTreasurer('mp-s3-treasurer@sudosos.test', 'MpS3', 'Treasurer');
    const bram = await scenario.arrangeUser({
      email: 'mp-s3-bram@sudosos.test',
      firstName: 'MpS3Bram',
      lastName: 'Alumnus',
      type: 'MEMBER',
      inactive: true,
      balanceCents: 4250,
    });
    const req = await scenario.arrangePayoutRequest({
      forUserId: bram.user.id,
      bankAccountName: 'B. van den Berg',
      bankAccountNumber: 'NL22ABNA0528195913',
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    await driver.signInMock(treasurer.user.id, `/backoffice/member-payouts/${req.id}`);

    await driver.approveButton().click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(driver.approveButton()).toBeVisible();

    await driver.approveButton().click();
    await expect(page.getByText(/SudoSOS does not transfer the money: you do that by hand/)).toBeVisible();
    await driver.confirmApprovalButton().click();

    await expect(driver.downloadPdfButton()).toBeVisible();
    await expect(driver.approveButton()).toHaveCount(0);
    await expect(page.getByText('by MpS3 Treasurer')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-member-payouts-s3-approved.png');

    const inspected = await scenario.inspectPayoutRequest(req.id);
    expect(inspected.found).toBe(true);
    expect(inspected.payoutRequest?.status).toBe('APPROVED');
    expect(inspected.payoutRequest?.approvedBy?.id).toBe(treasurer.user.id);
    expect(inspected.transferId).not.toBeNull();
    expect(inspected.transferAmountCents).toBe(4250);
    expect(inspected.transferDescription).toBe('Payout Request');
    expect(inspected.requesterBalanceCents).toBe(0);
    expect(inspected.requesterActive).toBe(false);
    expect(inspected.auditActions).toContain('payout_request.update_status');

    const balanceCheck = await runScenario<{ ok: boolean; balance: number; cached: number }>([
      'verify-balances',
      '--wallet',
      '--user-id',
      String(bram.user.id),
    ]);
    expect(balanceCheck.ok).toBe(true);
    expect(balanceCheck.balance).toBe(0);
    expect(balanceCheck.cached).toBe(0);
  });

  test('S4: A treasurer never approves an amount they did not see, and stops when nothing is left or someone else was first', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const treasurer = await arrangeTreasurer('mp-s4-treasurer@sudosos.test', 'MpS4', 'Treasurer');
    const secondAdmin = await arrangeTreasurer('mp-s4-admin2@sudosos.test', 'MpS4Second', 'Admin');
    const setBalanceWhileWaiting = (email: string, balanceCents: number) =>
      scenario.arrangeUser({ email, type: 'MEMBER', inactive: true, balanceCents });

    const anna = await scenario.arrangeUser({
      email: 'mp-s4-anna@sudosos.test',
      firstName: 'MpS4Anna',
      lastName: 'Changed',
      type: 'MEMBER',
      balanceCents: 4250,
    });
    const carla = await scenario.arrangeUser({
      email: 'mp-s4-carla@sudosos.test',
      firstName: 'MpS4Carla',
      lastName: 'Empty',
      type: 'MEMBER',
      balanceCents: 1500,
    });
    const daan = await scenario.arrangeUser({
      email: 'mp-s4-daan@sudosos.test',
      firstName: 'MpS4Daan',
      lastName: 'Race',
      type: 'MEMBER',
      balanceCents: 1000,
    });
    const annaReq = await scenario.arrangePayoutRequest({ forUserId: anna.user.id });
    const carlaReq = await scenario.arrangePayoutRequest({ forUserId: carla.user.id });
    const daanReq = await scenario.arrangePayoutRequest({ forUserId: daan.user.id });

    const driver = new BackofficeMemberPayoutsDriver(page);
    await driver.signInMock(treasurer.user.id, `/backoffice/member-payouts/${annaReq.id}`);
    const dialog = page.getByRole('dialog');

    await driver.approveButton().click();
    await expect(dialog).toContainText('€42,50');
    await setBalanceWhileWaiting(anna.user.email, 3250);
    const refused = page.waitForResponse((response) =>
      response.url().endsWith(`/payout-requests/${annaReq.id}/approve`),
    );
    await driver.confirmApprovalButton().click();
    const refusal = await refused;
    expect(refusal.status()).toBe(409);
    expect(await refusal.json()).toMatchObject({ code: 'AMOUNT_CHANGED' });
    await expect(
      dialog.getByText('The balance changed. Check the new amount and confirm again.'),
    ).toBeVisible();
    await expect(dialog).toContainText('€32,50');
    await expect(dialog).not.toContainText('€42,50');
    await driver.saveProofScreenshot('backoffice-member-payouts-s4-amount-changed.png');

    const waiting = await scenario.inspectPayoutRequest(annaReq.id);
    expect(waiting.payoutRequest?.status).toBe('CREATED');
    expect(waiting.transferId).toBeNull();
    expect(waiting.requesterBalanceCents).toBe(3250);

    await driver.confirmApprovalButton().click();
    await expect(driver.downloadPdfButton()).toBeVisible();
    const approved = await scenario.inspectPayoutRequest(annaReq.id);
    expect(approved.payoutRequest?.status).toBe('APPROVED');
    expect(approved.transferAmountCents).toBe(3250);
    expect(approved.requesterBalanceCents).toBe(0);

    await driver.openDetail(carlaReq.id);
    await driver.approveButton().click();
    await setBalanceWhileWaiting(carla.user.email, 0);
    await driver.confirmApprovalButton().click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByText(
        'This account has no positive balance to pay out. You can only deny this request.',
      ),
    ).toBeVisible();
    await expect(driver.approveButton()).toHaveCount(0);
    await expect(driver.denyButton()).toBeEnabled();
    const empty = await scenario.inspectPayoutRequest(carlaReq.id);
    expect(empty.payoutRequest?.status).toBe('CREATED');
    expect(empty.transferId).toBeNull();

    await driver.openDetail(daanReq.id);
    await driver.approveButton().click();
    await scenario.transitionPayoutRequest({
      id: daanReq.id,
      state: 'approved',
      actorUserId: secondAdmin.user.id,
    });
    await driver.confirmApprovalButton().click();
    await expect(page.getByText('This payout request is no longer pending.')).toBeVisible();
    await expect(driver.downloadPdfButton()).toBeVisible();
  });

  test('S5: A treasurer denies a pending request and handles a concurrent state change without silent failure', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const treasurer = await arrangeTreasurer('mp-s5-treasurer@sudosos.test', 'MpS5', 'Treasurer');
    const anna = await scenario.arrangeUser({
      email: 'mp-s5-anna@sudosos.test',
      firstName: 'MpS5Anna',
      lastName: 'Deny',
      type: 'MEMBER',
      balanceCents: 3000,
    });
    const bram = await scenario.arrangeUser({
      email: 'mp-s5-bram@sudosos.test',
      firstName: 'MpS5Bram',
      lastName: 'Cancel',
      type: 'MEMBER',
      balanceCents: 1800,
    });
    const reqD = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
    });
    const reqE = await scenario.arrangePayoutRequest({
      forUserId: bram.user.id,
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    await driver.signInMock(treasurer.user.id, `/backoffice/member-payouts/${reqD.id}`);

    await driver.denyButton().click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(driver.denyButton()).toBeVisible();

    await driver.denyButton().click();
    await page.getByRole('button', { name: 'Confirm denial', exact: true }).click();
    await expect(driver.denyButton()).toHaveCount(0);
    await expect(page.getByText('by MpS5 Treasurer')).toBeVisible();

    const inspectedD = await scenario.inspectPayoutRequest(reqD.id);
    expect(inspectedD.payoutRequest?.status).toBe('DENIED');
    expect(inspectedD.transferId).toBeNull();
    expect(inspectedD.requesterBalanceCents).toBe(3000);
    expect(inspectedD.requesterActive).toBe(true);

    await driver.openDetail(reqE.id);
    await expect(driver.denyButton()).toBeEnabled();
    await scenario.transitionPayoutRequest({
      id: reqE.id,
      state: 'cancelled',
      actorUserId: bram.user.id,
    });
    await driver.denyButton().click();
    await page.getByRole('button', { name: 'Confirm denial', exact: true }).click();
    await expect(page.getByText('This payout request is no longer pending.')).toBeVisible();
    await expect(page.getByText('Cancelled').first()).toBeVisible();
  });

  test("S6: A treasurer cannot cancel another member's request, but can cancel their own pending request", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const treasurer = await arrangeTreasurer(
      'mp-s6-treasurer@sudosos.test',
      'MpS6',
      'Treasurer',
      2500,
    );
    const anna = await scenario.arrangeUser({
      email: 'mp-s6-anna@sudosos.test',
      firstName: 'MpS6Anna',
      lastName: 'Other',
      type: 'MEMBER',
      balanceCents: 2000,
    });
    const annaReq = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
    });
    const ownReq = await scenario.arrangePayoutRequest({
      forUserId: treasurer.user.id,
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    const token = await driver.signInMock(
      treasurer.user.id,
      `/backoffice/member-payouts/${annaReq.id}`,
    );

    await expect(driver.approveButton()).toBeVisible();
    await expect(driver.cancelButton()).toHaveCount(0);

    const probe = await apiProbe(`/payout-requests/${annaReq.id}/cancel`, {
      token,
      method: 'POST',
    });
    expect(probe.status).toBe(403);
    expect(await probe.json()).toMatchObject({ code: 'FORBIDDEN_STATE_CHANGE' });

    await driver.openDetail(ownReq.id);
    await expect(driver.cancelButton()).toBeVisible();
    await driver.cancelButton().click();
    await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(driver.cancelButton()).toHaveCount(0);
    await expect(page.getByText('by MpS6 Treasurer')).toHaveCount(2);

    const inspectedOwn = await scenario.inspectPayoutRequest(ownReq.id);
    expect(inspectedOwn.payoutRequest?.status).toBe('CANCELLED');
    expect(inspectedOwn.transferId).toBeNull();
    expect(inspectedOwn.requesterBalanceCents).toBe(2500);
    expect(inspectedOwn.requesterActive).toBe(true);
  });

  test('S7: A treasurer downloads the authenticated payout receipt PDF for an approved request', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const treasurer = await arrangeTreasurer('mp-s7-treasurer@sudosos.test', 'MpS7', 'Treasurer');
    const bram = await scenario.arrangeUser({
      email: 'mp-s7-bram@sudosos.test',
      firstName: 'MpS7Bram',
      lastName: 'Pdf',
      type: 'MEMBER',
      balanceCents: 3500,
    });
    const anna = await scenario.arrangeUser({
      email: 'mp-s7-anna@sudosos.test',
      firstName: 'MpS7Anna',
      lastName: 'Pending',
      type: 'MEMBER',
      balanceCents: 1500,
    });
    const approvedReq = await scenario.arrangePayoutRequest({
      forUserId: bram.user.id,
      actorUserId: treasurer.user.id,
      state: 'approved',
    });
    const pendingReq = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    const token = await driver.signInMock(
      treasurer.user.id,
      `/backoffice/member-payouts/${approvedReq.id}`,
    );

    const download = await driver.capturePdfDownload();
    expect(download.suggestedFilename()).toBe(`payout-request-${approvedReq.id}.pdf`);
    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    const bytes = await readFile(filePath!);
    expect(bytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const inspected = await scenario.inspectPayoutRequest(approvedReq.id);
    expect(inspected.pdfCount).toBe(1);

    await driver.openDetail(pendingReq.id);
    await expect(driver.downloadPdfButton()).toHaveCount(0);

    const unauthProbe = await apiProbe(
      `/payout-requests/${approvedReq.id}/pdf/download`,
    );
    expect(unauthProbe.status).toBe(401);

    const pendingPdfProbe = await apiProbe(
      `/payout-requests/${pendingReq.id}/pdf/download`,
      { token },
    );
    expect(pendingPdfProbe.status).toBe(409);
    expect(await pendingPdfProbe.json()).toMatchObject({ code: 'PAYOUT_REQUEST_NOT_APPROVED' });
  });

  test('S8: A treasurer creates a payout request on behalf of an inactive, pre-ToS alumnus and invalid input is rejected cleanly', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const treasurer = await arrangeTreasurer('mp-s8-treasurer@sudosos.test', 'MpS8', 'Treasurer');
    const bram = await scenario.arrangeUser({
      email: 'mp-s8-bram@sudosos.test',
      firstName: 'MpS8Bram',
      lastName: 'Alumni',
      type: 'MEMBER',
      inactive: true,
      skipTos: true,
      balanceCents: 2740,
    });
    await scenario.arrangeUser({
      email: 'mp-s8-anna@sudosos.test',
      firstName: 'MpS8Anna',
      lastName: 'Zero',
      type: 'MEMBER',
      balanceCents: 0,
    });
    await scenario.arrangeUser({
      email: 'mp-s8-invoice@sudosos.test',
      firstName: 'MpS8Invoice',
      lastName: 'Example',
      type: 'INVOICE',
      balanceCents: 1000,
    });
    const deletedMember = await scenario.arrangeUser({
      email: 'mp-s8-deleted@sudosos.test',
      firstName: 'MpS8Deleted',
      lastName: 'Gone',
      type: 'MEMBER',
      balanceCents: 0,
    });
    await scenario.deleteUser(deletedMember.user.email);

    const driver = new BackofficeMemberPayoutsDriver(page);
    await driver.signInMock(treasurer.user.id);

    await driver.newPayoutButton().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const requesterInput = dialog.getByRole('combobox', { name: 'Requester', exact: true });
    await requesterInput.fill('MpS8Deleted');
    await expect(page.getByText('No matching users found.')).toBeVisible();

    await requesterInput.fill('MpS8Invoice');
    await expect(page.getByText('Not eligible for member payouts')).toBeVisible();

    const submit = dialog.getByRole('button', { name: 'Create payout request', exact: true });
    await requesterInput.fill('MpS8Anna');
    await page.getByRole('option', { name: /MpS8Anna Zero/ }).click();
    await expect(
      dialog.getByText('This account has no positive balance to pay out.'),
    ).toBeVisible();
    await expect(submit).toBeDisabled();

    await requesterInput.fill('MpS8Bram');
    await page.getByRole('option', { name: /MpS8Bram Alumni/ }).click();
    await expect(dialog.getByText('Inactive', { exact: true })).toBeVisible();
    await expect(dialog).toContainText('€27,40');
    await expect(dialog.getByLabel('Account holder name')).toHaveValue('MpS8Bram Alumni');

    await dialog.getByLabel('Account holder name').fill('');
    await dialog.getByLabel('IBAN').fill('NL00 ABNA 0528195913');
    await submit.click();
    await expect(dialog.getByText('Enter the bank account holder name.')).toBeVisible();
    await expect(dialog.getByText('Enter a valid IBAN.')).toBeVisible();

    await dialog.getByLabel('Account holder name').fill('B. van den Berg');
    await dialog.getByLabel('IBAN').fill('nl22 abna 0528 1959 13');
    const other = await scenario.arrangePayoutRequest({ forUserId: bram.user.id });
    await submit.click();
    await expect(
      dialog.getByText('This person already has a pending payout request.'),
    ).toBeVisible();
    await expect(dialog.getByLabel('IBAN')).toHaveValue('nl22 abna 0528 1959 13');

    await scenario.transitionPayoutRequest({
      id: other.id,
      state: 'cancelled',
      actorUserId: bram.user.id,
    });
    await submit.click();

    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/backoffice\/member-payouts\/\d+$/);
    const createdId = Number(page.url().split('/').at(-1));

    const inspected = await scenario.inspectPayoutRequest(createdId);
    expect(inspected.found).toBe(true);
    expect(inspected.payoutRequest?.requestedBy.id).toBe(bram.user.id);
    expect(inspected.payoutRequest?.amount.amount).toBe(2740);
    expect(inspected.payoutRequest?.bankAccountNumber).toBe('NL22ABNA0528195913');
    expect(inspected.payoutRequest?.statuses[0]?.changedBy?.id).toBe(treasurer.user.id);
    expect(inspected.payoutRequest?.status).toBe('CREATED');
    expect(inspected.transferId).toBeNull();
    expect(inspected.requesterBalanceCents).toBe(2740);
  });

  test('S9: Permissions decide the menu, the actions, what the page loads, and direct API calls', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const treasurer = await arrangeTreasurer('mp-s9-treasurer@sudosos.test', 'MpS9', 'Treasurer');
    const plainMember = await scenario.arrangeUser({
      email: 'mp-s9-plain@sudosos.test',
      firstName: 'MpS9Plain',
      lastName: 'User',
      type: 'MEMBER',
    });
    const seller = await scenario.arrangeUser({
      email: 'mp-s9-seller@sudosos.test',
      firstName: 'MpS9Seller',
      lastName: 'Only',
      type: 'LOCAL_USER',
    });
    await scenario.arrangeCustomRole({
      email: seller.user.email,
      roleName: 'Seller',
    });
    const viewer = await scenario.arrangeUser({
      email: 'mp-s9-viewer@sudosos.test',
      firstName: 'MpS9Viewer',
      lastName: 'ReadOnly',
      type: 'MEMBER',
    });
    await scenario.arrangeCustomRole({
      email: viewer.user.email,
      roleName: 'Payouts Read Only',
      permissions: ['get:all:PayoutRequest:*'],
    });
    const target = await scenario.arrangeUser({
      email: 'mp-s9-target@sudosos.test',
      firstName: 'MpS9Target',
      lastName: 'Member',
      type: 'MEMBER',
      balanceCents: 4000,
    });
    const approvedReq = await scenario.arrangePayoutRequest({
      forUserId: target.user.id,
      actorUserId: treasurer.user.id,
      state: 'approved',
    });
    await scenario.arrangeUser({ email: target.user.email, type: 'MEMBER', balanceCents: 1500 });
    const pendingReq = await scenario.arrangePayoutRequest({ forUserId: target.user.id });

    const driver = new BackofficeMemberPayoutsDriver(page);
    const plainToken = await driver.signInMock(plainMember.user.id, '/backoffice/member-payouts');
    await expect(page.getByRole('heading', { name: 'No backoffice access', level: 1 })).toBeVisible();

    await driver.signInMock(seller.user.id, '/backoffice/member-payouts');
    await expect(
      driver.sidebarNav().getByRole('link', { name: 'Member payouts', exact: true }),
    ).toHaveCount(0);
    await expect(page.getByText('No access to member payouts')).toBeVisible();

    for (const [path, method] of [
      ['/payout-requests', 'GET'],
      [`/payout-requests/${pendingReq.id}`, 'GET'],
      [`/payout-requests/${pendingReq.id}/approve`, 'POST'],
      [`/payout-requests/${pendingReq.id}/deny`, 'POST'],
      [`/payout-requests/${approvedReq.id}/pdf/download`, 'GET'],
    ] as const) {
      const probe = await apiProbe(path, { token: plainToken, method });
      expect(probe.status).toBe(403);
    }

    const recorder = driver.recordApiRequests();
    const viewerToken = await driver.signInMock(viewer.user.id, '/backoffice/member-payouts');
    await expect(driver.payoutLink(pendingReq.id)).toBeVisible();
    await expect(driver.newPayoutButton()).toHaveCount(0);
    await expect(driver.requesterFilter()).toHaveCount(0);

    await driver.openDetail(approvedReq.id);
    await expect(driver.downloadPdfButton()).toBeVisible();
    await expect(driver.approveButton()).toHaveCount(0);
    await expect(driver.denyButton()).toHaveCount(0);
    recorder.stop();

    expect(
      recorder.requests.filter(
        (r) => r.path.startsWith('/users') || r.path.startsWith('/balances'),
      ),
    ).toHaveLength(0);

    const viewerApproveProbe = await apiProbe(
      `/payout-requests/${pendingReq.id}/approve`,
      { token: viewerToken, method: 'POST' },
    );
    expect(viewerApproveProbe.status).toBe(403);
  });

  test('S10: Maintenance blocks ordinary sessions while an override administrator keeps working', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const treasurer = await arrangeTreasurer('mp-s10-treasurer@sudosos.test', 'MpS10', 'Treasurer');
    const overrideAdmin = await scenario.arrangeUser({
      email: 'mp-s10-admin@sudosos.test',
      firstName: 'MpS10Admin',
      lastName: 'Override',
      type: 'LOCAL_ADMIN',
      password: 'override-admin-pass',
    });
    const anna = await scenario.arrangeUser({
      email: 'mp-s10-anna@sudosos.test',
      firstName: 'MpS10Anna',
      lastName: 'Maint',
      type: 'MEMBER',
      balanceCents: 3000,
    });
    const req = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    const treasurerToken = await driver.signInMock(treasurer.user.id);
    await expect(driver.payoutLink(req.id)).toBeVisible();

    await scenario.setMaintenance(true);
    try {
      const blockedProbe = await apiProbe('/payout-requests', { token: treasurerToken });
      expect(blockedProbe.status).toBe(503);

      await driver.reload();
      await expect(page.getByText(/maintenance/i).first()).toBeVisible();

      const adminAuth = await loginLocalViaApi(
        overrideAdmin.credentials.email,
        overrideAdmin.credentials.password,
      );
      await driver.open('/backoffice/login');
      await driver.storeToken(adminAuth.token);
      await driver.openDetail(req.id);
      await expect(driver.denyButton()).toBeEnabled();
      await driver.denyButton().click();
      await page.getByRole('button', { name: 'Confirm denial', exact: true }).click();
      await expect(driver.denyButton()).toHaveCount(0);
      await expect(page.getByText('by MpS10Admin Override')).toBeVisible();

      const inspected = await scenario.inspectPayoutRequest(req.id);
      expect(inspected.payoutRequest?.status).toBe('DENIED');
    } finally {
      await scenario.setMaintenance(false);
    }
  });
});
