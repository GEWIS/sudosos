import { expect, test } from '@playwright/test';
import { AppShellDriver } from '../../drivers/app-drivers';
import { getVerifyEnv, loginLocalViaApi, scenario } from '../../fixtures/scenario';

test.describe('Wave 0 verification harness smoke', () => {
  test('arranges backend state via services, verifies API + balance invariant, and drives all three React apps', async ({
    page,
  }) => {
    const arranged = await scenario.arrangeUser({
      email: 'harness-smoke@sudosos.nl',
      firstName: 'Harness',
      lastName: 'Smoke',
      balanceCents: -1250,
      canGoIntoDebt: true,
    });
    expect(arranged.balanceCents).toBe(-1250);

    const paymentRequest = await scenario.arrangePaymentRequest({
      forUserId: arranged.user.id,
      amountCents: 1500,
      description: 'Harness smoke payment link',
    });
    expect(paymentRequest.paymentRequest.status).toBe('PENDING');

    const session = await loginLocalViaApi(
      arranged.credentials.email,
      arranged.credentials.password,
    );
    expect(session.user.id).toBe(arranged.user.id);
    expect(session.token.length).toBeGreaterThan(20);

    const { backendUrl } = getVerifyEnv();
    const balanceRes = await fetch(`${backendUrl}/balances/${arranged.user.id}`, {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    expect(balanceRes.ok, `GET /balances failed (${balanceRes.status}): ${balanceRes.ok ? '' : await balanceRes.text()}`).toBe(true);
    const balanceBody = (await balanceRes.json()) as { amount: { amount: number } };
    expect(balanceBody.amount.amount).toBe(-1250);

    // Prove real production RBAC is enforced (not bypassed by NODE_ENV=development):
    // a regular LOCAL_USER must receive 403 on admin-only GET /balances/all.
    const adminBalancesRes = await fetch(`${backendUrl}/balances/all`, {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    expect(adminBalancesRes.status).toBe(403);

    const publicPrRes = await fetch(
      `${backendUrl}/payment-requests-public/${paymentRequest.paymentRequest.uuid}`,
    );
    expect(publicPrRes.ok).toBe(true);
    const publicPr = (await publicPrRes.json()) as {
      amount: { amount: number };
      status: string;
    };
    expect(publicPr.amount.amount).toBe(1500);
    expect(publicPr.status).toBe('PENDING');

    const driver = new AppShellDriver(page);

    await driver.openWallet();
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
    await driver.saveProofScreenshot('wallet-shell.png');

    await driver.openPos();
    await expect(driver.heading('Point of Sale')).toBeVisible();
    await driver.saveProofScreenshot('pos-shell.png');

    await driver.openBackoffice();
    await expect(driver.heading('Backoffice')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-shell.png');

    const invariant = await scenario.verifyBalances();
    expect(invariant.ok).toBe(true);
    expect(invariant.drifts).toEqual([]);
  });
});
