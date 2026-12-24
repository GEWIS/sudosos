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
  test.beforeAll(async () => {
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
      balanceCents: 10000,
    });
    const bram = await scenario.arrangeUser({
      email: 'mp-s1-bram@sudosos.test',
      firstName: 'MpS1Bram',
      lastName: 'Beta',
      type: 'MEMBER',
      inactive: true,
      balanceCents: 5000,
    });
    const carla = await scenario.arrangeUser({
      email: 'mp-s1-carla@sudosos.test',
      firstName: 'MpS1Carla',
      lastName: 'Gamma',
      type: 'MEMBER',
      balanceCents: 5000,
    });

    const annaPending = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
      amountCents: 2500,
      state: 'created',
      createdAt: '2026-03-01T10:00:00.000Z',
    });
    const annaApproved = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
      actorUserId: secondAdmin.user.id,
      amountCents: 4000,
      state: 'approved',
      createdAt: '2026-03-05T10:00:00.000Z',
    });
    const bramDenied = await scenario.arrangePayoutRequest({
      forUserId: bram.user.id,
      actorUserId: treasurer.user.id,
      amountCents: 1500,
      state: 'denied',
      createdAt: '2026-03-08T10:00:00.000Z',
    });
    const bramCancelled = await scenario.arrangePayoutRequest({
      forUserId: bram.user.id,
      amountCents: 1000,
      state: 'cancelled',
      createdAt: '2026-03-10T10:00:00.000Z',
    });
    const carlaPending = await scenario.arrangePayoutRequest({
      forUserId: carla.user.id,
      amountCents: 1250,
      state: 'created',
      createdAt: '2026-03-12T10:00:00.000Z',
    });
    const lateOutsideRange = await scenario.arrangePayoutRequest({
      forUserId: carla.user.id,
      amountCents: 500,
      state: 'created',
      createdAt: '2026-03-20T10:00:00.000Z',
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    await driver.signInMock(treasurer.user.id);

    await expect(driver.heading('Member payouts', { level: 1 })).toBeVisible();
    await expect(
      driver.sidebarNav().getByRole('link', { name: 'Member payouts', exact: true }),
    ).toHaveAttribute('aria-current', 'page');

    await expect(driver.payoutLink(annaPending.payoutRequest.id)).toBeVisible();
    await expect(driver.payoutLink(annaApproved.payoutRequest.id)).toBeVisible();
    await expect(driver.payoutLink(bramDenied.payoutRequest.id)).toBeVisible();
    await expect(driver.payoutLink(bramCancelled.payoutRequest.id)).toBeVisible();
    await expect(driver.payoutLink(carlaPending.payoutRequest.id)).toBeVisible();

    await driver.saveProofScreenshot('backoffice-member-payouts-s1-directory.png');

    await driver.statusChip('Pending').click();
    await driver.statusChip('Approved').click();
    await expect(driver.payoutLink(annaPending.payoutRequest.id)).toBeVisible();
    await expect(driver.payoutLink(annaApproved.payoutRequest.id)).toBeVisible();
    await expect(driver.payoutLink(bramDenied.payoutRequest.id)).toHaveCount(0);
    await expect(driver.payoutLink(bramCancelled.payoutRequest.id)).toHaveCount(0);
    expect(driver.searchParams().getAll('status')).toEqual(['CREATED', 'APPROVED']);

    await driver.requesterFilter().fill('MpS1Anna');
    await page.getByRole('option', { name: /MpS1Anna Alpha/ }).click();
    await expect(driver.payoutLink(annaPending.payoutRequest.id)).toBeVisible();
    await expect(driver.payoutLink(carlaPending.payoutRequest.id)).toHaveCount(0);

    await driver.clearFiltersButton().click();
    await driver.approverFilter().fill('MpS1Second');
    await page.getByRole('option', { name: /MpS1Second Approver/ }).click();
    await expect(driver.payoutLink(annaApproved.payoutRequest.id)).toBeVisible();
    await expect(driver.payoutLink(annaPending.payoutRequest.id)).toHaveCount(0);

    await driver.clearFiltersButton().click();
    await driver.fromInput().fill('2026-03-01');
    await driver.tillInput().fill('2026-03-12');
    await expect(driver.payoutLink(carlaPending.payoutRequest.id)).toBeVisible();
    await expect(driver.payoutLink(lateOutsideRange.payoutRequest.id)).toHaveCount(0);

    await driver.clearFiltersButton().click();
    await driver.openDirectory('?pageSize=5&page=2');
    await expect(page.getByText(/Page 2 of/)).toBeVisible();
    await driver.reload();
    await expect(page.getByText(/Page 2 of/)).toBeVisible();
    await driver.goBack();
    expect(driver.searchParams().get('page')).toBeNull();
  });

  test('S2: A treasurer inspects bank details, live balance, and status history on a payout request detail page', async ({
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
      balanceCents: 5000,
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
      amountCents: 2000,
      bankAccountName: 'B. van den Berg',
      bankAccountNumber: 'NL22 ABNA 0528195913',
      state: 'created',
    });
    const annaApproved = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
      actorUserId: secondAdmin.user.id,
      amountCents: 4000,
      state: 'approved',
    });
    const carlaDenied = await scenario.arrangePayoutRequest({
      forUserId: carla.user.id,
      actorUserId: secondAdmin.user.id,
      amountCents: 1500,
      state: 'denied',
    });
    const deletedPending = await scenario.arrangePayoutRequest({
      forUserId: deletedMember.user.id,
      amountCents: 500,
      state: 'created',
      markRequesterDeleted: true,
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    const token = await driver.signInMock(
      treasurer.user.id,
      `/backoffice/member-payouts/${bramPending.payoutRequest.id}`,
    );

    await expect(
      driver.heading(payoutRef(bramPending.payoutRequest.id), { level: 1 }),
    ).toBeVisible();
    await expect(page.getByText('B. van den Berg')).toBeVisible();
    await expect(page.getByText('NL22 ABNA 0528195913')).toBeVisible();
    await expect(page.getByText('Inactive')).toBeVisible();
    await expect(driver.approveButton()).toBeEnabled();
    await expect(driver.denyButton()).toBeEnabled();
    await expect(driver.cancelButton()).toHaveCount(0);
    await expect(driver.downloadPdfButton()).toHaveCount(0);

    await page.getByRole('button', { name: 'Copy IBAN' }).click();
    await expect(page.getByText('Copied').first()).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('NL22 ABNA 0528195913');
    await driver.saveProofScreenshot('backoffice-member-payouts-s2-detail-pending.png');

    await driver.openDetail(annaApproved.payoutRequest.id);
    await expect(page.getByText('by MpS2Second Admin')).toBeVisible();
    await expect(driver.downloadPdfButton()).toBeVisible();
    await expect(driver.approveButton()).toHaveCount(0);

    await driver.openDetail(carlaDenied.payoutRequest.id);
    await expect(page.getByText('by MpS2Second Admin')).toBeVisible();
    await expect(driver.approveButton()).toHaveCount(0);
    await expect(driver.downloadPdfButton()).toHaveCount(0);

    await driver.openDetail(deletedPending.payoutRequest.id);
    await expect(page.getByText('Deleted', { exact: true })).toBeVisible();
    await expect(driver.approveButton()).toHaveCount(0);
    await expect(driver.denyButton()).toBeEnabled();

    const deletedApproveProbe = await apiProbe(
      `/payout-requests/${deletedPending.payoutRequest.id}/approve`,
      { token, method: 'POST' },
    );
    expect(deletedApproveProbe.status).toBe(409);
    expect(await deletedApproveProbe.json()).toMatchObject({ code: 'USER_DELETED' });

    await driver.openDetail(999999);
    await expect(page.getByText('This payout request does not exist or the link is invalid.')).toBeVisible();
  });

  test("S3: A treasurer approves a pending payout request and the requester's balance is debited once", async ({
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
      amountCents: 4250,
      bankAccountName: 'B. van den Berg',
      bankAccountNumber: 'NL22 ABNA 0528195913',
      state: 'created',
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    await driver.signInMock(treasurer.user.id, `/backoffice/member-payouts/${req.payoutRequest.id}`);

    await driver.approveButton().click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(driver.approveButton()).toBeVisible();

    await driver.approveButton().click();
    await expect(page.getByText(/does not execute the SEPA bank transfer/)).toBeVisible();
    await page.getByRole('button', { name: 'Confirm approval', exact: true }).click();

    await expect(driver.downloadPdfButton()).toBeVisible();
    await expect(driver.approveButton()).toHaveCount(0);
    await expect(page.getByText('by MpS3 Treasurer')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-member-payouts-s3-approved.png');

    const inspected = await scenario.inspectPayoutRequest(req.payoutRequest.id);
    expect(inspected.found).toBe(true);
    expect(inspected.payoutRequest?.status).toBe('APPROVED');
    expect(inspected.payoutRequest?.approvedBy?.id).toBe(treasurer.user.id);
    expect(inspected.transferId).not.toBeNull();
    expect(inspected.transferAmountCents).toBe(4250);
    expect(inspected.transferDescription).toBe('Payout Request');
    expect(inspected.requesterBalanceCents).toBe(0);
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

  test('S4: Approving fails cleanly when the balance dropped, a second open request spent it, or another admin already approved it', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const treasurer = await arrangeTreasurer('mp-s4-treasurer@sudosos.test', 'MpS4', 'Treasurer');
    const secondAdmin = await arrangeTreasurer('mp-s4-admin2@sudosos.test', 'MpS4Second', 'Admin');

    const anna = await scenario.arrangeUser({
      email: 'mp-s4-anna@sudosos.test',
      firstName: 'MpS4Anna',
      lastName: 'Split',
      type: 'MEMBER',
      balanceCents: 2500,
    });
    const reqA = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
      amountCents: 2000,
      state: 'created',
    });
    const reqB = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
      amountCents: 2000,
      state: 'created',
    });

    const carla = await scenario.arrangeUser({
      email: 'mp-s4-carla@sudosos.test',
      firstName: 'MpS4Carla',
      lastName: 'Low',
      type: 'MEMBER',
      balanceCents: 1500,
    });
    const reqC = await scenario.arrangePayoutRequest({
      forUserId: carla.user.id,
      amountCents: 1500,
      state: 'created',
    });
    await scenario.arrangePayoutRequest({
      forUserId: carla.user.id,
      actorUserId: secondAdmin.user.id,
      amountCents: 500,
      state: 'approved',
    });

    const daan = await scenario.arrangeUser({
      email: 'mp-s4-daan@sudosos.test',
      firstName: 'MpS4Daan',
      lastName: 'Race',
      type: 'MEMBER',
      balanceCents: 1000,
    });
    const reqF = await scenario.arrangePayoutRequest({
      forUserId: daan.user.id,
      amountCents: 1000,
      state: 'created',
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    await driver.signInMock(treasurer.user.id, `/backoffice/member-payouts/${reqC.payoutRequest.id}`);

    await expect(driver.approveButton()).toBeDisabled();
    await expect(driver.denyButton()).toBeEnabled();

    await driver.openDetail(reqB.payoutRequest.id);
    await expect(driver.approveButton()).toBeEnabled();
    await scenario.transitionPayoutRequest({
      id: reqA.payoutRequest.id,
      state: 'approved',
      actorUserId: secondAdmin.user.id,
    });
    await driver.approveButton().click();
    await page.getByRole('button', { name: 'Confirm approval', exact: true }).click();
    await expect(page.getByText('Insufficient balance to cover this payout request.')).toBeVisible();
    await expect(driver.approveButton()).toBeDisabled();

    const inspectedB = await scenario.inspectPayoutRequest(reqB.payoutRequest.id);
    expect(inspectedB.payoutRequest?.status).toBe('CREATED');
    expect(inspectedB.requesterBalanceCents).toBe(500);

    await driver.openDetail(reqF.payoutRequest.id);
    await expect(driver.approveButton()).toBeEnabled();
    await scenario.transitionPayoutRequest({
      id: reqF.payoutRequest.id,
      state: 'approved',
      actorUserId: secondAdmin.user.id,
    });
    await driver.approveButton().click();
    await page.getByRole('button', { name: 'Confirm approval', exact: true }).click();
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
    const reqD = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
      amountCents: 1800,
      state: 'created',
    });
    const reqE = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
      amountCents: 1800,
      state: 'created',
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    await driver.signInMock(treasurer.user.id, `/backoffice/member-payouts/${reqD.payoutRequest.id}`);

    await driver.denyButton().click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(driver.denyButton()).toBeVisible();

    await driver.denyButton().click();
    await page.getByRole('button', { name: 'Confirm denial', exact: true }).click();
    await expect(driver.denyButton()).toHaveCount(0);
    await expect(page.getByText('by MpS5 Treasurer')).toBeVisible();

    const inspectedD = await scenario.inspectPayoutRequest(reqD.payoutRequest.id);
    expect(inspectedD.payoutRequest?.status).toBe('DENIED');
    expect(inspectedD.transferId).toBeNull();
    expect(inspectedD.requesterBalanceCents).toBe(3000);

    await driver.openDetail(reqE.payoutRequest.id);
    await expect(driver.denyButton()).toBeEnabled();
    await scenario.transitionPayoutRequest({
      id: reqE.payoutRequest.id,
      state: 'cancelled',
      actorUserId: anna.user.id,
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
      amountCents: 1000,
      state: 'created',
    });
    const ownReq = await scenario.arrangePayoutRequest({
      forUserId: treasurer.user.id,
      amountCents: 1200,
      state: 'created',
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    const token = await driver.signInMock(
      treasurer.user.id,
      `/backoffice/member-payouts/${annaReq.payoutRequest.id}`,
    );

    await expect(driver.approveButton()).toBeVisible();
    await expect(driver.cancelButton()).toHaveCount(0);

    const probe = await apiProbe(`/payout-requests/${annaReq.payoutRequest.id}/cancel`, {
      token,
      method: 'POST',
    });
    expect(probe.status).toBe(403);
    expect(await probe.json()).toMatchObject({ code: 'FORBIDDEN_STATE_CHANGE' });

    await driver.openDetail(ownReq.payoutRequest.id);
    await expect(driver.cancelButton()).toBeVisible();
    await driver.cancelButton().click();
    await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(driver.cancelButton()).toHaveCount(0);
    await expect(page.getByText('by MpS6 Treasurer')).toHaveCount(2);

    const inspectedOwn = await scenario.inspectPayoutRequest(ownReq.payoutRequest.id);
    expect(inspectedOwn.payoutRequest?.status).toBe('CANCELLED');
    expect(inspectedOwn.transferId).toBeNull();
    expect(inspectedOwn.requesterBalanceCents).toBe(2500);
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
      amountCents: 3500,
      state: 'approved',
    });
    const pendingReq = await scenario.arrangePayoutRequest({
      forUserId: anna.user.id,
      amountCents: 1000,
      state: 'created',
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    const token = await driver.signInMock(
      treasurer.user.id,
      `/backoffice/member-payouts/${approvedReq.payoutRequest.id}`,
    );

    const download = await driver.capturePdfDownload();
    expect(download.suggestedFilename()).toBe(`payout-request-${approvedReq.payoutRequest.id}.pdf`);
    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    const bytes = await readFile(filePath!);
    expect(bytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const inspected = await scenario.inspectPayoutRequest(approvedReq.payoutRequest.id);
    expect(inspected.pdfCount).toBe(1);

    await driver.openDetail(pendingReq.payoutRequest.id);
    await expect(driver.downloadPdfButton()).toHaveCount(0);

    const unauthProbe = await apiProbe(
      `/payout-requests/${approvedReq.payoutRequest.id}/pdf/download`,
    );
    expect(unauthProbe.status).toBe(401);

    const pendingPdfProbe = await apiProbe(
      `/payout-requests/${pendingReq.payoutRequest.id}/pdf/download`,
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

    await requesterInput.fill('MpS8Bram');
    await page.getByRole('option', { name: /MpS8Bram Alumni/ }).click();
    await expect(dialog.getByText('Inactive')).toBeVisible();

    await dialog.getByLabel('Amount (EUR)').fill('0');
    await dialog.getByLabel('Account holder name').fill('');
    await dialog.getByLabel('IBAN').fill('NL00 ABNA 0528195913');
    await dialog.getByRole('button', { name: 'Create payout request', exact: true }).click();
    await expect(
      dialog.getByText('Enter a positive euro amount with at most two decimals.'),
    ).toBeVisible();
    await expect(dialog.getByText('Enter the bank account holder name.')).toBeVisible();
    await expect(dialog.getByText('Enter a valid IBAN.')).toBeVisible();

    await dialog.getByLabel('Amount (EUR)').fill('50.00');
    await dialog.getByLabel('Account holder name').fill('B. van den Berg');
    await dialog.getByLabel('IBAN').fill('NL22 ABNA 0528195913');
    await dialog.getByRole('button', { name: 'Create payout request', exact: true }).click();
    await expect(
      dialog.getByText('Insufficient balance to cover this payout request.'),
    ).toBeVisible();
    await expect(dialog.getByLabel('IBAN')).toHaveValue('NL22 ABNA 0528195913');

    await dialog.getByRole('button', { name: /Full balance/ }).click();
    await expect(dialog.getByLabel('Amount (EUR)')).toHaveValue('27.40');
    await dialog.getByRole('button', { name: 'Create payout request', exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/backoffice\/member-payouts\/\d+$/);
    const createdId = Number(page.url().split('/').at(-1));

    const inspected = await scenario.inspectPayoutRequest(createdId);
    expect(inspected.found).toBe(true);
    expect(inspected.payoutRequest?.requestedBy.id).toBe(bram.user.id);
    expect(inspected.payoutRequest?.amount.amount).toBe(2740);
    expect(inspected.payoutRequest?.status).toBe('CREATED');
    expect(inspected.transferId).toBeNull();
    expect(inspected.requesterBalanceCents).toBe(2740);
  });

  test('S9: Permissions gate navigation, actions, secondary queries, and direct API calls', async ({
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
    const pendingReq = await scenario.arrangePayoutRequest({
      forUserId: target.user.id,
      amountCents: 1500,
      state: 'created',
    });
    const approvedReq = await scenario.arrangePayoutRequest({
      forUserId: target.user.id,
      actorUserId: treasurer.user.id,
      amountCents: 2000,
      state: 'approved',
    });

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
      [`/payout-requests/${pendingReq.payoutRequest.id}`, 'GET'],
      [`/payout-requests/${pendingReq.payoutRequest.id}/approve`, 'POST'],
      [`/payout-requests/${pendingReq.payoutRequest.id}/deny`, 'POST'],
      [`/payout-requests/${approvedReq.payoutRequest.id}/pdf/download`, 'GET'],
    ] as const) {
      const probe = await apiProbe(path, { token: plainToken, method });
      expect(probe.status).toBe(403);
    }

    const recorder = driver.recordApiRequests();
    const viewerToken = await driver.signInMock(viewer.user.id, '/backoffice/member-payouts');
    await expect(driver.payoutLink(pendingReq.payoutRequest.id)).toBeVisible();
    await expect(driver.newPayoutButton()).toHaveCount(0);
    await expect(driver.requesterFilter()).toHaveCount(0);

    await driver.openDetail(approvedReq.payoutRequest.id);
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
      `/payout-requests/${pendingReq.payoutRequest.id}/approve`,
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
      amountCents: 1500,
      state: 'created',
    });

    const driver = new BackofficeMemberPayoutsDriver(page);
    const treasurerToken = await driver.signInMock(treasurer.user.id);
    await expect(driver.payoutLink(req.payoutRequest.id)).toBeVisible();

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
      await driver.openDetail(req.payoutRequest.id);
      await expect(driver.denyButton()).toBeEnabled();
      await driver.denyButton().click();
      await page.getByRole('button', { name: 'Confirm denial', exact: true }).click();
      await expect(driver.denyButton()).toHaveCount(0);
      await expect(page.getByText('by MpS10Admin Override')).toBeVisible();

      const inspected = await scenario.inspectPayoutRequest(req.payoutRequest.id);
      expect(inspected.payoutRequest?.status).toBe('DENIED');
    } finally {
      await scenario.setMaintenance(false);
    }
  });
});
