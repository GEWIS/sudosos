import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { expect, type Locator, type Route } from '@playwright/test';
import { signed } from '../../drivers/activity-drivers';
import { AppShellDriver } from '../../drivers/app-drivers';
import {
  backendUrl,
  body,
  deliver,
  email,
  ledger,
  money,
  type Attempt,
} from '../../drivers/balance-driver';
import { getWithToken } from '../../drivers/session-drivers';
import { PROOF_TIME } from '../../fixtures/proof';
import { getVerifyEnv, loginLocalViaApi, runScenario, scenario } from '../../fixtures/scenario';
import { test } from '../../fixtures/wallet';

test('S1: a returning member tops up €20 on a phone without consenting again', async ({ wallet: w, page }) => {
  const sub = String(randomInt(900000, 999999));
  const member = `member-${sub}@example.test`;
  function sign(nonce: string) {
    const iat = Math.floor(Date.now() / 1000);
    const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const data = `${encode({ alg: 'HS512', typ: 'JWT' })}.${encode({ iss: 'https://gewis.nl', sub, email: member, nonce, given_name: 'Wallet', family_name: 'Member', is_18_plus: true, iat, exp: iat + 300 })}`;
    return `${data}.${createHmac('sha512', process.env.GEWISWEB_JWT_SECRET ?? '')
      .update(data)
      .digest('base64url')}`;
  }
  const nonce = randomUUID();
  const prior = await page.request.post(`${backendUrl}/authentication/gewisweb`, {
    data: { nonce, token: sign(nonce) },
  });
  const { user } = await prior.json();
  const arranged = await scenario.arrangeUser({
    type: 'MEMBER',
    email: member,
    balanceCents: 1000,
  });
  expect(arranged).toMatchObject({
    user: { id: user.id, type: 'MEMBER', active: true },
    balanceCents: 1000,
  });
  expect((await scenario.inspectUser(member)).user.tosStatus).toBe('ACCEPTED');
  await runScenario(['pin-activity-time', '--id', String(user.id), '--at', PROOF_TIME]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://gewis.nl/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: 'GEWIS' }),
  );
  await w.open('/login');
  await w.button('Sign in with GEWIS').click();
  await page.waitForURL('https://gewis.nl/**');
  const fresh = new URL(page.url()).searchParams.get('nonce') ?? '';
  expect(fresh.length).toBeGreaterThan(20);
  const paths: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) paths.push(new URL(frame.url()).pathname);
  });
  const exchange = page.waitForResponse('**/authentication/gewisweb');
  await w.open(`/auth/gewisweb/callback#token=${sign(fresh)}`);
  expect((await (await exchange).json()).user.id).toBe(user.id);
  await w.balance(1000);
  expect(w.pathname()).toBe('/');
  expect(paths).not.toContain('/tos');
  await expect(w.consentCheckbox()).toHaveCount(0);
  expect(w.requests).not.toContain('POST /users/accept-tos');
  await new AppShellDriver(page).saveProofScreenshot('wallet-phone.png');
  const attempt = await w.start();
  await expect(w.status(/Verifying payment/)).toBeVisible();
  await expect(w.amount()).toBeDisabled();
  await expect(w.amount()).toHaveValue('20.00');
  await expect(w.button('Verifying payment…')).toBeDisabled();
  await expect(w.tab.getByTestId('projected-balance')).toHaveText(money(3000));
  await w.balance(1000);
  await deliver(attempt, 'processing');
  await expect(w.status(/Processing/)).toBeVisible();
  await w.balance(1000);
  await deliver(attempt);
  await deliver(attempt);
  const result = await w.settle(user.id, attempt, 3000, 2000, [2, 3]);
  expect(result.credits).toBe(2);
  await expect(w.items().filter({ hasText: signed(2000) })).toHaveAttribute(
    'data-transfer',
    String(result.deposits[0]?.transfer),
  );
  await runScenario(['pin-activity-time', '--id', String(user.id), '--at', PROOF_TIME]);
  await page.reload();
  await w.balance(3000);
  await new AppShellDriver(page).saveProofScreenshot('wallet-posted.png');
});

