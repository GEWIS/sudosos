import { createHmac, randomInt } from 'node:crypto';
import { expect, test, type Page, type Request } from '@playwright/test';
import { AppShellDriver } from '../../drivers/app-drivers';
import { BackofficeDriver } from '../../drivers/backoffice-drivers';
import { decodeJwt } from '../../drivers/session-drivers';
import { scenario } from '../../fixtures/scenario';

function signGewiswebToken(claims: Record<string, unknown>, secret: string): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ alg: 'HS512', typ: 'JWT' })}.${encode(claims)}`;
  return `${unsigned}.${createHmac('sha512', secret).update(unsigned).digest('base64url')}`;
}

async function arrangeAdmin(email: string, skipTos = false) {
  return scenario.arrangeUser({ email, firstName: 'Ada', lastName: 'Admin', type: 'LOCAL_ADMIN', skipTos });
}

async function signInOnBackoffice(driver: BackofficeDriver, email: string, password: string) {
  await driver.open('/backoffice/login');
  await expect(driver.heading('Sign in to the backoffice')).toBeVisible();
  return driver.loginLocally(email, password);
}

function apiCalls(page: Page) {
  const calls: { call: string; document: string }[] = [];
  page.on('request', (request: Request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith('/api/v1/')) return;
    calls.push({
      call: `${request.method()} ${url.pathname.replace('/api/v1', '')}`,
      document: new URL(request.frame().url()).pathname,
    });
  });
  return calls;
}

test.describe('backoffice/shell', () => {
  test('S1: An admin signs in and lands on the backoffice home', async ({ page }) => {
    const ada = await arrangeAdmin('bo-s1@sudosos.test');
    const driver = new BackofficeDriver(page);
    const calls = apiCalls(page);

    await driver.open('/backoffice/');
    await expect(driver.heading('Sign in to the backoffice')).toBeVisible();
    expect(driver.pathname()).toBe('/backoffice/login');
    expect(driver.nextParam()).toBe('/backoffice/');

    const login = await driver.loginLocally(ada.credentials.email, ada.credentials.password);
    expect(login.status()).toBe(200);

    await expect(driver.heading(/^Backoffice$/)).toBeVisible();
    expect(driver.pathname()).toBe('/backoffice/');
    await expect(driver.noSectionsYet()).toBeVisible();
    await expect(driver.accountMenu()).toHaveAccessibleName('Signed in as Ada Admin');
    await expect(driver.walletLink()).toHaveAttribute('href', '/');
    expect((await driver.decodedToken())?.overrideMaintenance).toBe(true);

    const allowed = new Set(['GET /ping', 'GET /authentication/gewisweb', 'POST /authentication/local']);
    expect(calls.map(({ call }) => call).filter((call) => !allowed.has(call))).toEqual([]);
    await new AppShellDriver(page).saveProofScreenshot('backoffice-shell-s1-home.png');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(driver.noSectionsYet()).toBeVisible();
    await new AppShellDriver(page).saveProofScreenshot('backoffice-shell-s1-phone.png');
  });

  test('S2: A signed-out visitor comes back to the link they followed', async ({ page }) => {
    const ada = await arrangeAdmin('bo-s2@sudosos.test');
    const driver = new BackofficeDriver(page);

    await driver.open('/backoffice/old/bookmark?from=mail');
    await expect(driver.heading('Sign in to the backoffice')).toBeVisible();
    expect(driver.pathname()).toBe('/backoffice/login');
    expect(driver.nextParam()).toBe('/backoffice/old/bookmark?from=mail');

    await driver.loginLocally(ada.credentials.email, ada.credentials.password);
    await expect(driver.region('Page not found')).toBeVisible();
    expect(driver.pathname() + driver.search()).toBe('/backoffice/old/bookmark?from=mail');
    await expect(driver.walletLink()).toBeVisible();

    await driver.signOut();
    await expect(driver.heading('Sign in to the backoffice')).toBeVisible();
    await driver.open(`/backoffice/login?next=${encodeURIComponent('/profile')}`);
    await driver.loginLocally(ada.credentials.email, ada.credentials.password);
    await expect(driver.noSectionsYet()).toBeVisible();
    expect(driver.pathname()).toBe('/backoffice/');
  });

  test('S5: During maintenance only admins who may bypass it get in', async ({ page }) => {
    const ada = await arrangeAdmin('bo-s5-admin@sudosos.test');
    const bram = await scenario.arrangeUser({ email: 'bo-s5@sudosos.test', firstName: 'Bram', lastName: 'Member' });
    const driver = new BackofficeDriver(page);

    await signInOnBackoffice(driver, bram.credentials.email, bram.credentials.password);
    await expect(driver.noSectionsYet()).toBeVisible();

    await scenario.setMaintenance(true);
    try {
      await page.reload();
      await expect(driver.maintenanceNotice()).toBeVisible();
      await expect(driver.noSectionsYet()).toHaveCount(0);
      expect(await driver.storedToken()).not.toBeNull();
      await new AppShellDriver(page).saveProofScreenshot('backoffice-shell-s5-blocked.png');

      await driver.signOut();
      await expect(driver.heading('Sign in to the backoffice')).toBeVisible();
      await expect(driver.maintenanceNotice()).toBeVisible();
      await expect(driver.ldapForm()).toBeVisible();
      await expect(driver.localLoginForm()).toBeVisible();
      await expect(driver.button('Sign in with GEWIS')).toHaveCount(0);
      await new AppShellDriver(page).saveProofScreenshot('backoffice-shell-s5-login.png');

      const refused = await driver.loginLocally(bram.credentials.email, bram.credentials.password);
      expect(refused.status()).toBe(200);
      await expect(driver.errorAlert()).toHaveText(
        'SudoSOS is in maintenance. Your account cannot sign in until maintenance is over.',
      );
      expect(await driver.storedToken()).toBeNull();

      await driver.open('/backoffice/login');
      await driver.loginLocally(ada.credentials.email, ada.credentials.password);
      await expect(driver.noSectionsYet()).toBeVisible();
      await expect(driver.maintenanceNotice()).toBeVisible();
      expect((await driver.decodedToken())?.overrideMaintenance).toBe(true);
      await new AppShellDriver(page).saveProofScreenshot('backoffice-shell-s5-admin.png');
    } finally {
      await scenario.setMaintenance(false);
    }
  });

  test('S6: A user who has not accepted the terms accepts them in the wallet and comes back', async ({ page }) => {
    const dirk = await scenario.arrangeUser({
      email: 'bo-s6@sudosos.test',
      firstName: 'Dirk',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
      skipTos: true,
    });
    const driver = new BackofficeDriver(page);
    const calls = apiCalls(page);

    await signInOnBackoffice(driver, dirk.credentials.email, dirk.credentials.password);
    await expect(driver.heading('Terms of Service')).toBeVisible();
    expect(driver.pathname()).toBe('/tos');
    expect(driver.nextParam()).toBe('/backoffice/');

    await expect(driver.button('Accept and continue')).toBeEnabled();
    const accept = await driver.submitAndWait('Accept and continue', 'POST', '/users/acceptTos');
    expect(accept.status()).toBe(204);
    await expect(driver.noSectionsYet()).toBeVisible();
    expect(driver.pathname()).toBe('/backoffice/');

    const afterAccept = calls.slice(calls.findIndex(({ call }) => call === 'POST /users/acceptTos'));
    expect(
      afterAccept.filter(({ call, document }) => call === 'GET /authentication/refreshToken' && document === '/tos'),
    ).toHaveLength(1);
    expect((await driver.decodedToken())?.acceptedToS).toBe('ACCEPTED');
  });

  test('S7: Signing out in one app signs out both, in every tab', async ({ page }) => {
    const ada = await arrangeAdmin('bo-s7@sudosos.test');
    const backoffice = new BackofficeDriver(page);
    await signInOnBackoffice(backoffice, ada.credentials.email, ada.credentials.password);
    await expect(backoffice.noSectionsYet()).toBeVisible();

    const walletPage = await page.context().newPage();
    const wallet = new BackofficeDriver(walletPage);
    await wallet.open('/');
    await expect(wallet.accountMenu()).toHaveAccessibleName('Signed in as Ada Admin');

    await backoffice.signOut();
    await expect(backoffice.heading('Sign in to the backoffice')).toBeVisible();
    await expect(wallet.heading('Sign in to SudoSOS')).toBeVisible();

    await backoffice.loginLocally(ada.credentials.email, ada.credentials.password);
    await expect(backoffice.noSectionsYet()).toBeVisible();
    await expect(wallet.accountMenu()).toHaveAccessibleName('Signed in as Ada Admin');

    await wallet.signOut();
    await expect(wallet.heading('Sign in to SudoSOS')).toBeVisible();
    await expect(backoffice.heading('Sign in to the backoffice')).toBeVisible();
    expect(await backoffice.storedToken()).toBeNull();
  });

  test('S8: "Go to Wallet" opens the wallet signed in', async ({ page }) => {
    const ada = await arrangeAdmin('bo-s8@sudosos.test');
    const driver = new BackofficeDriver(page);
    await signInOnBackoffice(driver, ada.credentials.email, ada.credentials.password);
    await expect(driver.noSectionsYet()).toBeVisible();
    const token = await driver.storedToken();
    const calls = apiCalls(page);

    const refresh = page.waitForResponse((res) => res.url().endsWith('/api/v1/authentication/refreshToken'));
    await driver.walletLink().click();
    expect((await refresh).status()).toBe(200);
    await expect(driver.accountMenu()).toHaveAccessibleName('Signed in as Ada Admin');
    expect(driver.pathname()).toBe('/');
    expect(calls.map(({ call }) => call)).not.toContain('POST /authentication/local');
    expect(decodeJwt((await driver.storedToken()) ?? '').user?.id).toBe(decodeJwt(token ?? '').user?.id);
  });

  test('S9: A GEWIS member signs in with GEWIS Web from the backoffice', async ({ page }) => {
    const secret = process.env.GEWISWEB_JWT_SECRET;
    test.skip(!secret, 'pnpm verify sets GEWISWEB_JWT_SECRET');
    const driver = new BackofficeDriver(page);
    const captured: { loginUrl?: URL } = {};
    await page.route('https://gewis.nl/**', async (route) => {
      captured.loginUrl = new URL(route.request().url());
      await route.fulfill({ status: 200, contentType: 'text/html', body: '<title>GEWIS</title>' });
    });

    await driver.open('/backoffice/login');
    await driver.button('Sign in with GEWIS').click();
    await expect.poll(() => captured.loginUrl?.pathname).toBe(`/user/token/${process.env.GEWISWEB_PUBLIC_TOKEN}`);
    const nonce = captured.loginUrl?.searchParams.get('nonce') ?? '';

    const memberId = randomInt(900_000, 999_999);
    const email = `bo-s9-${memberId}@gewis.test`;
    const now = Math.floor(Date.now() / 1000);
    const token = signGewiswebToken(
      {
        iss: 'https://gewis.nl',
        sub: String(memberId),
        email,
        given_name: 'Eva',
        family_name: 'Member',
        is_18_plus: true,
        nonce,
        iat: now,
        exp: now + 300,
      },
      secret ?? '',
    );

    await driver.open(`/auth/gewisweb/callback#token=${token}`);
    await expect(driver.heading('Terms of Service')).toBeVisible();
    expect(driver.pathname()).toBe('/tos');
    expect(driver.nextParam()).toBe('/backoffice/');

    await expect(driver.button('Accept and continue')).toBeEnabled();
    await driver.submitAndWait('Accept and continue', 'POST', '/users/acceptTos');
    await expect(driver.noSectionsYet()).toBeVisible();
    expect(driver.pathname()).toBe('/backoffice/');
    await expect(driver.accountMenu()).toHaveAccessibleName('Signed in as Eva Member');
  });

  test('S10: A failed session check shows a retry, not "no access"', async ({ page }) => {
    const ada = await arrangeAdmin('bo-s10@sudosos.test');
    const driver = new BackofficeDriver(page);
    await signInOnBackoffice(driver, ada.credentials.email, ada.credentials.password);
    await expect(driver.noSectionsYet()).toBeVisible();

    const outcomes: string[] = [];
    let failRefresh = true;
    await page.route('**/api/v1/authentication/refreshToken', async (route) => {
      if (failRefresh) {
        outcomes.push('aborted');
        await route.abort('internetdisconnected');
        return;
      }
      const response = await route.fetch();
      outcomes.push(String(response.status()));
      await route.fulfill({ response });
    });

    await page.reload();
    await expect(driver.region("We couldn't check your access")).toBeVisible({ timeout: 15_000 });
    await expect(driver.region('You have no access to the backoffice')).toHaveCount(0);
    await new AppShellDriver(page).saveProofScreenshot('backoffice-shell-s10-unknown.png');

    failRefresh = false;
    await driver.button('Try again').click();
    await expect(driver.noSectionsYet()).toBeVisible();
    expect(outcomes.length).toBeGreaterThan(1);
    expect(outcomes.slice(0, -1).every((outcome) => outcome === 'aborted')).toBe(true);
    expect(outcomes.at(-1)).toBe('200');
  });
});
