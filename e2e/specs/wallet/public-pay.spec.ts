import type { PublicPayDriver } from '../../drivers/public-pay-driver';
import { arrangeIntentStatus } from '../../drivers/public-pay-driver';
import { deliver, ledger } from '../../drivers/balance-driver';
import { paymentApi } from '../../drivers/backoffice-payment-requests-driver';
import { expect, proof, test } from '../../fixtures/public-pay';
import { getVerifyEnv, loginMockViaApi, scenario, type PaymentRequestState } from '../../fixtures/scenario';

const DESCRIPTION = 'Debt after membership ended';
const ADMIN_ID = 1;

const expiry = new Intl.DateTimeFormat('en', {
  dateStyle: 'long',
  timeStyle: 'short',
  hourCycle: 'h23',
  timeZone: 'Europe/Amsterdam',
});

const arrangeAnna = (options: Partial<Parameters<typeof scenario.arrangeUser>[0]> = {}) =>
  scenario.arrangeUser({
    email: 'anna@example.test',
    firstName: 'Anna',
    lastName: 'Bakker',
    type: 'MEMBER',
    balanceCents: -2500,
    ...options,
  });

async function arrangeRequest(forUserId: number, state: PaymentRequestState = 'pending') {
  const { paymentRequest } = await scenario.arrangePaymentRequest({
    forUserId,
    createdByUserId: ADMIN_ID,
    amountCents: 2500,
    description: DESCRIPTION,
    expiresHours: 14 * 24,
    state,
  });
  return paymentRequest;
}

async function arrangeAnnasRequest() {
  const { user } = await arrangeAnna();
  return arrangeRequest(user.id);
}

async function cancelAsTreasurer(uuid: string) {
  const { token } = await loginMockViaApi(ADMIN_ID);
  const response = await paymentApi(`/payment-requests/${uuid}/cancel`, { method: 'POST', token });
  expect(response.status).toBe(200);
}

async function expectRequestShown(pay: PublicPayDriver, name: string, expiresAt: string) {
  await expect(pay.heading('Payment request')).toBeVisible();
  await expect(pay.tab.getByText(name, { exact: true })).toBeVisible();
  await expect(pay.tab.getByText('€25.00', { exact: true })).toBeVisible();
  await expect(pay.tab.getByText(DESCRIPTION)).toBeVisible();
  await expect(pay.tab.getByText(expiry.format(new Date(expiresAt)))).toBeVisible();
  await expect(pay.payButton()).toBeEnabled();
}

async function expectSettledOnce(uuid: string, userId: number) {
  const settled = await scenario.inspectPaymentRequest(uuid);
  expect(settled.paymentRequest.status).toBe('PAID');
  expect(settled.transfers).toHaveLength(1);
  expect(settled.transfers[0]).toMatchObject({ amountCents: 2500, fromId: null, toId: userId });
  expect(settled.balanceCents).toBe(0);
  await ledger(userId, 0, 0, settled.checkouts.length);
  return settled;
}

async function expectUntouched(uuid: string) {
  const request = await scenario.inspectPaymentRequest(uuid);
  expect(request.checkouts).toEqual([]);
  expect(request.transfers).toEqual([]);
}

const onlyCheckout = async (uuid: string) => {
  const { checkouts } = await scenario.inspectPaymentRequest(uuid);
  expect(checkouts).toHaveLength(1);
  return { id: 0, stripeId: checkouts[0]!.stripeId };
};

test('S1: A payer sees what a payment link asks for without signing in', async ({ pay }) => {
  const request = await arrangeAnnasRequest();
  await pay.openLink(request.uuid);
  await expectRequestShown(pay, 'Anna B.', request.expiresAt);
  await expect(pay.tab.getByText('Bakker')).toHaveCount(0);
  expect(pay.pathname()).toBe(`/pay/${request.uuid}`);
  await proof(pay, 's1-ready');
  expect(pay.requests.filter((call) => call.includes('payment-requests'))).toEqual([
    `GET /public/payment-requests/${request.uuid}`,
  ]);
  await expectUntouched(request.uuid);
});