test('S2: a double tap near the cap pays only once', async ({ wallet: w }) => {
  const id = await w.login(14000);
  await expect(w.amount()).toHaveValue('10.00');
  const a = await w.start(1000, true);
  await deliver(a, 'processing');
  await expect(w.status(/Processing/)).toBeVisible();
  await w.balance(14000);
  await deliver(a);
  await w.settle(id, a, 15000, 1000, [2, 3]);
});
test('S3: an inactive member clears a small debt and cannot change the amount', async ({ wallet: w, page }) => {
  const id = await w.login(-833, 'LOCAL_USER', '--inactive', '--with-fine');
  expect(await ledger(id, -833)).toMatchObject({ active: false, warned: true, fined: true });
  await expect(w.amount()).toHaveValue('8.33');
  await expect(w.amount()).not.toBeEditable();
  await expect(w.amount()).toHaveAccessibleDescription(
    'Your account is inactive, so you can only pay off your exact debt.',
  );
  await expect(w.button('Clear debt')).toHaveCount(0);
  const refused = await page.request.post(`${backendUrl}/stripe/deposits`, {
    headers: { Authorization: `Bearer ${await w.storedToken()}` },
    data: body(1000),
  });
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toMatchObject({ code: 'USER_INACTIVE' });
  const a = await w.create('prefilled');
  await page.keyboard.press('Escape');
  await expect(w.button('Confirm payment')).toHaveCount(0);
  await w.button('Top up').click();
  await expect(w.button('Confirm payment')).toBeEnabled();
  await w.confirm(a);
  await deliver(a);
  expect(await w.settle(id, a, 0, 833, [3])).toMatchObject({
    active: false,
    warned: false,
    fined: false,
  });
  await expect(page.getByText('Your account is inactive, so you cannot add money.')).toBeVisible();
  await expect(w.button('Top up')).toHaveCount(0);
});
test('S4a: invalid amounts show an error and keep what the user typed', async ({ wallet: w }) => {
  const id = await w.login(-833);
  await w.custom('');
  for (const value of ['', '0', '-2', '1.011']) {
    const field = w.amount();
    await field.fill(value);
    await expect(w.button('Top up')).toBeDisabled();
    if (value) {
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(field).toHaveAccessibleDescription(/positive amount/);
    } else await expect(field).not.toHaveAttribute('aria-invalid');
    await expect(field).toHaveValue(value);
  }
  await ledger(id, -833);
});
for (const [name, liveAmount, liveError, staleAmount, shiftedBalance, staleError] of [
  [
    'S4b: the server refuses an amount that does not clear the debt',
    '8.32',
    /too low.*10\.00.*8\.33/,
    '8.33',
    -933,
    /too low.*9\.33/,
  ],
  [
    'S4c: the server refuses an amount that would pass the €150 cap',
    '158.34',
    /too high.*158\.33.*150\.00/,
    '158.33',
    -733,
    /too high.*157\.33/,
  ],
] as const) {
  test(name, async ({ wallet: w }) => {
    const id = await w.login(-833);
    await w.custom(liveAmount);
    await expect(w.button('Top up')).toBeDisabled();
    await expect(w.amount()).toHaveAttribute('aria-invalid', 'true');
    await expect(w.amount()).toHaveAccessibleDescription(liveError);
    await expect(w.amount()).toHaveValue(liveAmount);
    await ledger(id, -833);

    await w.custom(staleAmount);
    await expect(w.button('Top up')).toBeEnabled();
    await scenario.arrangeUser({ email, balanceCents: shiftedBalance });
    w.expectedPosts++;
    const refreshed = w.tab.waitForResponse('**/balances');
    expect((await w.submitAndWait('Top up', 'POST', '/stripe/deposits')).status()).toBe(400);
    await refreshed;
    await w.balance(shiftedBalance);
    await expect(w.amount()).toHaveAttribute('aria-invalid', 'true');
    await expect(w.amount()).toHaveAccessibleDescription(staleError);
    await expect(w.amount()).toHaveValue(staleAmount);
    await ledger(id, shiftedBalance);
  });
}
test('S5a: a payment that never confirms stops being checked after 60 seconds', async ({ wallet: w, page }) => {
  await page.clock.install();
  const id = await w.login();
  const panel = page.getByRole('heading', { name: 'Your balance' }).locator('..');
  const idleHeight = (await panel.boundingBox())?.height;
  const actionY = (await w.button('Top up').boundingBox())?.y;
  await w.start();
  await expect(w.status(/Verifying payment/)).toBeVisible();
  await expect(page.getByTestId('projected-balance')).toBeVisible();
  expect((await panel.boundingBox())?.height).toBe(idleHeight);
  await page.clock.fastForward(60000);
  await expect(w.status(/support/)).toBeVisible();
  await expect(w.tab.getByTestId('projected-balance')).toHaveCount(0);
  expect((await panel.boundingBox())?.height).toBe(idleHeight);
  expect((await w.button('Check payment').boundingBox())?.y).toBe(actionY);
  const checks = () => w.requests.filter((r) => r.includes('/stripe/deposits/')).length;
  const count = checks();
  await page.clock.fastForward(10000);
  expect(checks()).toBe(count);
  await w.submitAndWait('Check payment', 'GET', /stripe\/deposits/);
  await page.clock.fastForward(10000);
  expect(checks()).toBe(count + 1);
  await ledger(id, 0, 1);
});
test('S5b: unrelated money arriving does not confirm this payment', async ({ wallet: w }) => {
  const id = await w.login();
  const a = await w.start();
  await deliver(a, 'processing');
  await runScenario(['wallet-activity', '--id', String(id), '--unrelated']);
  await w.refresh();
  await w.balance(2000);
  await expect(w.tab.getByTestId('projected-balance')).toHaveText(money(4000));
  await expect(w.status(/Processing/)).toBeVisible();
  await deliver(a);
  expect((await w.settle(id, a, 4000, 2000, [2, 3])).credits).toBe(2);
});
test('S5c: a top-up is still confirmed after newer credits push it off the list', async ({ wallet: w }) => {
  const id = await w.login();
  const a = await w.create();
  await deliver(a);
  await runScenario(['wallet-activity', '--id', String(id)]);
  await w.confirm(a);
  await w.settle(id, a, 2500, 2000, [3]);
  await expect(w.items()).toHaveCount(5);
  await expect(w.items().filter({ hasText: signed(2000) })).toHaveCount(0);
});
for (const [name, event, label, state] of [
  ['S6a: a failed payment shows as failed, not pending', 'payment_failed', 'Payment failed', 4],
  ['S6b: a cancelled payment shows as cancelled, not pending', 'canceled', 'Payment cancelled', 5],
  ['S6c: a new top-up after a failed one is credited once', 'payment_failed', 'Payment failed', 4],
] as const) {
  test(name, async ({ wallet: w }) => {
    const id = await w.login();
    const a = await w.start();
    await deliver(a, 'processing');
    await deliver(a, event);
    await w.open(`/?depositId=${a.id}`);
    await expect(w.status(label)).toBeVisible();
    await expect(w.status(/Processing/)).toHaveCount(0);
    if (name.startsWith('S6c')) {
      const b = await w.start();
      expect(b.stripeId).not.toBe(a.stripeId);
      await deliver(b);
      await w.settle(id, b, 2000, 2000, [3], 2);
    } else expect((await ledger(id, 0, 1)).deposits[0]?.states).toEqual([2, state]);
  });
}
test('S6d: an interrupted status check can be retried without paying again', async ({ wallet: w, page }) => {
  const id = await w.login();
  const a = await w.create();
  await deliver(a, 'processing');
  await page.route(`**/users/${id}/deposits`, (r) => r.abort());
  await w.confirm(a);
  await expect(w.errorAlert()).toContainText('Pending payments unavailable');
  await w.balance(0);
  await w.button('Start a separate top-up').click();
  await expect(w.button('Top up')).toBeEnabled();
  await page.unroute(`**/users/${id}/deposits`);
  const retry = await w.submitAndWait('Retry pending payments', 'GET', /users\/\d+\/deposits/);
  expect(await retry.json()).toHaveLength(1);
  await expect(w.status(/Processing/)).toBeVisible();
  await ledger(id, 0, 1);
});
test('S6e: a second top-up while the first is processing is credited once', async ({ wallet: w, page }) => {
  const id = await w.login();
  const auth = await loginLocalViaApi(email, 'scenario123');
  const res = await page.request.post(`${backendUrl}/stripe/deposits`, {
    headers: { Authorization: `Bearer ${auth.token}` },
    data: body(2000),
  });
  const first: Attempt = await res.json();
  await deliver(first, 'processing');
  await w.refresh();
  await expect(w.status(/Processing/)).toContainText(money(2000));
  const a = await w.start(1000);
  await deliver(a);
  await w.settle(id, a, 1000, 1000, [3], 2);
  await expect(w.status(/Processing/)).toContainText(money(2000));
});
test('S7: an account without top-up rights sees its balance but cannot top up', async ({ wallet: w, page }) => {
  const id = await w.login(2500, 'INVOICE');
  await expect(w.items()).toHaveCount(1);
  await expect(w.button('Top up')).toHaveCount(0);
  expect(
    (
      await page.request.post(`${backendUrl}/stripe/deposits`, {
        headers: { Authorization: `Bearer ${await w.storedToken()}` },
        data: body(2000),
      })
    ).status(),
  ).toBe(403);
  await w.balance(2500);
  await ledger(id, 2500);
});
test('S8a: coming back from Stripe signed out leads through login and terms and leaks nothing', async ({ wallet: w }) => {
  const a = await scenario.arrangeUser({ email, balanceCents: 123, skipTos: true });
  await w.open(
    '/?depositId=99999&payment_intent=ignored&payment_intent_client_secret=synthetic&redirect_status=succeeded',
  );
  await w.fillLocalLogin(email, a.credentials.password);
  expect(new URLSearchParams(w.search()).get('next')).toBe('/?depositId=99999');
  await w.submitLocalLogin();
  await w.submitAndWait('Accept and continue', 'POST', '/users/accept-tos');
  await w.balance(123);
  expect(w.requests.filter((r) => r === 'POST /users/accept-tos')).toHaveLength(1);
  const refresh = w.requests.indexOf('GET /authentication/refresh-token');
  expect(refresh).toBeGreaterThan(w.requests.indexOf('POST /users/accept-tos'));
  expect(
    w.requests
      .slice(0, refresh)
      .filter((r) => /balances\/|stripe|deposits|financial-mutations/.test(r)),
  ).toEqual([]);
  await expect(w.status(/contact support/)).toBeVisible();
  await expect(w.status(/Top-up confirmed/)).toHaveCount(0);
  await ledger(a.user.id, 123);
});
test("S8b: someone else's return link shows nothing of the first account", async ({ wallet: w }) => {
  const id = await w.login();
  const a = await w.start();
  await deliver(a);
  await w.settle(id, a, 2000, 2000, [3]);
  await w.signOut();
  const b = await scenario.arrangeUser({ email: 'other@example.test' });
  await w.open(`/?depositId=${a.id}`);
  await w.loginLocally(b.credentials.email, b.credentials.password);
  await w.balance(0);
  await expect(w.status(/contact support/)).toBeVisible();
  await expect(w.status(/Top-up confirmed/)).toHaveCount(0);
  for (const lookup of [a.id, 999999])
    expect(await getWithToken(`/stripe/deposits/${lookup}`, (await w.storedToken()) ?? '')).toBe(
      404,
    );
  expect((await ledger(b.user.id, 0, 0, 1)).credits).toBe(0);
});
test('S9: a deleted account is signed out on refresh', async ({ wallet: w }) => {
  const id = await w.login();
  await w.tab.reload({ waitUntil: 'networkidle' });
  const token = (await w.storedToken()) ?? '';
  expect(await getWithToken('/balances', token)).toBe(200);
  await scenario.deleteUser(email);
  expect(await getWithToken('/balances', token)).toBe(401);
  await w.refresh();
  await expect(w.heading('Sign in to SudoSOS')).toBeVisible();
  expect(await w.storedToken()).toBeNull();
  await ledger(id, 0);
});
for (const override of [false, true])
  test(
    override
      ? 'S10b: an admin who may bypass maintenance still cannot top up during it'
      : 'S10a: maintenance hides top-up and the wallet recovers afterwards', async ({ wallet: w }) => {
    const id = await w.login(0, override ? 'LOCAL_ADMIN' : 'LOCAL_USER');
    if (!override) await expect(w.button('Top up')).toBeEnabled();
    const token = (await w.storedToken()) ?? '';
    await w.maintenance(async () => {
      expect(await getWithToken('/balances', token)).toBe(override ? 200 : 503);
      if (override) {
        await w.balance(0);
        expect(await getWithToken('/stripe/public', token)).toBe(200);
      }
    });
    await w.balance(0);
    await ledger(id, 0);
  });
