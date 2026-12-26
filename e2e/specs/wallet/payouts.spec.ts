import { randomInt } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { deliver } from '../../drivers/balance-driver';
import { mailsTo } from '../../drivers/backoffice-payment-requests-driver';
import {
  account,
  adminToken,
  api,
  approve,
  arrangeTillSale,
  arrangeTreasurer,
  bankAccount,
  creditByTreasurer,
  DECLINE,
  DECLINE_AND_CLOSE,
  deny,
  euros,
  FINANCIAL,
  IBAN,
  liveBalance,
  PayoutsDriver,
  PRIVACY,
  reference,
  requestsOf,
  setMemberId,
  tokenOf,
  WARNS_INACTIVE,
} from '../../drivers/payouts-driver';
import { signInThroughGewisweb } from '../../drivers/session-drivers';
import { getVerifyEnv, loginMockViaApi, scenario } from '../../fixtures/scenario';

const member = (email: string, firstName: string, balanceCents: number, options: object = {}) =>
  scenario.arrangeUser({ email, firstName, lastName: 'Payout', type: 'MEMBER', balanceCents, ...options });

test.describe('wallet/payouts', () => {
  test.setTimeout(60_000);
  test.beforeAll(async () => {
    await scenario.reset();
  });

  test('S1: An inactive member asks for their balance back', async ({ page }) => {
    const { user: bram } = await member('payout-s1@sudosos.test', 'Bram', 4250, { inactive: true });
    const driver = new PayoutsDriver(page);
    await driver.signInTo(bram.id, '/');
    await driver.openFromProfile();
    await expect(driver.balance()).toHaveText('€42.50');
    await expect(driver.button('Request payout')).toBeVisible();
    await expect(driver.rows()).toHaveCount(0);
    await driver.proof('s1-available');

    const form = await driver.openForm();
    await expect(form).toContainText('€42.50');
    await expect(form).not.toContainText(WARNS_INACTIVE);
    await expect(form.getByRole('textbox')).toHaveCount(2);
    await driver.field('IBAN').fill('nl22 abna 0528 1959 13');
    await driver.proof('s1-form', false);
    const created = page.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith('/payout-requests'));
    await driver.button('Send request').dblclick();
    expect((await created).status()).toBe(201);
    const { id } = (await (await created).json()) as { id: number };

    await expect(form).toHaveCount(0);
    await expect(driver.waiting()).toContainText(reference(id));
    await expect(driver.button('Request payout')).toHaveCount(0);
    await expect(driver.rows()).toHaveCount(1);
    await expect(driver.row(id)).toContainText('Waiting');
    await driver.proof('s1-waiting');
    await driver.home();
    await expect(driver.homeBalance()).toHaveText('€42.50');

    expect(driver.writes()).toHaveLength(1);
    const { payoutRequest, transferId } = await scenario.inspectPayoutRequest(id);
    expect(payoutRequest?.bankAccountNumber).toBe(IBAN);
    expect(payoutRequest?.statuses.map((status) => [status.state, status.changedBy?.id])).toEqual([['CREATED', bram.id]]);
    expect(transferId).toBeNull();
    expect((await liveBalance(bram.id)).balance).toBe(4250);
  });

  test('S2: A wrong name or IBAN is stopped before it is sent', async ({ page }) => {
    const { user: anna } = await member('payout-s2@sudosos.test', 'Anna', 2500);
    const driver = new PayoutsDriver(page);
    await driver.signInTo(anna.id);
    await driver.openForm();

    await driver.field('Name on the bank account').fill(' ');
    await driver.button('Send request').click();
    await expect(page.getByText('Enter the name on the bank account.')).toBeVisible();
    await expect(page.getByText('Enter your IBAN.')).toBeVisible();

    await driver.field('Name on the bank account').fill('Anna Payout');
    await driver.field('IBAN').fill('NL23 ABNA 0528 1959 13');
    await driver.button('Send request').click();
    await expect(page.getByText('This IBAN is not valid. Check it for typing mistakes.')).toBeVisible();
    await expect(driver.field('Name on the bank account')).toHaveValue('Anna Payout');
    await expect(driver.field('IBAN')).toHaveValue('NL23 ABNA 0528 1959 13');
    await driver.proof('s2-invalid', false);

    expect(driver.writes()).toEqual([]);
    expect((await account(anna.email)).active).toBe(true);
  });

  test('S3: A request makes the account inactive, and a denial makes it active again', async ({ page }) => {
    const { user: anna } = await member('payout-s3@sudosos.test', 'Anna', 2500);
    const { user: control } = await member('payout-s3-control@sudosos.test', 'Bram', 500);
    const posId = await arrangeTillSale('S3');
    const token = await tokenOf(anna.id);
    const driver = new PayoutsDriver(page);
    await driver.signInTo(anna.id);
    await expect(await driver.openForm()).toContainText(WARNS_INACTIVE);
    const { id } = (await (await driver.send()).json()) as { id: number };
    await expect(driver.waiting()).toBeVisible();
    expect(await account(anna.email)).toMatchObject({ active: false, balanceCents: 2500 });

    await driver.home();
    await driver.offersTopup(false);
    await driver.proof('s3-home-inactive');
    await scenario.arrangePosPurchase({ posId, buyerEmail: control.email });
    await expect(scenario.arrangePosPurchase({ posId, buyerEmail: anna.email })).rejects.toThrow();
    expect(await api(token, 'POST', '/stripe/deposits', { amount: euros(2000) })).toMatchObject({
      status: 409,
      code: 'PAYOUT_REQUEST_OPEN',
    });

    expect((await deny(id)).status).toBe(200);
    await driver.openFromProfile();
    await driver.row(id).click();
    await expect(driver.detail()).toContainText('Denied');
    await expect(driver.detail().getByRole('link', { name: FINANCIAL })).toHaveAttribute('href', `mailto:${FINANCIAL}`);
    await driver.proof('s3-denied', false);
    await driver.button('Close').click();
    await driver.home();
    await driver.offersTopup(true);

    expect(await account(anna.email)).toMatchObject({ active: true, balanceCents: 2500 });
    expect((await scenario.inspectPayoutRequest(id)).transferId).toBeNull();
    await expect.poll(async () => (await mailsTo(anna.email)).some((mail) => mail.raw.includes('denied'))).toBe(true);
  });

  test('S4: A member sees what happened to each of their requests', async ({ page }) => {
    const treasurer = await arrangeTreasurer('payout-s4-tess@sudosos.test');
    const { user: anna } = await member('payout-s4@sudosos.test', 'Anna', 2500);
    const { user: other } = await member('payout-s4-other@sudosos.test', 'Bram', 900);
    const arrange = (state: 'approved' | 'denied' | 'cancelled' | 'created', day: number) =>
      scenario.arrangePayoutRequest({
        forUserId: anna.id,
        actorUserId: treasurer.id,
        state,
        createdAt: `2026-03-0${day}T10:00:00.000Z`,
      });
    const approved = await arrange('approved', 1);
    await creditByTreasurer(anna.id, 1000);
    const denied = await arrange('denied', 2);
    const cancelled = await arrange('cancelled', 3);
    const waiting = await arrange('created', 4);
    await scenario.arrangePayoutRequest({ forUserId: other.id });

    const driver = new PayoutsDriver(page);
    await driver.signInTo(anna.id);
    await expect(driver.rows()).toHaveCount(4);
    await expect(driver.rows().first()).toContainText(reference(waiting.id));
    await driver.proof('s4-list');

    const cases = [
      [approved.id, 'Approved', '€25.00', 'The treasurer transfers it to your bank account by hand'],
      [denied.id, 'Denied', '€10.00', 'Your balance has not changed. Questions? Email'],
      [cancelled.id, 'Cancelled', '€10.00', 'Your balance has not changed.'],
      [waiting.id, 'Waiting', '€10.00', 'The treasurer still has to look at this.'],
    ] as const;
    for (const [id, label, amount, explanation] of cases) {
      await driver.row(id).click();
      const detail = driver.detail();
      await expect(detail.getByTestId('payout-amount')).toHaveText(amount);
      await expect(detail).toContainText(explanation);
      const steps = detail.getByRole('list', { name: 'What happened' }).getByRole('listitem');
      await expect(steps.first()).toContainText('Waiting');
      await expect(steps.last()).toContainText(label);
      await expect(page.getByText('Tess')).toHaveCount(0);
      if (id === approved.id) {
        await driver.proof('s4-approved', false);
        const url = page.url();
        await page.reload();
        await expect(detail.getByTestId('payout-amount')).toHaveText(amount);
        expect(page.url()).toBe(url);
      }
      await driver.button('Close').click();
      await expect(detail).toHaveCount(0);
    }

    expect(driver.writes()).toEqual([]);
    const { json } = await api(await tokenOf(anna.id), 'GET', `/users/${anna.id}/payout-requests`);
    expect(json).toMatchObject({ _pagination: { count: 4 } });
  });

  test('S5: A request the treasurer made for a member shows up and can be cancelled', async ({ page }) => {
    const treasurer = await arrangeTreasurer('payout-s5-tess@sudosos.test');
    const { user: bram } = await member('payout-s5@sudosos.test', 'Bram', 1800, { inactive: true });
    const { id } = await scenario.arrangePayoutRequest({ forUserId: bram.id, createdById: treasurer.id });
    const driver = new PayoutsDriver(page);
    await driver.signInTo(bram.id);
    await driver.button('View request').click();
    const detail = driver.detail();
    await expect(detail).toContainText('Requested for you by the treasurer');
    await expect(page.getByText('Tess')).toHaveCount(0);
    await detail.getByRole('button', { name: 'Cancel request' }).click();
    expect((await driver.confirmCancel()).status()).toBe(200);
    await expect(detail).toContainText('Cancelled');
    await expect(detail.getByRole('button', { name: 'Cancel request' })).toHaveCount(0);

    const { payoutRequest, transferId } = await scenario.inspectPayoutRequest(id);
    expect(
      Object.fromEntries((payoutRequest?.statuses ?? []).map((status) => [status.state, status.changedBy?.id])),
    ).toEqual({ CREATED: treasurer.id, CANCELLED: bram.id });
    expect(transferId).toBeNull();
    expect((await account(bram.email)).active).toBe(false);
  });

  test('S6: Cancelling a waiting request makes the account active again', async ({ page }) => {
    const { user: anna } = await member('payout-s6@sudosos.test', 'Anna', 3000);
    const { id } = await scenario.arrangePayoutRequest({ forUserId: anna.id });
    expect((await account(anna.email)).active).toBe(false);
    const driver = new PayoutsDriver(page);
    await driver.signInTo(anna.id);
    await driver.button('Cancel request').click();
    await driver.proof('s6-confirm', false);
    await driver.button('Keep request').click();
    await expect(driver.waiting()).toBeVisible();
    expect(driver.writes()).toEqual([]);

    await driver.button('Cancel request').click();
    expect((await driver.confirmCancel()).status()).toBe(200);
    await expect(driver.button('Request payout')).toBeVisible();
    await expect(driver.row(id)).toContainText('Cancelled');
    await driver.home();
    await driver.offersTopup(true);

    expect(driver.writes()).toEqual([`POST /payout-requests/${id}/cancel`]);
    expect(await account(anna.email)).toMatchObject({ active: true, balanceCents: 3000 });
    expect((await scenario.inspectPayoutRequest(id)).transferId).toBeNull();
  });

  test('S7: Cancelling too late shows that the payout was approved', async ({ page }) => {
    const { user: anna } = await member('payout-s7@sudosos.test', 'Anna', 3000);
    const { id } = await scenario.arrangePayoutRequest({ forUserId: anna.id });
    const driver = new PayoutsDriver(page);
    await driver.signInTo(anna.id, `/payouts?request=${id}`);
    const detail = driver.detail();
    await detail.getByRole('button', { name: 'Cancel request' }).click();
    expect((await approve(id, 3000)).status).toBe(200);
    expect((await driver.confirmCancel()).status()).toBe(409);
    await expect(detail).toContainText('Approved');
    await expect(detail.getByRole('alert')).toHaveCount(0);
    await expect(detail.getByTestId('payout-amount')).toHaveText('€30.00');
    await driver.proof('s7-too-late', false);
    await driver.button('Close').click();
    await expect(driver.balance()).toHaveText('€0.00');

    expect(await scenario.inspectPayoutRequest(id)).toMatchObject({ transferAmountCents: 3000 });
    expect(await account(anna.email)).toMatchObject({ active: false, balanceCents: 0 });
    expect((await liveBalance(anna.id)).balance).toBe(0);
  });

  test('S8: The payout is the balance at the moment of approval', async ({ page }) => {
    const { user: bram } = await member('payout-s8@sudosos.test', 'Bram', 4250, { inactive: true });
    const { id } = await scenario.arrangePayoutRequest({ forUserId: bram.id });
    const driver = new PayoutsDriver(page);
    await driver.signInTo(bram.id, `/payouts?request=${id}`);
    const amount = driver.detail().getByTestId('payout-amount');
    await expect(amount).toHaveText('€42.50');

    const fee = await api(await adminToken(), 'POST', '/inactive-administrative-costs', { forId: bram.id });
    expect(fee.status).toBeLessThan(300);
    await page.reload();
    await expect(amount).toHaveText('€32.50');

    expect(await approve(id, 4250)).toMatchObject({ status: 409, code: 'AMOUNT_CHANGED' });
    expect(await scenario.inspectPayoutRequest(id)).toMatchObject({ transferId: null, requesterBalanceCents: 3250 });
    expect((await approve(id, 3250)).status).toBe(200);
    await page.reload();
    await expect(driver.detail()).toContainText('Approved');
    await expect(amount).toHaveText('€32.50');
    await driver.button('Close').click();
    await expect(driver.balance()).toHaveText('€0.00');

    expect(await scenario.inspectPayoutRequest(id)).toMatchObject({ transferAmountCents: 3250 });
    expect((await liveBalance(bram.id)).balance).toBe(0);
    await expect.poll(async () => (await mailsTo(bram.email)).some((mail) => mail.raw.includes('approved'))).toBe(true);
  });

  test('S9: Only an approved payout has a PDF', async ({ page }) => {
    const { user: anna } = await member('payout-s9@sudosos.test', 'Anna', 2000);
    const approved = await scenario.arrangePayoutRequest({ forUserId: anna.id, state: 'approved' });
    await creditByTreasurer(anna.id, 1000);
    const waiting = await scenario.arrangePayoutRequest({ forUserId: anna.id });
    const driver = new PayoutsDriver(page);
    await driver.signInTo(anna.id, `/payouts?request=${approved.id}`);

    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/pdf/download', async (route) => {
      await held;
      await route.continue();
    });
    const download = page.waitForEvent('download');
    await driver.button('Download PDF').click();
    await expect(driver.button('Download PDF')).toHaveAttribute('aria-busy', 'true');
    release();
    expect((await download).suggestedFilename()).toBe(`payout-request-${approved.id}.pdf`);
    await expect(driver.button('Download PDF')).toBeEnabled();

    await driver.button('Close').click();
    await driver.row(waiting.id).click();
    await expect(driver.detail()).toContainText('The treasurer still has to look at this.');
    await expect(driver.button('Download PDF')).toHaveCount(0);
    expect(await api(await tokenOf(anna.id), 'GET', `/payout-requests/${waiting.id}/pdf/download`)).toMatchObject({
      status: 409,
      code: 'PAYOUT_REQUEST_NOT_APPROVED',
    });
  });

  test('S10: Accounts that cannot get a payout cannot open the page', async ({ page }) => {
    const driver = new PayoutsDriver(page);
    for (const type of ['INVOICE', 'LOCAL_ADMIN'] as const) {
      const email = `payout-s10-${type.toLowerCase()}@sudosos.test`;
      const { user } = await scenario.arrangeUser({ email, type, balanceCents: 1000 });
      await driver.signInTo(user.id, '/');
      await driver.openDataUse();
      await expect(driver.profilePayoutLink()).toHaveCount(0);
      await driver.open('/payouts');
      await expect(driver.homeBalance()).toBeVisible();
      expect(driver.pathname()).toBe('/');
      await expect(driver.title()).toHaveCount(0);
      expect(driver.api.filter((request) => request.includes('payout-requests'))).toEqual([]);
      expect(await api(await tokenOf(user.id), 'POST', '/payout-requests', bankAccount(user.id))).toMatchObject({
        status: 400,
        code: 'INVALID_USER_TYPE',
      });
      expect((await account(email)).active).toBe(true);
    }
  });

  test("S11: Nobody can read or cancel someone else's request", async ({ page }) => {
    const { user: anna } = await scenario.arrangeUser({
      email: 'payout-s11@sudosos.test',
      firstName: 'Anna',
      lastName: 'Secret',
      type: 'MEMBER',
      balanceCents: 2300,
    });
    const { user: bram } = await member('payout-s11-bram@sudosos.test', 'Bram', 1000);
    const treasurer = await arrangeTreasurer('payout-s11-tess@sudosos.test');
    const { user: preTos } = await member('payout-s11-pretos@sudosos.test', 'Theo', 0, { skipTos: true });
    await scenario.arrangeCustomRole({ email: preTos.email, roleName: 'Wallet payouts treasurer' });
    const { id } = await scenario.arrangePayoutRequest({ forUserId: anna.id });

    const driver = new PayoutsDriver(page);
    const notFound = driver.dialog('Payout request not found');
    for (const [userId, requestId] of [[bram.id, id], [bram.id, 999_999], [treasurer.id, id]] as const) {
      await driver.signInTo(userId, `/payouts?request=${requestId}`);
      await expect(notFound).toContainText('It does not exist, or it is not yours.');
      await expect(page.getByText(/Secret|€23.00/)).toHaveCount(0);
    }
    await driver.proof('s11-not-found', false);

    const calls = [
      ['GET', `/payout-requests/${id}`, undefined],
      ['GET', `/users/${anna.id}/payout-requests`, undefined],
      ['POST', `/payout-requests/${id}/cancel`, undefined],
      ['POST', '/payout-requests', bankAccount(anna.id)],
    ] as const;
    const bramToken = await tokenOf(bram.id);
    const preTosToken = await tokenOf(preTos.id);
    for (const [method, path, body] of calls) {
      expect((await api(bramToken, method, path, body)).status, `Bram ${method} ${path}`).toBe(403);
      expect(await api(preTosToken, method, path, body), `pre-ToS ${method} ${path}`).toMatchObject({
        status: 403,
        code: 'TOS_NOT_ACCEPTED',
      });
    }
    for (const [method, path, body] of [
      ['GET', `/balances/${anna.id}`, undefined],
      ['POST', `/payout-requests/${id}/approve`, { amount: euros(2300) }],
    ] as const) {
      expect(await api(preTosToken, method, path, body)).toMatchObject({ status: 403, code: 'TOS_NOT_ACCEPTED' });
    }
    expect((await scenario.inspectPayoutRequest(id)).payoutRequest?.status).toBe('CREATED');
  });

  test('S12: Maintenance replaces the page and it recovers afterwards', async ({ page }) => {
    const { user: anna } = await member('payout-s12@sudosos.test', 'Anna', 2500);
    const driver = new PayoutsDriver(page);
    await driver.signInTo(anna.id);
    await expect(driver.balance()).toHaveText('€25.00');
    const token = await driver.storedToken();
    await scenario.setMaintenance(true);
    try {
      await page.reload();
      await expect(driver.status(/SudoSOS is in maintenance/)).toBeVisible();
      await expect(driver.title()).toHaveCount(0);
      await expect(driver.signedInAs('Anna Payout')).toBeVisible();
      expect((await api(token ?? '', 'GET', `/users/${anna.id}/payout-requests`)).status).toBe(503);
    } finally {
      await scenario.setMaintenance(false);
    }
    await page.reload();
    await expect(driver.button('Request payout')).toBeVisible();
    expect(driver.writes()).toEqual([]);
  });

  test('S13: A second request is refused while one is waiting', async ({ page }) => {
    const treasurer = await arrangeTreasurer('payout-s13-tess@sudosos.test');
    const { user: anna } = await member('payout-s13@sudosos.test', 'Anna', 3000);
    const driver = new PayoutsDriver(page);
    await driver.signInTo(anna.id);
    await driver.openForm();
    const { id } = await scenario.arrangePayoutRequest({ forUserId: anna.id, createdById: treasurer.id });
    const refused = await driver.send();
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ code: 'OPEN_REQUEST_EXISTS' });
    await expect(driver.dialog('Request payout')).toHaveCount(0);
    await expect(driver.errorAlert()).toHaveText('You already have a waiting payout request.');
    await expect(driver.waiting()).toContainText(reference(id));
    await expect(driver.button('Request payout')).toHaveCount(0);
    await driver.proof('s13-already-waiting');

    expect((await requestsOf(anna.id)).map((request) => request.id)).toEqual([id]);
    await driver.button('Cancel request').click();
    expect((await driver.confirmCancel()).status()).toBe(200);
    await expect(driver.button('Request payout')).toBeVisible();
    await expect(driver.errorAlert()).toHaveCount(0);
    expect((await account(anna.email)).active).toBe(true);
  });

  test('S14: Signing in through GEWIS does not reopen the account while a request waits', async ({ page }) => {
    const secret = process.env.GEWISWEB_JWT_SECRET ?? '';
    test.skip(!secret, 'pnpm verify sets GEWISWEB_JWT_SECRET');
    const memberId = randomInt(800_000, 899_999);
    const { user: anna } = await member('payout-s14@sudosos.test', 'Anna', 2500);
    await setMemberId(anna.email, memberId);
    const { id } = await scenario.arrangePayoutRequest({ forUserId: anna.id });
    const driver = new PayoutsDriver(page);
    const signInWithGewis = async () => {
      const { token } = await signInThroughGewisweb(page, driver, secret, memberId);
      await driver.open(`/auth/gewisweb/callback#token=${token}`);
      await expect(driver.homeBalance()).toBeVisible();
    };

    await signInWithGewis();
    await driver.offersTopup(false);
    await driver.openFromProfile();
    await expect(driver.waiting()).toContainText(reference(id));
    expect((await scenario.inspectPayoutRequest(id)).requesterActive).toBe(false);

    expect((await approve(id, 2500)).status).toBe(200);
    await driver.signOut();
    await signInWithGewis();
    await expect(driver.homeBalance()).toHaveText('€0.00');
    await driver.offersTopup(true);
    expect((await scenario.inspectPayoutRequest(id)).requesterActive).toBe(true);
  });

  test('S15: A top-up that is being processed blocks the request, an unpaid one is cancelled', async ({ page }) => {
    const { user: anna } = await member('payout-s15@sudosos.test', 'Anna', 1000);
    const token = await tokenOf(anna.id);
    const startTopup = async () => {
      const { status, json } = await api(token, 'POST', '/stripe/deposits', { amount: euros(2000) });
      expect(status).toBe(201);
      return json as unknown as { id: number; stripeId: string };
    };
    const processing = await startTopup();
    await appendFile(getVerifyEnv().stripeProcessingFile, `${processing.stripeId}\n`);

    const driver = new PayoutsDriver(page);
    await driver.signInTo(anna.id);
    const form = await driver.openForm();
    const refused = await driver.send();
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ code: 'DEPOSIT_PENDING' });
    await expect(form.getByRole('alert')).toHaveText('A top-up is still being processed. Try again later.');
    await driver.proof('s15-processing', false);
    expect((await account(anna.email)).active).toBe(true);

    await deliver(processing);
    const unpaid = await startTopup();
    await page.reload();
    await expect(driver.balance()).toHaveText('€30.00');
    await expect(await driver.openForm()).toContainText('€30.00');
    expect((await driver.send()).status()).toBe(201);
    await expect(driver.rows().first()).toContainText('€30.00');
    const { balance, deposits } = await liveBalance(anna.id);
    expect(balance).toBe(3000);
    expect(deposits.find((deposit) => deposit.id === unpaid.id)).toMatchObject({ cancelledWithApi: true, transfer: null });
  });

  test('S16: Someone who does not agree with new terms gets a payout and their account is closed', async ({ page }) => {
    const { user: carla } = await member('payout-s16@sudosos.test', 'Carla', 1250, { skipTos: true });
    const driver = new PayoutsDriver(page);
    await driver.signInTo(carla.id, '/');
    await expect(driver.heading('1 Definitions')).toBeVisible();
    await driver.button(DECLINE_AND_CLOSE).scrollIntoViewIfNeeded();
    await driver.proof('s16-choices');
    const form = await driver.openForm(DECLINE_AND_CLOSE);
    await expect(form).toContainText('Your account closes once the treasurer approves.');
    await driver.proof('s16-form', false);
    expect((await driver.send()).status()).toBe(201);

    const card = page.getByRole('region', { name: 'Your payout request' });
    const showsOnlyTheRequest = async () => {
      await expect(card).toContainText('€12.50');
      await expect(card).toContainText('Your account closes once the treasurer approves this request.');
      await expect(driver.button('Accept and continue')).toHaveCount(0);
    };
    await showsOnlyTheRequest();
    await driver.proof('s16-waiting');
    await driver.signOut();
    await driver.signInTo(carla.id, '/payouts');
    await showsOnlyTheRequest();
    expect(driver.pathname()).toBe('/tos');

    const [request] = await requestsOf(carla.id);
    expect(request).toMatchObject({ status: 'CREATED', closeAccount: true });
    expect((await scenario.inspectUser(carla.email)).user.tosStatus).toBe('NOT_ACCEPTED');
    const id = request?.id ?? 0;
    expect((await approve(id, 1250)).status).toBe(200);
    await page.reload();
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
    await expect(loginMockViaApi(carla.id)).rejects.toThrow();

    expect(await scenario.inspectPayoutRequest(id)).toMatchObject({ transferAmountCents: 1250, requesterDeleted: true });
    await expect
      .poll(async () => (await mailsTo(carla.email)).some((mail) => /account is now closed|account is nu gesloten/.test(mail.raw)))
      .toBe(true);
  });

  test('S17: Someone who refused the terms can cancel and agree after all', async ({ page }) => {
    const { user: carla } = await member('payout-s17@sudosos.test', 'Carla', 1250, { skipTos: true });
    const { id } = await scenario.arrangePayoutRequest({ forUserId: carla.id, closeAccount: true });
    const terms = await api(await tokenOf(carla.id), 'GET', '/terms-of-service/latest');
    const version = (terms.json as unknown as { versionNumber: string }).versionNumber;
    expect(
      await api(await tokenOf(carla.id), 'POST', '/users/accept-tos', { version, extensiveDataProcessing: false }),
    ).toMatchObject({ status: 409, code: 'PAYOUT_REQUEST_OPEN' });

    const driver = new PayoutsDriver(page);
    await driver.signInTo(carla.id, '/');
    await driver.button('Cancel request').click();
    expect((await driver.confirmCancel()).status()).toBe(200);
    await expect(driver.button('Accept and continue')).toBeEnabled();
    expect((await account(carla.email)).active).toBe(true);
    await driver.button('Accept and continue').click();
    await expect(driver.homeBalance()).toHaveText('€12.50');
    expect((await scenario.inspectPayoutRequest(id)).payoutRequest?.status).toBe('CANCELLED');
  });

  test('S18: Without a positive balance the terms page offers no payout', async ({ page }) => {
    const driver = new PayoutsDriver(page);
    const cases = [
      { email: 'payout-s18-daan@sudosos.test', type: 'MEMBER', cents: 0, text: 'To close your account, email', contact: PRIVACY, refusal: [409, 'INSUFFICIENT_BALANCE'] },
      { email: 'payout-s18-eva@sudosos.test', type: 'MEMBER', cents: -833, text: 'Pay off your debt first.', contact: FINANCIAL, refusal: [409, 'INSUFFICIENT_BALANCE'] },
      { email: 'payout-s18-admin@sudosos.test', type: 'LOCAL_ADMIN', cents: 1000, text: 'To close your account, email', contact: PRIVACY, refusal: [400, 'INVALID_USER_TYPE'] },
    ] as const;
    for (const { email, type, cents, text, contact, refusal } of cases) {
      const { user } = await scenario.arrangeUser({ email, type, balanceCents: cents, skipTos: true });
      await driver.signInTo(user.id, '/tos');
      const section = page.getByRole('region', { name: 'Do you not agree with the terms?' });
      await expect(section).toContainText(text);
      await expect(section.getByRole('link', { name: contact })).toBeVisible();
      await expect(section.getByRole('button')).toHaveCount(0);
      const [status, code] = refusal;
      expect(await api(await tokenOf(user.id), 'POST', '/payout-requests', bankAccount(user.id))).toMatchObject({ status, code });
      expect((await account(email)).active).toBe(true);
    }
  });

  test('S19: Someone who does not agree with new terms gets a payout and keeps their account', async ({ page }) => {
    const { user: fleur } = await member('payout-s19@sudosos.test', 'Fleur', 1250, { skipTos: true });
    const driver = new PayoutsDriver(page);
    await driver.signInTo(fleur.id, '/');
    await expect(await driver.openForm(DECLINE)).toContainText('You keep your account');
    expect((await driver.send()).status()).toBe(201);
    const card = page.getByRole('region', { name: 'Your payout request' });
    await expect(card).toContainText('You can still agree with the terms.');
    await expect(driver.button('Accept and continue')).toBeVisible();
    await expect(driver.button(DECLINE)).toHaveCount(0);
    await driver.proof('s19-waiting');
    await driver.open('/payouts');
    await expect(driver.heading('Terms of Service')).toBeVisible();
    expect(driver.pathname()).toBe('/tos');

    const [request] = await requestsOf(fleur.id);
    expect(request).toMatchObject({ status: 'CREATED', closeAccount: false });
    const id = request?.id ?? 0;
    expect((await approve(id, 1250)).status).toBe(200);
    await driver.signOut();
    await driver.signInTo(fleur.id, '/');
    await expect(page.getByText(/To close your account, email/)).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(driver.button(DECLINE)).toHaveCount(0);
    expect((await scenario.inspectUser(fleur.email)).user.tosStatus).toBe('NOT_ACCEPTED');
    await driver.button('Accept and continue').click();
    await expect(driver.homeBalance()).toHaveText('€0.00');

    expect(await scenario.inspectPayoutRequest(id)).toMatchObject({ transferAmountCents: 1250, requesterDeleted: false });
    expect((await scenario.inspectUser(fleur.email)).user.tosStatus).toBe('ACCEPTED');
    await expect.poll(async () => (await mailsTo(fleur.email)).some((mail) => mail.raw.includes('approved'))).toBe(true);
    const mails = await mailsTo(fleur.email);
    expect(mails.some((mail) => /account is now closed|account is nu gesloten/.test(mail.raw))).toBe(false);
  });
});