test('S2: A payer pays the link and sees that the money arrived', async ({ pay }) => {
  const { user } = await arrangeAnna();
  const { uuid } = await arrangeRequest(user.id);
  await pay.openLink(uuid);
  await pay.openForm();
  await proof(pay, 's2-form');
  await pay.confirm('succeeded');
  await expect(pay.status('Confirming your payment')).toBeVisible();
  await expect(pay.payButton()).toHaveCount(0);
  expect(pay.search()).toBe('');
  await proof(pay, 's2-confirming');

  await deliver(await onlyCheckout(uuid));
  await expect(pay.status('Paid')).toBeVisible();
  await expect(pay.payButton()).toHaveCount(0);
  await proof(pay, 's2-paid');
  expect(pay.starts()).toEqual([`POST /public/payment-requests/${uuid}/start`]);
  await expectSettledOnce(uuid, user.id);
});

test('S3: A payer returning from their bank is not asked to pay twice', async ({ pay, browser }) => {
  const { user } = await arrangeAnna();
  const { uuid } = await arrangeRequest(user.id);
  await pay.tab.clock.install();
  await pay.openLink(uuid);
  await pay.openForm();
  const checkout = await onlyCheckout(uuid);
  await arrangeIntentStatus(checkout.stripeId, 'processing');
  await pay.confirm('processing');
  const processing = pay.status('Your payment is being processed');
  await expect(processing).toBeVisible();
  await expect(pay.button('Check again')).toBeVisible();
  await expect(pay.payButton()).toHaveCount(0);
  await proof(pay, 's3-processing');

  await pay.tab.reload();
  await expect(processing).toBeVisible();
  await expect(pay.payButton()).toHaveCount(0);

  await pay.tab.clock.runFor(61_000);
  await expect(pay.status('You can close this page')).toBeVisible();
  await expect(pay.payButton()).toHaveCount(0);
  await proof(pay, 's3-still-processing');
  await pay.tab.waitForLoadState('networkidle');
  const reads = pay.requests.length;
  await pay.tab.clock.runFor(20_000);
  expect(pay.requests).toHaveLength(reads);

  const elsewhere = await browser.newContext();
  const other = await elsewhere.newPage();
  await other.route('https://js.stripe.com/**', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: 'window.Stripe = () => ({});' }),
  );
  await other.goto(pay.tab.url());
  await other.getByRole('button', { name: /^Pay €/ }).click();
  await expect(other.getByText('A payment is already being processed')).toBeVisible();
  await expect(other.getByRole('button', { name: /^Pay €/ })).toHaveCount(0);
  await elsewhere.close();

  await deliver(checkout);
  await pay.button('Check again').click();
  await expect(pay.status('Paid')).toBeVisible();
  expect(pay.starts()).toHaveLength(1);
  expect((await expectSettledOnce(uuid, user.id)).checkouts).toHaveLength(1);
});

test('S4: A failed or abandoned payment can be tried again', async ({ pay }) => {
  const { user } = await arrangeAnna();
  const { uuid } = await arrangeRequest(user.id);
  await pay.openLink(uuid);
  await pay.openForm();
  await pay.tab.keyboard.press('Escape');
  await expect(pay.form()).toHaveCount(0);
  await expect(pay.payButton()).toBeEnabled();
  await expect(pay.payButton()).toBeFocused();

  const abandoned = await onlyCheckout(uuid);
  await arrangeIntentStatus(abandoned.stripeId, 'requires_action');
  await pay.openForm();
  await pay.confirm('declined');
  await expect(pay.form().getByRole('alert')).toContainText('Your card was declined.');
  const confirm = pay.form().getByRole('button', { name: 'Confirm payment' });
  await expect(confirm).toBeEnabled();
  await confirm.blur();
  await proof(pay, 's4-declined');

  await pay.confirm('succeeded');
  await expect(pay.status('Confirming your payment')).toBeVisible();
  const paying = pay.confirmed.at(-1)!;
  expect(pay.confirmed).toEqual([paying, paying]);
  expect(paying).not.toBe(abandoned.stripeId);
  await deliver({ id: 0, stripeId: paying });
  await expect(pay.status('Paid')).toBeVisible();
  expect((await expectSettledOnce(uuid, user.id)).checkouts).toEqual([
    { stripeId: abandoned.stripeId, cancelledWithApi: true },
    { stripeId: paying, cancelledWithApi: false },
  ]);
});