test('S10c: a payment confirmed during maintenance is credited once afterwards', async ({ wallet: w }) => {
  const id = await w.login();
  const a = await w.start();
  await w.maintenance(async () => {
    await deliver(a, 'succeeded', 503);
    await ledger(id, 0, 1);
  });
  await deliver(a);
  await deliver(a);
  await w.settle(id, a, 2000, 2000, [3]);
});
test('S11: without Stripe settings the wallet works but top-up is unavailable', async ({ wallet: w, page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const url = route
      .request()
      .url()
      .replace(/^.*\/api\/v1/, getVerifyEnv().noStripeUrl);
    await route.fulfill({ response: await route.fetch({ url }) });
  });
  const id = await w.login();
  await expect(w.button('Retry checkout')).toBeVisible();
  await w.button('Retry checkout').click();
  await expect(w.button('Top up')).toHaveCount(0);
  await expect(w.heading('Recent activity')).toBeVisible();
  expect(w.requests).toContain(`GET /users/${id}/deposits`);
  await ledger(id, 0);
});
test('S12a: an empty wallet shows €0 and an empty preview', async ({ wallet: w }) => {
  await scenario.arrangeUser({ email: 'other@example.test', balanceCents: 1000 });
  const id = await w.login();
  await expect(w.tab.getByText('No activity yet')).toBeVisible();
  await ledger(id, 0);
});
test('S12b: the preview shows the newest entries first', async ({ wallet: w, page }) => {
  const id = await w.login();
  const sale = await runScenario<{ seller: number; subtotal: number }>([
    'wallet-activity',
    '--id',
    String(id),
    '--purchase',
    '--at',
    PROOF_TIME,
  ]);
  expect(sale.seller).not.toBe(id);
  expect(sale.subtotal).toBe(125);
  await w.refresh();
  await w.balance(375);
  await expect(w.items()).toHaveCount(5);
  await expect(w.items().first()).toContainText(signed(-125));
  await expect(w.items().filter({ hasText: signed(100) })).toHaveCount(4);
  const balance = w.tab.getByTestId('balance');
  const activity = w.tab.getByRole('list', { name: /^(Recent activity|Last purchase)$/ });
  const [balanceBox, listBox] = [await balance.boundingBox(), await activity.boundingBox()];
  expect(listBox!.x).toBeGreaterThan(balanceBox!.x + balanceBox!.width);
  await new AppShellDriver(page).saveProofScreenshot('wallet-desktop.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(w.items()).toHaveCount(1);
  await expect(w.tab.getByRole('link', { name: 'See more' })).toBeVisible();
  const [phoneBalance, phoneList] = [await balance.boundingBox(), await activity.boundingBox()];
  expect(phoneList!.y).toBeGreaterThan(phoneBalance!.y + phoneBalance!.height);
  await ledger(id, 375);
});
test('S12d: preview rows open their detail and link to all activity', async ({ wallet: w, page }) => {
  const id = await w.login();
  await runScenario(['wallet-activity', '--id', String(id), '--purchase']);
  await w.refresh();
  await w.balance(375);
  await expect(w.items().first()).toContainText('Purchase');
  const homeUrl = page.url();
  await w.items().first().getByRole('button').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(homeUrl);
  await page.keyboard.press('Escape');
  await expect(w.items().first().getByRole('button')).toBeFocused();
  await expect(w.tab.getByTestId('balance')).toBeVisible();
  await w.tab.getByRole('link', { name: 'See all activity' }).click();
  await expect(page).toHaveURL(/\/activity(\?|$)/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('S12c: a failed preview read can be retried while the balance stays', async ({ wallet: w, page }) => {
  await page.route('**/financial-mutations?*', (r) => r.abort());
  const id = await w.login(2500);
  await expect(w.errorAlert()).toContainText('Activity unavailable');
  await page.unroute('**/financial-mutations?*');
  await w.button('Retry activity').click();
  await expect(w.items()).toHaveCount(1);
  await w.balance(2500);
  await ledger(id, 2500);
});
test('S12e: the home page keeps every card in place while the balance and activity load', async ({
  wallet: w,
  page,
}) => {
  const user = await scenario.arrangeUser({ email, balanceCents: 2500 });
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const hold = async (route: Route) => {
    await gate;
    await route.continue();
  };
  await page.route('**/balances', hold);
  await page.route('**/financial-mutations?*', hold);
  await w.open('/login');
  await w.loginLocally(email, user.credentials.password);
  const balanceCard = page.getByRole('heading', { name: 'Your balance' }).locator('..');
  const activityCard = page.getByRole('heading', { name: 'Recent activity' }).locator('..');
  const topUp = w.button('Top up');
  const placement = async () => ({
    balanceHeight: (await balanceCard.boundingBox())?.height,
    amountY: (await w.tab.getByText('Top-up amount').boundingBox())?.y,
    topUpY: (await topUp.boundingBox())?.y,
    activityY: (await activityCard.boundingBox())?.y,
    firstRowY: (await activityCard.locator('li').first().boundingBox())?.y,
    firstRowHeight: (await activityCard.locator('li').first().boundingBox())?.height,
  });
  await expect(page.getByTestId('balance-skeleton')).toBeVisible();
  await expect(w.status('Loading balance...')).toBeAttached();
  await expect(topUp).toBeDisabled();
  await expect(page.getByTestId('balance')).toHaveCount(0);
  await expect(page.getByText('\u2014')).toHaveCount(0);
  await expect(w.items()).toHaveCount(0);
  await expect(activityCard.locator('li')).toHaveCount(5);
  await expect(page.getByText('No activity yet')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'See all activity' })).toBeVisible();
  const loading = await placement();
  release();
  await w.balance(2500);
  await expect(w.items()).toHaveCount(1);
  await expect(topUp).toBeEnabled();
  await expect(page.getByTestId('balance-skeleton')).toHaveCount(0);
  expect(await placement()).toEqual(loading);
});

test('S13: an inactive account without a debt cannot add money', async ({ wallet: w, page }) => {
  const id = await w.login(2500, 'LOCAL_USER', '--inactive');
  await expect(page.getByText('Your account is inactive, so you cannot add money.')).toBeVisible();
  await expect(w.amount()).toHaveCount(0);
  await expect(w.button('Top up')).toHaveCount(0);
  const refused = await page.request.post(`${backendUrl}/stripe/deposits`, {
    headers: { Authorization: `Bearer ${await w.storedToken()}` },
    data: body(2000),
  });
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toMatchObject({ code: 'USER_INACTIVE' });
  await w.balance(2500);
  await ledger(id, 2500);
});

test('S14: a service message shows between the welcome and the balance, and only on the home page', async ({
  wallet: w,
  page,
}) => {
  const message = page.getByRole('status').filter({ hasText: 'Top-ups are down until 18:00.' });
  const above = async (upper: Locator, lower: Locator) => {
    const [first, second] = [await upper.boundingBox(), await lower.boundingBox()];
    expect((first?.y ?? 0) + (first?.height ?? 0)).toBeLessThanOrEqual(second?.y ?? 0);
  };
  try {
    await scenario.setServiceMessage('Top-ups are **down** until 18:00. Read more on [gewis.nl](https://gewis.nl).');
    await w.open('/login');
    await expect(w.button('Sign in with GEWIS')).toBeVisible();
    await expect(message).toHaveCount(0);

    const id = await w.login(2500);
    await runScenario(['pin-activity-time', '--id', String(id), '--at', PROOF_TIME]);
    await page.reload();
    await w.balance(2500);
    await expect(message).toHaveText('Top-ups are down until 18:00. Read more on gewis.nl.');
    await expect(message.getByRole('link', { name: 'gewis.nl' })).toHaveAttribute('href', 'https://gewis.nl');
    const settled = message.locator('xpath=ancestor::*[@data-collapse="open"]');
    await expect.poll(() => settled.evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0);
    await above(page.getByRole('heading', { level: 1 }), message);
    await above(message, page.getByRole('heading', { name: 'Your balance' }));
    await new AppShellDriver(page).saveProofScreenshot('wallet-s14-service-message.png');
    await page.setViewportSize({ width: 390, height: 844 });
    await above(message, page.getByRole('heading', { name: 'Your balance' }));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await new AppShellDriver(page).saveProofScreenshot('wallet-s14-service-message-phone.png');

    await w.open('/activity');
    await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
    await expect(message).toHaveCount(0);

    await w.open('/');
    await expect(message).toBeVisible();
    await scenario.setServiceMessage('');
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await expect(message).toHaveCount(0);
    await w.balance(2500);
  } finally {
    await scenario.setServiceMessage('');
  }
});

test('S15: a service message that cannot be loaded does not get in the way', async ({ wallet: w, page }) => {
  await page.route('**/api/v1/public/service-message', (route) =>
    route.fulfill({ status: 500, json: { code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error.' } }),
  );
  await w.login(2500);
  await w.balance(2500);
  await expect(w.button('Top up')).toBeEnabled();
  await expect(w.errorAlert()).toHaveCount(0);
  await expect(page.getByText('Internal server error.')).toHaveCount(0);

  await page.unroute('**/api/v1/public/service-message');
  await page.route('**/*MarkdownContent*', (route) => route.abort());
  try {
    await scenario.setServiceMessage('Top-ups are **down**');
    await w.open('/');
    await expect(page.getByRole('status').filter({ hasText: 'Top-ups are **down**' })).toBeVisible();
    await w.balance(2500);
  } finally {
    await scenario.setServiceMessage('');
  }
});

test('Read failures keep the last confirmed balance and an interrupted POST is never replayed', async ({
  wallet: w,
  page,
}) => {
  const user = await scenario.arrangeUser({ email, balanceCents: 123 });
  await page.route('**/balances', (r) => r.abort());
  await w.open('/login');
  await w.loginLocally(email, user.credentials.password);
  await expect(w.errorAlert()).toContainText('Balance unavailable');
  await expect(page.getByTestId('balance')).toHaveCount(0);
  await page.unroute('**/balances');
  await w.button('Try again').click();
  await w.balance(123);
  await page.route('**/balances', (r) => r.abort(), { times: 1 });
  await w.refresh();
  await expect(w.errorAlert()).toContainText('Last confirmed');
  await w.balance(123);
  await expect(w.button('Top up')).toHaveCount(0);
  await w.button('Try again').click();
  await expect(w.button('Top up')).toBeEnabled();
  await page.route('**/stripe/deposits', (r) => r.abort());
  w.expectedPosts++;
  await w.button('Top up').click();
  await expect(w.status(/could not verify/)).toBeVisible();
  await w.button('Update activity').click();
  await expect(w.status(/contact support/)).toBeVisible();
  await expect(w.button('Start a separate top-up')).toBeVisible();
  await ledger(user.user.id, 123);
});
