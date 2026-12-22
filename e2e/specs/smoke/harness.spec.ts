import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { AppShellDriver } from '../../drivers/app-drivers';
import { getVerifyEnv, loginLocalViaApi, scenario } from '../../fixtures/scenario';

test.describe('Wave 0 verification harness smoke', () => {
  test('arranges backend state via services, verifies API + balance invariant, and drives wallet and backoffice', async ({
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

    const adminBalancesRes = await fetch(`${backendUrl}/balances/all`, {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    expect(adminBalancesRes.status).toBe(403);

    const publicPrRes = await fetch(
      `${backendUrl}/public/payment-requests/${paymentRequest.paymentRequest.uuid}`,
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

    await driver.openBackoffice();
    await expect(driver.heading('Sign in to Backoffice')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-shell.png');

    const invariant = await scenario.verifyBalances();
    expect(invariant.ok).toBe(true);
    expect(invariant.drifts).toEqual([]);
  });

  test('serves uploaded banner images through the app static proxy', async ({ request }) => {
    const dataDir = fileURLToPath(new URL('../../../backend/data/banners', import.meta.url));
    const fileName = `verify-${randomUUID()}.png`;
    const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    fs.mkdirSync(dataDir, { recursive: true });
    const filePath = path.join(dataDir, fileName);
    fs.writeFileSync(filePath, image);

    try {
      const origin = new URL(getVerifyEnv().backofficeUrl).origin;
      const response = await request.get(`${origin}/static/banners/${fileName}`);
      expect(response.status()).toBe(200);
      expect(response.headers()['content-type']).toMatch(/^image\/png/);
      expect(await response.body()).toEqual(image);

      const missing = await request.get(`${origin}/static/banners/missing-${fileName}`);
      expect(missing.status()).toBe(404);
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });
});