test('S5: A closed link takes no money', async ({ pay }) => {
  const { user } = await arrangeAnna();
  const closed: [PaymentRequestState, string, boolean][] = [
    ['paid-online', 'Paid', false],
    ['paid-marked', 'Paid', false],
    ['cancelled', 'This payment request was cancelled', true],
    ['expired', 'This payment request has expired', true],
  ];
  for (const [state, title, hasTreasurer] of closed) {
    const { uuid } = await arrangeRequest(user.id, state);
    await pay.openLink(uuid);
    await expect(pay.status(title)).toBeVisible();
    await expect(pay.treasurer()).toHaveCount(hasTreasurer ? 1 : 0);
    await expect(pay.payButton()).toHaveCount(0);
    await proof(pay, `s5-${state}`);
  }
  expect(pay.starts()).toEqual([]);
});

test('S6: A link that closes while it is open does not start a payment', async ({ pay }) => {
  const { user } = await arrangeAnna();
  const cancelled = pay.status('This payment request was cancelled');

  const first = await arrangeRequest(user.id);
  await pay.openLink(first.uuid);
  await expect(pay.payButton()).toBeEnabled();
  await cancelAsTreasurer(first.uuid);
  const refused = await pay.submitAndWait('Pay €25.00', 'POST', `/public/payment-requests/${first.uuid}/start`);
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
  await expect(cancelled).toBeVisible();
  await expect(pay.payButton()).toHaveCount(0);
  await expectUntouched(first.uuid);

  const second = await arrangeRequest(user.id);
  await pay.openLink(second.uuid);
  await pay.openForm();
  await cancelAsTreasurer(second.uuid);
  await pay.confirm('canceled');
  await expect(cancelled).toBeVisible();
  await expect(pay.form()).toHaveCount(0);
  await expect(pay.payButton()).toHaveCount(0);
  const after = await scenario.inspectPaymentRequest(second.uuid);
  expect(after.checkouts).toEqual([{ stripeId: pay.confirmed[0], cancelledWithApi: true }]);
  expect(after.transfers).toEqual([]);
  expect(after.balanceCents).toBe(-2500);
});

test('S7: A wrong link says that nothing was found', async ({ pay }) => {
  for (const id of ['00000000-0000-4000-8000-000000000000', 'half a link']) {
    const answer = pay.tab.waitForResponse((response) => response.url().includes('/public/payment-requests/'));
    await pay.openLink(id);
    const response = await answer;
    expect(response.status()).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'PAYMENT_REQUEST_NOT_FOUND' });
    await expect(pay.status('No payment request found')).toContainText('whole link');
    await expect(pay.payButton()).toHaveCount(0);
  }
  await proof(pay, 's7-not-found');
});

