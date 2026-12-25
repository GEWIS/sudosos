import { appendFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { deliver } from '../../drivers/balance-driver';
import {
  BackofficePaymentRequestsDriver,
  mailsTo,
  paymentApi,
  startCheckout,
} from '../../drivers/backoffice-payment-requests-driver';
import { getVerifyEnv, loginLocalViaApi, loginMockViaApi, scenario } from '../../fixtures/scenario';

const TREASURER_PERMISSIONS = [
  'get:all:PaymentRequest:*',
  'create:all:PaymentRequest:*',
  'update:all:PaymentRequest:*',
  'get:all:User:*',
  'get:all:Balance:*',
];

const UNKNOWN_UUID = '00000000-0000-4000-8000-000000000000';
const NO_LONGER_PENDING = 'This request is no longer pending.';
const IN_PROGRESS = 'A payment is being processed. Try again in a few minutes.';

const settledAt = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Amsterdam',
});

async function arrangeMember(
  email: string,
  firstName: string,
  lastName: string,
  options: { balanceCents?: number; inactive?: boolean; type?: 'MEMBER' | 'INVOICE' } = {},
) {
  return scenario.arrangeUser({ email, firstName, lastName, type: 'MEMBER', ...options });
}

async function arrangeTreasurer(email: string, firstName: string) {
  const created = await arrangeMember(email, firstName, 'Treasurer');
  await scenario.arrangeCustomRole({
    email,
    roleName: 'SudoSOS - BAC PM',
    permissions: TREASURER_PERMISSIONS,
  });
  return created;
}

async function listCount(token: string, forId: number): Promise<number> {
  const response = await paymentApi(`/payment-requests?forId=${forId}`, { token });
  expect(response.status).toBe(200);
  return ((await response.json()) as { _pagination: { count: number } })._pagination.count;
}

async function wide(page: Page) {
  await page.setViewportSize({ width: 1280, height: 800 });
}

test.describe('backoffice/payment-requests', () => {
  test.beforeEach(async () => {
    await scenario.reset();
  });

  test('S1: A treasurer finds payment requests by status, person and date, and the view survives a reload', async ({
    page,
  }) => {
    await wide(page);
    const treasurer = await arrangeTreasurer('pr-s1-treasurer@sudosos.test', 'PrOne');
    const second = await arrangeTreasurer('pr-s1-second@sudosos.test', 'PrSecond');
    const anna = await arrangeMember('pr-s1-anna@sudosos.test', 'PrAnna', 'Alpha');
    const bram = await arrangeMember('pr-s1-bram@sudosos.test', 'PrBram', 'Beta');

    const annaRequest = (
      amountCents: number,
      day: string,
      state: 'pending' | 'expired' | 'cancelled' | 'paid-online' = 'pending',
    ) =>
      scenario.arrangePaymentRequest({
        forUserId: anna.user.id,
        createdByUserId: treasurer.user.id,
        amountCents,
        state,
        createdAt: `2026-03-${day}T10:00:00.000Z`,
      });
    await annaRequest(2500, '01');
    await annaRequest(1000, '03', 'expired');
    await annaRequest(500, '05', 'cancelled');
    await annaRequest(4000, '08', 'paid-online');
    await scenario.arrangePaymentRequest({
      forUserId: bram.user.id,
      createdByUserId: second.user.id,
      amountCents: 1250,
      createdAt: '2026-03-12T10:00:00.000Z',
    });
    await annaRequest(700, '20');

    const driver = new BackofficePaymentRequestsDriver(page);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/api\/v1\/payment-requests\?/, async (route) => {
      await held;
      await route.continue();
    });
    const api = driver.recordPaymentApi();
    await driver.signInMock(treasurer.user.id);

    await expect(page.getByTestId('payment-requests-card')).toHaveAttribute('aria-busy', 'true');
    const skeletonRow = await driver.rows().first().boundingBox();
    release();
    await expect(driver.rows()).toHaveCount(6);
    await page.unrouteAll({ behavior: 'wait' });
    const loadedRow = await driver.rows().first().boundingBox();
    expect(Math.abs(loadedRow!.height - skeletonRow!.height)).toBeLessThanOrEqual(1);

    for (const [index, amount] of ['€7,00', '€12,50', '€40,00', '€5,00', '€10,00', '€25,00'].entries()) {
      await expect(driver.rows().nth(index)).toContainText(amount);
    }
    for (const text of ['PrAnna Alpha', 'PrOne Treasurer', 'Pending', 'Mar 1, 2026']) {
      await expect(driver.row('€25,00')).toContainText(text);
    }
    await driver.saveProofScreenshot('backoffice-payment-requests-s1-list.png');

    await driver.statusChip('Pending').click();
    await expect(driver.rows()).toHaveCount(3);
    await driver.pickUser('Beneficiary', 'PrAnna Alpha');
    await expect(driver.rows()).toHaveCount(2);
    await driver.pickUser('Creator', 'PrOne Treasurer');
    await expect(driver.rows()).toHaveCount(2);
    await driver.field('Created from').fill('2026-03-01');
    await driver.field('Created till').fill('2026-03-12');
    await expect(driver.rows()).toHaveCount(1);
    await expect(driver.row('€25,00')).toBeVisible();
    expect(Object.fromEntries(driver.searchParams())).toEqual({
      status: 'PENDING',
      forId: String(anna.user.id),
      createdById: String(treasurer.user.id),
      from: '2026-03-01',
      till: '2026-03-12',
    });
    const filtered = api.requests.filter((request) => request.path === '/payment-requests').at(-1);
    expect(Object.fromEntries(filtered!.searchParams)).toEqual({
      status: 'PENDING',
      forId: String(anna.user.id),
      createdById: String(treasurer.user.id),
      fromDate: '2026-02-28T23:00:00.000Z',
      tillDate: '2026-03-12T23:00:00.000Z',
      take: '20',
      skip: '0',
    });

    const expectFilters = async (dates: { from: string; till: string }) => {
      await expect(driver.statusChip('Pending')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('combobox', { name: 'Beneficiary', exact: true })).toHaveValue(
        'PrAnna Alpha',
      );
      await expect(page.getByRole('combobox', { name: 'Creator', exact: true })).toHaveValue(
        'PrOne Treasurer',
      );
      await expect(driver.field('Created from')).toHaveValue(dates.from);
      await expect(driver.field('Created till')).toHaveValue(dates.till);
    };
    const filteredUrl = page.url();
    await page.reload();
    await expect(driver.rows()).toHaveCount(1);
    await expect(driver.row('€25,00')).toBeVisible();
    expect(page.url()).toBe(filteredUrl);
    await expectFilters({ from: '01/03/2026', till: '12/03/2026' });

    await page.goBack();
    await expect(driver.rows()).toHaveCount(2);
    expect(Object.fromEntries(driver.searchParams())).toEqual({
      status: 'PENDING',
      forId: String(anna.user.id),
    });
    await expect(driver.statusChip('Pending')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('combobox', { name: 'Beneficiary', exact: true })).toHaveValue(
      'PrAnna Alpha',
    );
    await expect(page.getByRole('combobox', { name: 'Creator', exact: true })).toHaveValue('');
    await expect(driver.field('Created from')).toHaveValue('');

    await driver.button('Clear filters').click();
    await expect(driver.rows()).toHaveCount(6);
    await driver.field('Created from').fill('2026-03-12');
    await driver.field('Created till').fill('2026-03-12');
    await expect(driver.rows()).toHaveCount(1);
    await expect(driver.row('€12,50')).toContainText('PrSecond Treasurer');

    await driver.openList('?pageSize=5');
    await expect(driver.rows()).toHaveCount(5);
    await driver.button('Next').click();
    await expect(page.getByText('Page 2 of 2 (6 total)')).toBeVisible();
    await expect(driver.rows()).toHaveCount(1);
    await page.reload();
    await expect(page.getByText('Page 2 of 2 (6 total)')).toBeVisible();
    await expect(driver.row('€25,00')).toBeVisible();
    await page.goBack();
    await expect(page.getByText('Page 1 of 2 (6 total)')).toBeVisible();
    expect(driver.searchParams().get('page')).toBeNull();
    const paged = api.requests.filter((request) => request.searchParams.get('skip') === '5');
    expect(paged.length).toBeGreaterThan(0);

    await driver.openList(`?status=EXPIRED&forId=${bram.user.id}`);
    await expect(page.getByText('No payment requests match the current filters.')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Beneficiary' })).toBeVisible();

    expect(api.requests.filter((request) => request.method !== 'GET')).toEqual([]);
    api.stop();
  });

  test("S2: A treasurer sends a top-up request to another association's invoice account", async ({
    page,
    context,
  }) => {
    await wide(page);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const treasurer = await arrangeTreasurer('pr-s2-treasurer@sudosos.test', 'PrTwo');
    const association = await arrangeMember('pr-s2-board@sudosos.test', 'Study association', 'Example', {
      type: 'INVOICE',
      balanceCents: -18420,
    });

    const driver = new BackofficePaymentRequestsDriver(page);
    const token = await driver.signInMock(treasurer.user.id);
    const api = driver.recordPaymentApi();
    await driver.createButton().click();
    const dialog = driver.dialog();
    await driver.pickUser('Beneficiary', 'Study association Example');
    await expect(dialog.getByRole('button', { name: 'Pay off debt (€184,20)' })).toBeVisible();
    await expect(dialog.getByLabel('Amount (EUR)')).toHaveValue('184.20');
    await dialog.getByLabel('Description (optional)').fill('Drinks March');

    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/api\/v1\/payment-requests$/, async (route) => {
      await held;
      await route.continue();
    });
    const responded = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith('/payment-requests'),
    );
    await dialog.getByRole('button', { name: 'Create payment request' }).click();
    await expect(dialog.getByRole('button', { name: 'Creating...' })).toBeDisabled();
    await expect(page.getByText('Payment request created')).toHaveCount(0);
    release();
    const { uuid } = (await (await responded).json()) as { uuid: string };

    await expect(dialog.getByText('The link was emailed to pr-s2-board@sudosos.test.')).toBeVisible();
    const link = await driver.expectedShareLink(uuid);
    await expect(dialog.getByText(link)).toBeVisible();
    await driver.copyLinkButton().click();
    await expect(dialog.getByText('Copied').first()).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
    await driver.saveProofScreenshot('backoffice-payment-requests-s2-created.png');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(driver.rows().first()).toContainText('€184,20');
    await expect(driver.rows().first()).toContainText('Pending');
    await page.unrouteAll({ behavior: 'wait' });

    const posts = api.requests.filter((request) => request.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toEqual({
      forId: association.user.id,
      amount: { amount: 18420, currency: 'EUR', precision: 2 },
      expiresAt: expect.any(String),
      description: 'Drinks March',
    });
    expect(Date.parse((posts[0]!.body as { expiresAt: string }).expiresAt)).toBeGreaterThan(Date.now());

    const stored = await scenario.inspectPaymentRequest(uuid);
    expect(stored.paymentRequest).toMatchObject({ paidAt: null, cancelledAt: null });
    expect(stored.audits).toEqual([
      expect.objectContaining({ action: 'payment_request.create', actorId: treasurer.user.id }),
    ]);
    expect(stored.balanceCents).toBe(-18420);
    expect(await listCount(token, association.user.id)).toBe(1);
    await expect.poll(async () => (await mailsTo(association.user.email)).length).toBe(1);
    expect((await mailsTo(association.user.email))[0]!.raw).toContain(`/pay/${uuid}`);

    await page.route(/\/api\/v1\/payment-requests$/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), emailSent: false } });
    });
    await driver.createButton().click();
    await driver.pickUser('Beneficiary', 'Study association Example');
    await expect(dialog.getByLabel('Amount (EUR)')).toHaveValue('184.20');
    await dialog.getByRole('button', { name: 'Create payment request' }).click();
    await expect(
      dialog.getByText('No email was sent. Pass the link on to Study association Example yourself.'),
    ).toBeVisible();
    await expect(dialog.getByText(/The link was emailed/)).toHaveCount(0);
  });

  test('S3: A treasurer sends an inactive alumnus a link for exactly their debt, but cannot send one to a committee', async ({
    page,
  }) => {
    await wide(page);
    const treasurer = await arrangeTreasurer('pr-s3-treasurer@sudosos.test', 'PrThree');
    const debtor = await arrangeMember('pr-s3-debtor@sudosos.test', 'PrDebtor', 'Alumnus', {
      inactive: true,
      balanceCents: -4275,
    });
    const credit = await arrangeMember('pr-s3-credit@sudosos.test', 'PrCredit', 'Alumnus', {
      inactive: true,
      balanceCents: 300,
    });
    const { organ } = await scenario.arrangeCatalogOrgan({ name: 'PrCommittee' });
    const deleted = await arrangeMember('pr-s3-gone@sudosos.test', 'PrGone', 'Member');
    await scenario.deleteUser(deleted.user.email);

    const driver = new BackofficePaymentRequestsDriver(page);
    const token = await driver.signInMock(treasurer.user.id);
    const api = driver.recordPaymentApi();
    const dialog = driver.dialog();

    await driver.createButton().click();
    await driver.pickUser('Beneficiary', 'PrDebtor Alumnus');
    await expect(dialog.getByText('Inactive', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Pay off debt (€42,75)' })).toBeVisible();
    await expect(dialog.getByLabel('Amount (EUR)')).toHaveValue('42.75');
    await expect(dialog.getByLabel('Amount (EUR)')).not.toBeEditable();
    await expect(
      dialog.getByText('This account is inactive, so the link can only be for its exact debt.'),
    ).toBeVisible();
    await expect(dialog.getByLabel('Description (optional)')).toHaveValue('Debt payoff');
    await expect(dialog.getByLabel('Description (optional)')).toBeEditable();
    await driver.saveProofScreenshot('backoffice-payment-requests-s3-prefill.png');
    await dialog.getByRole('button', { name: 'Create payment request' }).click();
    await expect(dialog.getByText('The link was emailed to pr-s3-debtor@sudosos.test.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Done' }).click();

    await driver.createButton().click();
    await driver.pickUser('Beneficiary', 'PrCredit Alumnus');
    await expect(dialog.getByText(/Current balance/)).toContainText('€3,00');
    await expect(dialog.getByRole('button', { name: /Pay off debt/ })).toHaveCount(0);
    await expect(dialog.getByLabel('Amount (EUR)')).toHaveValue('');
    await expect(
      dialog.getByText('This account is inactive and has no debt, so it cannot get a payment link.'),
    ).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Create payment request' })).toBeDisabled();

    const beneficiary = dialog.getByRole('combobox', { name: 'Beneficiary' });
    await beneficiary.fill('PrCommittee');
    const organOption = page.getByRole('option', { name: /PrCommittee/ });
    await expect(organOption).toContainText('Cannot receive payment links');
    await expect(organOption).toHaveAttribute('aria-disabled', 'true');
    await beneficiary.fill('PrGone');
    await expect(page.getByText('No matching users found.')).toBeVisible();

    const balanceReads = api.requests
      .filter((request) => request.path.startsWith('/balances/'))
      .map((request) => request.path);
    expect(balanceReads).toEqual([`/balances/${debtor.user.id}`, `/balances/${credit.user.id}`]);

    const list = await paymentApi(`/payment-requests?forId=${debtor.user.id}`, { token });
    expect(((await list.json()) as { records: unknown[] }).records).toEqual([
      expect.objectContaining({ amount: expect.objectContaining({ amount: 4275 }) }),
    ]);
    await expect.poll(async () => (await mailsTo(debtor.user.email)).length).toBe(1);
    expect((await mailsTo(debtor.user.email))[0]!.raw).toContain('/pay/');

    for (const [forId, status, code, stored] of [
      [organ.id, 400, 'INVALID_BENEFICIARY', 0],
      [deleted.user.id, 400, 'INVALID_BENEFICIARY', 0],
      [credit.user.id, 409, 'USER_INACTIVE', 0],
      [debtor.user.id, 409, 'USER_INACTIVE', 1],
    ] as const) {
      const probe = await paymentApi('/payment-requests', {
        token,
        method: 'POST',
        body: {
          forId,
          amount: { amount: 100, currency: 'EUR', precision: 2 },
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
      });
      expect(probe.status).toBe(status);
      expect(await probe.json()).toMatchObject({ code });
      expect(await listCount(token, forId)).toBe(stored);
    }
  });

  test('S4: Invalid input is stopped in the form and server errors keep what was typed', async ({
    page,
  }) => {
    await wide(page);
    const treasurer = await arrangeTreasurer('pr-s4-treasurer@sudosos.test', 'PrFour');
    const anna = await arrangeMember('pr-s4-anna@sudosos.test', 'PrFourAnna', 'Alpha');

    const driver = new BackofficePaymentRequestsDriver(page);
    const token = await driver.signInMock(treasurer.user.id);
    const api = driver.recordPaymentApi();
    const dialog = driver.dialog();
    await driver.createButton().click();
    await driver.pickUser('Beneficiary', 'PrFourAnna Alpha');
    const amount = dialog.getByLabel('Amount (EUR)');
    const expiry = dialog.getByLabel('Expires at', { exact: true });
    const description = dialog.getByLabel('Description (optional)');
    const submit = dialog.getByRole('button', { name: 'Create payment request' });

    for (const invalid of ['0', '-5', '1.234']) {
      await amount.fill(invalid);
      await submit.click();
      await expect(
        dialog.getByText('Enter an amount above €0 with at most two decimals.'),
      ).toBeVisible();
    }
    await amount.fill('5');
    await expiry.fill('2020-01-01T10:00');
    await submit.click();
    await expect(dialog.getByText('The expiry must be in the future.')).toBeVisible();
    await dialog.getByRole('button', { name: '7 days' }).click();
    await description.fill('x'.repeat(256));
    await submit.click();
    await expect(
      dialog.getByText('The description must be 255 characters or fewer.'),
    ).toBeVisible();
    await driver.saveProofScreenshot('backoffice-payment-requests-s4-invalid.png');
    expect(api.requests.filter((request) => request.method === 'POST')).toEqual([]);

    await description.fill('Kept text');
    const expiresAt = await expiry.inputValue();
    for (const [status, code, message] of [
      [400, 'INVALID_EXPIRES_AT', 'Server says the expiry is wrong.'],
      [404, 'BENEFICIARY_NOT_FOUND', 'Server says the beneficiary is gone.'],
    ] as const) {
      await page.route(/\/api\/v1\/payment-requests$/, (route) =>
        route.fulfill({ status, json: { code, message } }),
      );
      await submit.click();
      await expect(dialog.getByText(message)).toBeVisible();
      await expect(amount).toHaveValue('5');
      await expect(expiry).toHaveValue(expiresAt);
      await expect(description).toHaveValue('Kept text');
      await expect(dialog.getByRole('combobox', { name: 'Beneficiary' })).toHaveValue(
        'PrFourAnna Alpha',
      );
      await page.unrouteAll({ behavior: 'wait' });
    }
    expect(await listCount(token, anna.user.id)).toBe(0);
  });

  test('S5: A treasurer reads who made, cancelled or settled a request', async ({ page }) => {
    await wide(page);
    const treasurer = await arrangeTreasurer('pr-s5-treasurer@sudosos.test', 'PrFive');
    const second = await arrangeTreasurer('pr-s5-second@sudosos.test', 'PrFiveSecond');
    const anna = await arrangeMember('pr-s5-anna@sudosos.test', 'PrFiveAnna', 'Alpha');
    const arrange = async (
      amountCents: number,
      state: 'pending' | 'expired' | 'cancelled' | 'paid-online' | 'paid-marked',
      description: string,
    ) =>
      (
        await scenario.arrangePaymentRequest({
          forUserId: anna.user.id,
          createdByUserId: treasurer.user.id,
          actorUserId: second.user.id,
          reason: 'Bank transfer 12 March',
          amountCents,
          state,
          description,
        })
      ).paymentRequest;
    const cases = [
      { amount: '€25,00', status: 'Pending', line: null, request: await arrange(2500, 'pending', 'Open one') },
      { amount: '€10,00', status: 'Expired', line: null, request: await arrange(1000, 'expired', 'Late one') },
      {
        amount: '€5,00',
        status: 'Cancelled',
        line: 'Cancelled by PrFiveSecond Treasurer',
        request: await arrange(500, 'cancelled', 'Dropped one'),
      },
      {
        amount: '€40,00',
        status: 'Paid',
        line: 'Paid online',
        request: await arrange(4000, 'paid-online', 'Online one'),
      },
      {
        amount: '€12,50',
        status: 'Paid',
        line: 'Marked paid by PrFiveSecond Treasurer',
        request: await arrange(1250, 'paid-marked', 'Bank one'),
      },
    ];

    const driver = new BackofficePaymentRequestsDriver(page);
    await driver.signInMock(treasurer.user.id, `/backoffice/payment-requests?forId=${anna.user.id}`);
    const api = driver.recordPaymentApi();

    const expectDetail = async (entry: (typeof cases)[number]) => {
      await expect(driver.heading('PrFiveAnna Alpha', { level: 1 })).toBeVisible();
      const main = driver.main();
      for (const text of [entry.amount, 'Created', 'Expires', 'Created by', 'PrFive Treasurer']) {
        await expect(main.getByText(text).first()).toBeVisible();
      }
      await expect(main.getByText(entry.status, { exact: true })).toHaveCount(1);
      if (entry.line) {
        const line = main.getByText(entry.line, { exact: true });
        await expect(line).toBeVisible();
        const moment = entry.request.paidAt ?? entry.request.cancelledAt;
        await expect(line.locator('xpath=following-sibling::p[1]')).toHaveText(
          settledAt.format(new Date(moment!)),
        );
      }
      const open = entry.status === 'Pending';
      await expect(driver.cancelButton()).toHaveCount(open ? 1 : 0);
      await expect(driver.markPaidButton()).toHaveCount(open ? 1 : 0);
      await expect(driver.copyLinkButton()).toHaveCount(open ? 1 : 0);
      if (open) {
        await expect(main.getByText(await driver.expectedShareLink(entry.request.uuid))).toBeVisible();
        await expect(main.getByText('Open one')).toBeVisible();
      }
    };

    for (const entry of cases) {
      await driver.row(entry.amount).click();
      await expectDetail(entry);
      await page.goBack();
      await expect(driver.rows()).toHaveCount(cases.length);
    }
    for (const entry of cases) {
      await driver.openDetail(entry.request.uuid);
      await expectDetail(entry);
      await driver.saveProofScreenshot(
        `backoffice-payment-requests-s5-${entry.amount.replace(/\D/g, '')}.png`,
      );
      expect(
        api.requests.some((request) => request.path === `/payment-requests/${entry.request.uuid}`),
      ).toBe(true);
    }

    const missing = page.waitForResponse((response) =>
      response.url().endsWith(`/api/v1/payment-requests/${UNKNOWN_UUID}`),
    );
    await driver.openDetail(UNKNOWN_UUID);
    const response = await missing;
    expect(response.status()).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'PAYMENT_REQUEST_NOT_FOUND' });
    await expect(page.getByText('Payment request not found')).toBeVisible();
    expect(api.requests.filter((request) => request.method !== 'GET')).toEqual([]);
  });

  test('S6: A treasurer cancels a pending request, which closes its open checkouts, and a request settled meanwhile is not cancelled', async ({
    page,
  }) => {
    await wide(page);
    const treasurer = await arrangeTreasurer('pr-s6-treasurer@sudosos.test', 'PrSix');
    const second = await arrangeTreasurer('pr-s6-second@sudosos.test', 'PrSixSecond');
    const anna = await arrangeMember('pr-s6-anna@sudosos.test', 'PrSixAnna', 'Alpha');
    const arrange = async (amountCents: number) =>
      (
        await scenario.arrangePaymentRequest({
          forUserId: anna.user.id,
          createdByUserId: treasurer.user.id,
          amountCents,
        })
      ).paymentRequest.uuid;
    const started = await arrange(2500);
    const stale = await arrange(800);
    const busy = await arrange(1200);
    const annaToken = (await loginMockViaApi(anna.user.id)).token;
    const startedIntent = await startCheckout(started, annaToken);
    const busyIntent = await startCheckout(busy, annaToken);
    await appendFile(getVerifyEnv().stripeProcessingFile, `${busyIntent}\n`);

    const driver = new BackofficePaymentRequestsDriver(page);
    await driver.signInMock(treasurer.user.id, `/backoffice/payment-requests/${started}`);
    const api = driver.recordPaymentApi();
    const dialog = driver.dialog();
    const confirm = dialog.getByRole('button', { name: 'Confirm cancellation' });
    const cancelResponse = (uuid: string) =>
      page.waitForResponse((response) => response.url().endsWith(`/${uuid}/cancel`));

    await driver.cancelButton().click();
    const first = cancelResponse(started);
    await confirm.click();
    expect((await first).status()).toBe(200);
    await expect(page.getByText('Cancelled by PrSix Treasurer')).toBeVisible();
    await expect(driver.cancelButton()).toHaveCount(0);
    await expect(driver.markPaidButton()).toHaveCount(0);
    await driver.saveProofScreenshot('backoffice-payment-requests-s6-cancelled.png');
    const cancelled = await scenario.inspectPaymentRequest(started);
    expect(cancelled.paymentRequest.cancelledAt).not.toBeNull();
    expect(cancelled.paymentRequest.cancelledBy?.id).toBe(treasurer.user.id);
    expect(cancelled.checkouts).toEqual([{ stripeId: startedIntent, cancelledWithApi: true }]);
    expect(cancelled.audits.map((entry) => entry.action)).toContain('payment_request.cancel');
    await deliver({ stripeId: startedIntent } as Parameters<typeof deliver>[0]);
    await expect
      .poll(async () => (await scenario.inspectPaymentRequest(started)).audits.map((entry) => entry.action))
      .toContain('payment_request.settle_refused');
    const afterWebhook = await scenario.inspectPaymentRequest(started);
    expect(afterWebhook.transfers).toEqual([]);
    expect(afterWebhook.balanceCents).toBe(0);

    await driver.openDetail(stale);
    await driver.cancelButton().click();
    await dialog.getByRole('button', { name: 'Keep request' }).click();
    await expect(dialog).toHaveCount(0);
    expect(api.requests.filter((request) => request.path === `/payment-requests/${stale}/cancel`)).toEqual([]);
    await scenario.transitionPaymentRequest({
      uuid: stale,
      state: 'paid-marked',
      actorUserId: second.user.id,
    });
    await driver.cancelButton().click();
    const second409 = cancelResponse(stale);
    await confirm.click();
    const staleResponse = await second409;
    expect(staleResponse.status()).toBe(409);
    expect(await staleResponse.json()).toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
    await expect(page.getByText(NO_LONGER_PENDING)).toBeVisible();
    await expect(page.getByText('Marked paid by PrSixSecond Treasurer')).toBeVisible();
    const paid = await scenario.inspectPaymentRequest(stale);
    expect(paid.paymentRequest).toMatchObject({ status: 'PAID', cancelledAt: null });

    await driver.openDetail(busy);
    await driver.cancelButton().click();
    const third = cancelResponse(busy);
    await confirm.click();
    const busyResponse = await third;
    expect(busyResponse.status()).toBe(409);
    expect(await busyResponse.json()).toMatchObject({ code: 'PAYMENT_IN_PROGRESS' });
    await expect(dialog.getByText(IN_PROGRESS)).toBeVisible();
    await driver.saveProofScreenshot('backoffice-payment-requests-s6-processing.png');
    const unchanged = await scenario.inspectPaymentRequest(busy);
    expect(unchanged.paymentRequest).toMatchObject({ status: 'PENDING', cancelledAt: null });
    expect(unchanged.checkouts).toEqual([{ stripeId: busyIntent, cancelledWithApi: false }]);
  });

  test('S7: A treasurer records a bank transfer, the balance is credited once and fines are cleared', async ({
    page,
  }) => {
    await wide(page);
    const treasurer = await arrangeTreasurer('pr-s7-treasurer@sudosos.test', 'PrSeven');
    const anna = await arrangeMember('pr-s7-anna@sudosos.test', 'PrSevenAnna', 'Alpha');
    await scenario.arrangeUserFine({ email: anna.user.email, debtCents: 1340, fineCents: 500 });
    const { uuid } = (
      await scenario.arrangePaymentRequest({
        forUserId: anna.user.id,
        createdByUserId: treasurer.user.id,
        amountCents: 1840,
      })
    ).paymentRequest;
    const before = await scenario.inspectPaymentRequest(uuid);
    expect(before).toMatchObject({ balanceCents: -1840, fineCents: 500 });
    const annaToken = (await loginMockViaApi(anna.user.id)).token;
    const intent = await startCheckout(uuid, annaToken);

    const driver = new BackofficePaymentRequestsDriver(page);
    await driver.signInMock(treasurer.user.id, `/backoffice/payment-requests/${uuid}`);
    const api = driver.recordPaymentApi();
    const dialog = driver.dialog();
    await driver.markPaidButton().click();
    const reason = dialog.getByLabel('Reason');
    const confirm = dialog.getByRole('button', { name: 'Mark €18,40 paid' });
    const limit = 177 - String(treasurer.user.id).length;
    await expect(confirm).toBeDisabled();
    await expect(dialog.getByText('Enter a reason.')).toBeVisible();
    await reason.fill('x'.repeat(limit + 1));
    await expect(confirm).toBeDisabled();
    await expect(dialog.getByText('The reason is too long.')).toBeVisible();
    await expect(dialog.getByText(`${limit + 1} / ${limit} characters`)).toBeVisible();
    await reason.fill('Bank transfer received 12 March');
    await expect(dialog).toContainText('adds €18,40 to the balance of PrSevenAnna Alpha');
    await driver.saveProofScreenshot('backoffice-payment-requests-s7-confirm.png');
    await confirm.click();

    await expect(page.getByText('Marked paid by PrSeven Treasurer')).toBeVisible();
    await expect(driver.cancelButton()).toHaveCount(0);
    await expect(driver.markPaidButton()).toHaveCount(0);
    expect(
      api.requests.filter((request) => request.method === 'POST').map((request) => request.path),
    ).toEqual([`/payment-requests/${uuid}/mark-fulfilled`]);

    const after = await scenario.inspectPaymentRequest(uuid);
    expect(after.paymentRequest.paidAt).not.toBeNull();
    expect(after.paymentRequest.fulfilledBy?.id).toBe(treasurer.user.id);
    expect(after.transfers).toEqual([
      {
        amountCents: 1840,
        fromId: null,
        toId: anna.user.id,
        description: `PaymentRequest ${uuid} fulfilled externally by ${treasurer.user.id}: Bank transfer received 12 March`,
      },
    ]);
    expect(after).toMatchObject({ balanceCents: 0, fineCents: 0 });
    expect(after.audits).toContainEqual(
      expect.objectContaining({
        action: 'payment_request.mark_fulfilled',
        changes: { reason: 'Bank transfer received 12 March' },
      }),
    );
    expect(after.checkouts).toEqual([{ stripeId: intent, cancelledWithApi: true }]);
  });

  test('S8: Expired requests are shown as expired and offer no actions', async ({ page }) => {
    await wide(page);
    const treasurer = await arrangeTreasurer('pr-s8-treasurer@sudosos.test', 'PrEight');
    const anna = await arrangeMember('pr-s8-anna@sudosos.test', 'PrEightAnna', 'Alpha');
    const driver = new BackofficePaymentRequestsDriver(page);
    const token = await driver.signInMock(treasurer.user.id);
    const { uuid } = (
      await scenario.arrangePaymentRequest({
        forUserId: anna.user.id,
        createdByUserId: treasurer.user.id,
        amountCents: 900,
        expiresSeconds: 8,
      })
    ).paymentRequest;

    await driver.openDetail(uuid);
    await expect(driver.cancelButton()).toBeVisible();
    await expect(driver.markPaidButton()).toBeVisible();
    await expect(driver.copyLinkButton()).toBeVisible();
    await page.evaluate(() => {
      Object.assign(window, { stayedLoaded: true });
    });
    await expect(driver.main().getByText('Expired', { exact: true })).toBeVisible({ timeout: 20_000 });
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await expect(driver.cancelButton()).toHaveCount(0);
    await expect(driver.markPaidButton()).toHaveCount(0);
    await expect(driver.copyLinkButton()).toHaveCount(0);
    await expect(
      page.getByText(
        'To record a late bank transfer, create a new request for the same amount and mark it paid.',
      ),
    ).toBeVisible();
    expect(await page.evaluate(() => 'stayedLoaded' in window)).toBe(true);
    await driver.saveProofScreenshot('backoffice-payment-requests-s8-expired.png');

    for (const [action, body] of [
      ['cancel', undefined],
      ['mark-fulfilled', { reason: 'Too late' }],
    ] as const) {
      const probe = await paymentApi(`/payment-requests/${uuid}/${action}`, {
        token,
        method: 'POST',
        body,
      });
      expect(probe.status).toBe(409);
      expect(await probe.json()).toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
    }
    const stored = await scenario.inspectPaymentRequest(uuid);
    expect(stored.paymentRequest).toMatchObject({ status: 'EXPIRED', paidAt: null, cancelledAt: null });
  });

  test('S9: A member without `get:all` access cannot open payment requests', async ({ page }) => {
    await wide(page);
    const member = await arrangeMember('pr-s9-member@sudosos.test', 'PrNine', 'Member');
    const other = await arrangeMember('pr-s9-other@sudosos.test', 'PrNineOther', 'Member');
    const { uuid } = (
      await scenario.arrangePaymentRequest({ forUserId: other.user.id, amountCents: 600 })
    ).paymentRequest;

    const driver = new BackofficePaymentRequestsDriver(page);
    const api = driver.recordPaymentApi();
    const token = await driver.signInMock(member.user.id, '/backoffice/');
    const noAccess = driver.heading('No backoffice access', { level: 1 });
    await expect(noAccess).toBeVisible();
    await expect(page.getByRole('link', { name: 'Payment requests' })).toHaveCount(0);

    for (const open of [() => driver.openList(), () => driver.openDetail(uuid)]) {
      await open();
      await expect(noAccess).toBeVisible();
      await expect(page.getByText('€6,00')).toHaveCount(0);
      await expect(page.getByText('PrNineOther')).toHaveCount(0);
      await expect(driver.createButton()).toHaveCount(0);
      await expect(driver.cancelButton()).toHaveCount(0);
      await expect(driver.markPaidButton()).toHaveCount(0);
    }
    await driver.saveProofScreenshot('backoffice-payment-requests-s9-no-access.png');
    expect(api.requests.filter((request) => request.path.startsWith('/payment-requests'))).toEqual([]);

    for (const [path, method, body] of [
      ['/payment-requests', 'GET', undefined],
      [`/payment-requests/${uuid}`, 'GET', undefined],
      [
        '/payment-requests',
        'POST',
        {
          forId: other.user.id,
          amount: { amount: 100, currency: 'EUR', precision: 2 },
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
      ],
      [`/payment-requests/${uuid}/cancel`, 'POST', undefined],
      [`/payment-requests/${uuid}/mark-fulfilled`, 'POST', { reason: 'Nope' }],
    ] as const) {
      const probe = await paymentApi(path, { token, method, body });
      expect(probe.status, `${method} ${path}`).toBe(403);
    }
    const stored = await scenario.inspectPaymentRequest(uuid);
    expect(stored.paymentRequest).toMatchObject({ status: 'PENDING' });
    expect(stored.transfers).toEqual([]);
    expect(stored.audits.map((entry) => entry.action)).toEqual(['payment_request.create']);
  });

  test('S10: Maintenance blocks ordinary sessions while an override administrator keeps working', async ({
    page,
  }) => {
    await wide(page);
    const treasurer = await arrangeTreasurer('pr-s10-treasurer@sudosos.test', 'PrTen');
    const admin = await scenario.arrangeUser({
      email: 'pr-s10-admin@sudosos.test',
      firstName: 'PrTenAdmin',
      lastName: 'Override',
      type: 'LOCAL_ADMIN',
      password: 'override-admin-pass',
    });
    const anna = await arrangeMember('pr-s10-anna@sudosos.test', 'PrTenAnna', 'Alpha');
    const { uuid } = (
      await scenario.arrangePaymentRequest({
        forUserId: anna.user.id,
        createdByUserId: treasurer.user.id,
        amountCents: 1500,
      })
    ).paymentRequest;

    const driver = new BackofficePaymentRequestsDriver(page);
    const token = await driver.signInMock(
      treasurer.user.id,
      `/backoffice/payment-requests?forId=${anna.user.id}`,
    );
    await expect(driver.row('€15,00')).toBeVisible();

    await scenario.setMaintenance(true);
    try {
      expect((await paymentApi('/payment-requests', { token })).status).toBe(503);
      await page.reload();
      await expect(page.getByText(/SudoSOS is in maintenance/)).toBeVisible();
      await expect(driver.row('€15,00')).toHaveCount(0);
      expect(await driver.storedToken()).not.toBeNull();

      const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
      await driver.storeToken(adminAuth.token);
      await driver.openList(`?forId=${anna.user.id}`);
      await expect(page.getByText(/SudoSOS is in maintenance/)).toBeVisible();
      await driver.row('€15,00').click();
      await driver.cancelButton().click();
      const response = page.waitForResponse((res) => res.url().endsWith(`/${uuid}/cancel`));
      await driver.dialog().getByRole('button', { name: 'Confirm cancellation' }).click();
      expect((await response).status()).toBe(200);
      await expect(page.getByText('Cancelled by PrTenAdmin Override')).toBeVisible();
      await driver.saveProofScreenshot('backoffice-payment-requests-s10-override.png');
      const stored = await scenario.inspectPaymentRequest(uuid);
      expect(stored.paymentRequest.status).toBe('CANCELLED');
    } finally {
      await scenario.setMaintenance(false);
    }
  });

  test('S11: On a server without Stripe, the page says payment links are not enabled', async ({
    page,
  }) => {
    await wide(page);
    const noStripe = getVerifyEnv().noStripeUrl;
    expect(noStripe).not.toBe('');
    const treasurer = await arrangeTreasurer('pr-s11-treasurer@sudosos.test', 'PrEleven');
    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url().replace(/^.*\/api\/v1/, noStripe);
      await route.fulfill({ response: await route.fetch({ url }) });
    });

    const driver = new BackofficePaymentRequestsDriver(page);
    const api = driver.recordPaymentApi();
    const token = await driver.signInMock(treasurer.user.id);
    await expect(page.getByText('Payment links are not enabled on this server')).toBeVisible();
    await expect(driver.createButton()).toHaveCount(0);
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(driver.button('Try again')).toHaveCount(0);
    await driver.saveProofScreenshot('backoffice-payment-requests-s11-not-enabled.png');
    await page.waitForTimeout(3000);
    expect(api.requests.filter((request) => request.path === '/payment-requests')).toHaveLength(1);

    const probe = await paymentApi('/payment-requests', { token, baseUrl: noStripe });
    expect(probe.status).toBe(404);
    expect(probe.headers.get('content-type')).not.toContain('application/json');
    expect(api.requests.filter((request) => request.method !== 'GET')).toEqual([]);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
});