test('S8: Accounts that cannot sign in normally can still be paid for', async ({ pay }) => {
  const inactive = await arrangeAnna({ inactive: true });
  const invoice = await scenario.arrangeUser({
    email: 'invoice@example.test',
    firstName: 'Bram',
    lastName: 'Company',
    type: 'INVOICE',
  });
  const withoutTerms = await scenario.arrangeUser({
    email: 'terms@example.test',
    firstName: 'Carla',
    lastName: 'Dekker',
    type: 'MEMBER',
    skipTos: true,
  });

  const inactiveRequest = await arrangeRequest(inactive.user.id);
  await pay.openLink(inactiveRequest.uuid);
  await expectRequestShown(pay, 'Anna B.', inactiveRequest.expiresAt);

  const invoiceRequest = await arrangeRequest(invoice.user.id);
  await pay.openLink(invoiceRequest.uuid);
  await expectRequestShown(pay, 'Bram C.', invoiceRequest.expiresAt);

  await pay.openLink(inactiveRequest.uuid);
  await expect(pay.payButton()).toBeEnabled();
  await arrangeAnna({ inactive: true, balanceCents: -2000 });
  const refused = await pay.submitAndWait(
    'Pay €25.00',
    'POST',
    `/public/payment-requests/${inactiveRequest.uuid}/start`,
  );
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toMatchObject({ code: 'USER_INACTIVE' });
  await expect(pay.status('This link cannot be paid now')).toBeVisible();
  await expect(pay.treasurer()).toBeVisible();
  await expect(pay.payButton()).toHaveCount(0);
  await proof(pay, 's8-blocked');
  await expectUntouched(inactiveRequest.uuid);

  const termsRequest = await arrangeRequest(withoutTerms.user.id);
  await pay.signInMock(withoutTerms.user.id, `/pay/${termsRequest.uuid}`);
  await expectRequestShown(pay, 'Carla D.', termsRequest.expiresAt);
  expect((await pay.decodedToken())?.acceptedToS).toBe('NOT_ACCEPTED');
  expect(pay.pathname()).toBe(`/pay/${termsRequest.uuid}`);
});

test('S9: Maintenance mode blocks paying', async ({ pay }) => {
  const { user } = await arrangeAnna();
  const { uuid } = await arrangeRequest(user.id);
  await pay.openLink(uuid);
  await pay.openForm();
  const checkout = await onlyCheckout(uuid);
  await scenario.setMaintenance(true);
  try {
    await pay.openLink(uuid);
    await expect(pay.status(/maintenance/i)).toBeVisible();
    await expect(pay.tab.getByText('Anna B.')).toHaveCount(0);
    await expect(pay.payButton()).toHaveCount(0);
    await proof(pay, 's9-maintenance');
    await deliver(checkout, 'succeeded', 503);
    expect((await scenario.inspectPaymentRequest(uuid)).transfers).toEqual([]);
  } finally {
    await scenario.setMaintenance(false);
  }
  await deliver(checkout);
  await expect.poll(async () => (await scenario.inspectPaymentRequest(uuid)).paymentRequest.status).toBe('PAID');
  await expectSettledOnce(uuid, user.id);
});

test('S10: Without online payments the page says paying is unavailable', async ({ pay }) => {
  const { user } = await arrangeAnna();
  const { uuid } = await arrangeRequest(user.id);
  await pay.tab.route('**/api/v1/**', async (route) => {
    const url = route
      .request()
      .url()
      .replace(/^.*\/api\/v1/, getVerifyEnv().noStripeUrl);
    await route.fulfill({ response: await route.fetch({ url }) });
  });
  const answer = () =>
    pay.tab.waitForResponse((response) => response.url().includes('/public/payment-requests/'));
  const unavailable = pay.status('Online payment is unavailable');

  const signedOut = answer();
  await pay.openLink(uuid);
  expect((await signedOut).status()).toBe(401);
  await expect(unavailable).toBeVisible();
  await expect(pay.tab.getByText('No payment request found')).toHaveCount(0);
  await expect(pay.payButton()).toHaveCount(0);
  await proof(pay, 's10-unavailable');

  const signedIn = answer();
  await pay.signInMock(user.id, `/pay/${uuid}`);
  expect((await signedIn).status()).toBe(404);
  await expect(unavailable).toBeVisible();
});
