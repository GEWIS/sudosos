import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { BackofficeDriver } from '../../drivers/backoffice-driver';
import { decodeJwt, WalletSessionDriver } from '../../drivers/session-drivers';
import {
  getVerifyEnv,
  loginLocalViaApi,
  mintPosLesserToken,
  scenario,
} from '../../fixtures/scenario';

const SHELL_BOOT_ALLOW_LIST = [
  /^GET \/ping$/,
  /^GET \/authentication\/refresh-token$/,
];

const PRE_TOS_ALLOW_LIST = [
  /^GET \/ping$/,
  /^GET \/terms-of-service\/latest$/,
  /^POST \/users\/accept-tos$/,
  /^GET \/users\/\d+\/tos$/,
  /^GET \/authentication\/refresh-token$/,
];

const TREASURER_EMAIL = 'treasurer+wallet@example.test';

function signGewiswebToken(claims: Record<string, unknown>, secret: string): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ alg: 'HS512', typ: 'JWT' })}.${encode(claims)}`;
  return `${unsigned}.${createHmac('sha512', secret).update(unsigned).digest('base64url')}`;
}

function isAllowedRequest(request: string, allowList: readonly RegExp[]): boolean {
  return allowList.some((pattern) => pattern.test(request));
}

test.describe('backoffice/shell', () => {
  let maintenanceActive = false;

  async function setMaintenance(enabled: boolean): Promise<void> {
    await scenario.setMaintenance(enabled);
    maintenanceActive = enabled;
  }

  test.beforeAll(async () => {
    await scenario.reset();
  });

  test.afterEach(async () => {
    if (maintenanceActive) {
      await setMaintenance(false);
    }
  });

  test('S1: A signed-in admin opens the back office from the wallet and returns to the wallet', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const admin = await scenario.arrangeUser({
      email: 'bo-s1-admin@sudosos.test',
      firstName: 'Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const wallet = new WalletSessionDriver(page);
    const backoffice = new BackofficeDriver(page);

    await wallet.open('/login');
    expect((await wallet.loginLocally(admin.credentials.email, admin.credentials.password)).status()).toBe(200);
    await expect(wallet.heading('Your balance')).toBeVisible();

    const walletToken = await wallet.storedToken();
    expect(walletToken).not.toBeNull();

    await wallet.accountMenu().click();
    await expect(wallet.menuItem('Back office')).toBeVisible();

    const bootTraffic = backoffice.recordApiTraffic();
    await wallet.menuItem('Back office').click();

    await expect(backoffice.heading('Backoffice', { level: 1 })).toBeVisible();
    expect(backoffice.pathname()).toMatch(/^\/backoffice\/?$/);
    await expect(backoffice.banner()).toBeVisible();
    await expect(backoffice.accountMenu()).toHaveAccessibleName('Signed in as Ada Admin');
    await expect(backoffice.sidebarNav()).toBeVisible();
    await expect(
      backoffice.sidebarNav().getByRole('link', { name: 'Overview', exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(
      backoffice.sidebarNav().getByRole('link', { name: 'Users', exact: true }),
    ).toBeVisible();
    await expect(
      backoffice.sidebar().getByRole('link', { name: 'Go to Wallet', exact: true }),
    ).toBeVisible();
    await expect(backoffice.heading('People & Access', { level: 2 })).toBeVisible();
    await expect(
      backoffice.main().getByRole('link', { name: 'Users', exact: true }),
    ).toBeVisible();
    await expect(
      backoffice.sidebarNav().getByRole('link', { name: 'Banners', exact: true }),
    ).toBeVisible();
    await expect(
      backoffice.main().getByRole('link', { name: 'Banners', exact: true }),
    ).toBeVisible();
    await expect(backoffice.emptyCard()).toHaveCount(0);
    bootTraffic.stop();

    const backofficeRefreshes = bootTraffic.requests.filter(
      (request) => request === 'GET /authentication/refresh-token',
    );
    expect(backofficeRefreshes).toHaveLength(1);
    const refreshHeader = bootTraffic.headers.find(
      (entry) => entry.path === '/authentication/refresh-token',
    );
    expect(refreshHeader?.authorization).toBe(`Bearer ${walletToken}`);
    expect(
      bootTraffic.requests.filter((request) => !isAllowedRequest(request, SHELL_BOOT_ALLOW_LIST)),
    ).toEqual([]);
    expect((await backoffice.decodedToken())?.user?.id).toBe(admin.user.id);

    await backoffice.saveProofScreenshot('backoffice-shell-s1-en-light.png');

    await backoffice.setColorMode('dark');
    await backoffice.saveProofScreenshot('backoffice-shell-s1-en-dark.png');

    await backoffice.switchLanguage('Nederlands');
    await expect(
      backoffice.sidebarNav().getByRole('link', { name: 'Overzicht', exact: true }),
    ).toBeVisible();
    await expect(
      backoffice.sidebarNav().getByRole('link', { name: 'Gebruikers', exact: true }),
    ).toBeVisible();
    await expect(backoffice.heading('Mensen & toegang', { level: 2 })).toBeVisible();
    await expect(
      backoffice.main().getByRole('link', { name: 'Gebruikers', exact: true }),
    ).toBeVisible();
    await expect(backoffice.menu()).toHaveCount(0);
    await backoffice.saveProofScreenshot('backoffice-shell-s1-nl-dark.png');

    await backoffice.setColorMode('light');
    await backoffice.saveProofScreenshot('backoffice-shell-s1-nl-light.png');

    await backoffice.switchLanguage('English');
    await expect(
      backoffice.sidebarNav().getByRole('link', { name: 'Overview', exact: true }),
    ).toBeVisible();
    await expect(
      backoffice.sidebarNav().getByRole('link', { name: 'Users', exact: true }),
    ).toBeVisible();
    await expect(backoffice.menu()).toHaveCount(0);

    const returnTraffic = backoffice.recordApiTraffic();
    await backoffice.sidebar().getByRole('link', { name: 'Go to Wallet', exact: true }).click();
    await expect(wallet.heading('Your balance')).toBeVisible();
    expect(backoffice.pathname()).toBe('/');
    await expect(wallet.signedInAs('Ada Admin')).toBeVisible();
    returnTraffic.stop();

    expect(
      returnTraffic.requests.filter((request) => request === 'GET /authentication/refresh-token'),
    ).toHaveLength(1);
  });

  test('S2: An ordinary member has no back office entry and sees a no-access screen on /backoffice', async ({
    page,
  }) => {
    const user = await scenario.arrangeUser({
      email: 'bo-s2-user@sudosos.test',
      firstName: 'Owen',
      lastName: 'Ordinary',
      type: 'LOCAL_USER',
    });
    const wallet = new WalletSessionDriver(page);
    const backoffice = new BackofficeDriver(page);

    await wallet.open('/login');
    expect((await wallet.loginLocally(user.credentials.email, user.credentials.password)).status()).toBe(200);
    await expect(wallet.heading('Your balance')).toBeVisible();

    await wallet.accountMenu().click();
    await expect(wallet.menuItem('Sign out')).toBeVisible();
    await expect(wallet.menuItem('Back office')).toHaveCount(0);

    const traffic = backoffice.recordApiTraffic();
    await backoffice.open('/backoffice');

    await expect(backoffice.heading('No backoffice access', { level: 1 })).toBeVisible();
    await expect(backoffice.main().getByRole('link', { name: 'Go to Wallet', exact: true })).toBeVisible();
    await expect(backoffice.main().getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
    await expect(backoffice.sidebarNav()).toHaveCount(0);
    await expect(backoffice.openNavButton()).toHaveCount(0);
    traffic.stop();

    expect(
      traffic.requests.filter((request) => !isAllowedRequest(request, SHELL_BOOT_ALLOW_LIST)),
    ).toEqual([]);
    expect(traffic.responses.filter((response) => response.status === 403)).toEqual([]);

    await backoffice.main().getByRole('link', { name: 'Go to Wallet', exact: true }).click();
    await expect(wallet.heading('Your balance')).toBeVisible();
    expect(backoffice.pathname()).toBe('/');
    await expect(wallet.signedInAs('Owen Ordinary')).toBeVisible();
  });

  test('S3: A committee member sees back office access and only their active organs', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const seller = await scenario.arrangeUser({
      email: 'bo-s3-seller@sudosos.test',
      firstName: 'Sanne',
      lastName: 'Seller',
      type: 'MEMBER',
    });
    await scenario.arrangeOrganMember({ email: seller.user.email, organName: 'BAC' });
    await scenario.arrangeOrganMember({
      email: seller.user.email,
      organName: 'OldComm',
      deletedOrgan: true,
    });
    const wallet = new WalletSessionDriver(page);
    const backoffice = new BackofficeDriver(page);

    await wallet.signInMock(seller.user.id);
    await expect(wallet.heading('Your balance')).toBeVisible();

    await wallet.accountMenu().click();
    await expect(wallet.menuItem('Back office')).toBeVisible();

    const traffic = backoffice.recordApiTraffic();
    const refreshResponsePromise = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname.endsWith('/authentication/refresh-token') &&
        res.request().method() === 'GET' &&
        res.status() === 200,
    );
    await wallet.menuItem('Back office').click();

    const refreshResponse = await refreshResponsePromise;
    const refreshPayload = (await refreshResponse.json()) as {
      organs?: Array<{ firstName?: string; deleted?: boolean }>;
    };
    expect(refreshPayload.organs).toEqual([
      expect.objectContaining({ firstName: 'BAC', deleted: false }),
    ]);

    await expect(backoffice.heading('Backoffice', { level: 1 })).toBeVisible();
    await expect(backoffice.sidebarNav()).toBeVisible();
    await expect(
      backoffice.sidebarNav().getByRole('link', { name: 'Users', exact: true }),
    ).toBeVisible();
    await expect(backoffice.heading('Active organs', { level: 2 })).toBeVisible();
    await expect(backoffice.main().getByText('BAC', { exact: true })).toBeVisible();
    await expect(backoffice.main().getByText('OldComm', { exact: true })).toHaveCount(0);
    await expect(backoffice.heading('People & Access', { level: 2 })).toBeVisible();
    await expect(
      backoffice.main().getByRole('link', { name: 'Users', exact: true }),
    ).toBeVisible();
    await expect(backoffice.emptyCard()).toHaveCount(0);
    traffic.stop();

    expect(
      traffic.requests.filter((request) => !isAllowedRequest(request, SHELL_BOOT_ALLOW_LIST)),
    ).toEqual([]);
    expect(
      traffic.responses.filter((response) => response.status === 404 || response.status === 403),
    ).toEqual([]);

    await backoffice.saveProofScreenshot('backoffice-shell-s3-organ-seller.png');
  });

  test('S4: A user with a narrow custom role enters /backoffice cleanly', async ({ page }) => {
    const narrow = await scenario.arrangeUser({
      email: 'bo-s4-custom@sudosos.test',
      firstName: 'Nora',
      lastName: 'Narrow',
      type: 'LOCAL_USER',
    });
    const customRole = await scenario.arrangeCustomRole({
      email: narrow.user.email,
      roleName: 'Backoffice Invoice Viewer',
      permissions: ['get:all:Invoice:*'],
    });
    expect(customRole.permissionsCount).toBe(1);

    const wallet = new WalletSessionDriver(page);
    const backoffice = new BackofficeDriver(page);

    await wallet.open('/login');
    expect((await wallet.loginLocally(narrow.credentials.email, narrow.credentials.password)).status()).toBe(200);
    await expect(wallet.heading('Your balance')).toBeVisible();

    await wallet.accountMenu().click();
    await expect(wallet.menuItem('Back office')).toBeVisible();

    const traffic = backoffice.recordApiTraffic();
    await wallet.menuItem('Back office').click();

    await expect(backoffice.heading('Backoffice', { level: 1 })).toBeVisible();
    await expect(backoffice.sidebarNav()).toBeVisible();
    await expect(
      backoffice.sidebarNav().getByRole('link', { name: 'Users', exact: true }),
    ).toHaveCount(0);
    await expect(
      backoffice.sidebarNav().getByRole('link', { name: 'Invoices', exact: true }),
    ).toBeVisible();
    await expect(backoffice.heading('No backoffice access', { level: 1 })).toHaveCount(0);
    await expect(backoffice.alert()).toHaveCount(0);
    traffic.stop();

    expect(
      traffic.requests.filter((request) => !isAllowedRequest(request, SHELL_BOOT_ALLOW_LIST)),
    ).toEqual([]);
    expect(traffic.responses.filter((response) => response.status === 403)).toEqual([]);
  });

  test('S5: A signed-out GEWIS admin signs in from /backoffice/login via GEWIS Web SSO and LDAP errors stay contained', async ({
    page,
  }) => {
    const secret = process.env.GEWISWEB_JWT_SECRET;
    test.skip(!secret, 'pnpm verify sets GEWISWEB_JWT_SECRET');

    const gewisAdmin = await scenario.arrangeUser({
      email: 'bo-s5-gewis-admin@sudosos.test',
      firstName: 'Gerrit',
      lastName: 'Admin',
      type: 'MEMBER',
    });
    await scenario.profileMember({ email: gewisAdmin.user.email, memberId: 7701 });
    await scenario.arrangeCustomRole({ email: gewisAdmin.user.email, roleName: 'Super admin' });

    const backoffice = new BackofficeDriver(page);
    const wallet = new WalletSessionDriver(page);
    const captured: { loginUrl?: URL } = {};
    const readLoginUrl = () => captured.loginUrl;
    await page.route('https://gewis.nl/**', async (route) => {
      captured.loginUrl = new URL(route.request().url());
      await route.fulfill({ status: 200, contentType: 'text/html', body: '<title>GEWIS</title>' });
    });

    await backoffice.open('/backoffice/?ref=1');
    await expect(backoffice.heading('Sign in to Backoffice', { level: 1 })).toBeVisible();
    expect(backoffice.pathname()).toBe('/backoffice/login');
    expect(backoffice.search()).toBe('?next=%2Fbackoffice%2F%3Fref%3D1');

    await expect(backoffice.field('Email')).toHaveCount(0);
    await expect(backoffice.button('Local account')).toHaveCount(0);
    await expect(backoffice.link(/Forgot/i)).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 800 });
    await backoffice.saveProofScreenshot('backoffice-shell-s5-login.png');

    const ldapResponse = await backoffice.signInWithGewisLdap('invalid-user', 'wrong-password');
    expect(ldapResponse.status()).toBe(503);
    await expect(backoffice.alert()).toBeVisible();
    expect(backoffice.pathname()).toBe('/backoffice/login');
    expect(backoffice.search()).toBe('?next=%2Fbackoffice%2F%3Fref%3D1');
    expect(await backoffice.storedToken()).toBeNull();

    await backoffice.button('Sign in with GEWIS').click();
    await expect
      .poll(() => readLoginUrl()?.pathname)
      .toBe(`/user/token/${process.env.GEWISWEB_PUBLIC_TOKEN}`);
    const nonce = readLoginUrl()?.searchParams.get('nonce') ?? '';
    expect(nonce.length).toBeGreaterThan(20);

    const now = Math.floor(Date.now() / 1000);
    const validToken = signGewiswebToken(
      {
        iss: 'https://gewis.nl',
        sub: '7701',
        email: gewisAdmin.user.email,
        given_name: 'Gerrit',
        family_name: 'Admin',
        is_18_plus: true,
        nonce,
        iat: now,
        exp: now + 300,
      },
      secret ?? '',
    );

    const exchangePromise = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname.endsWith('/authentication/gewisweb') &&
        res.request().method() === 'POST',
    );
    await wallet.open(`/auth/gewisweb/callback#token=${validToken}`);
    expect((await exchangePromise).status()).toBe(200);

    await expect(backoffice.heading('Backoffice', { level: 1 })).toBeVisible();
    expect(backoffice.pathname() + backoffice.search()).toBe('/backoffice/?ref=1');
    expect(page.url()).not.toContain(validToken);
    expect(backoffice.hash()).toBe('');
    await expect(backoffice.accountMenu()).toHaveAccessibleName('Signed in as Gerrit Admin');
    expect(await page.evaluate(() => sessionStorage.getItem('sudosos_gewisweb_login'))).toBeNull();
    expect((await backoffice.decodedToken())?.user?.id).toBe(gewisAdmin.user.id);

    await backoffice.signOut();
    await expect(backoffice.heading('Sign in to Backoffice', { level: 1 })).toBeVisible();
    expect(await backoffice.storedToken()).toBeNull();

    captured.loginUrl = undefined;
    await backoffice.button('Sign in with GEWIS').click();
    await expect
      .poll(() => readLoginUrl()?.pathname)
      .toBe(`/user/token/${process.env.GEWISWEB_PUBLIC_TOKEN}`);
    const failedNonce = readLoginUrl()?.searchParams.get('nonce') ?? '';
    expect(failedNonce.length).toBeGreaterThan(20);

    const badToken = signGewiswebToken(
      {
        iss: 'https://gewis.nl',
        sub: '7701',
        email: gewisAdmin.user.email,
        given_name: 'Gerrit',
        family_name: 'Admin',
        is_18_plus: true,
        nonce: failedNonce,
        iat: now,
        exp: now + 300,
      },
      'wrong-gewisweb-secret',
    );

    const failedExchangePromise = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname.endsWith('/authentication/gewisweb') &&
        res.request().method() === 'POST',
    );
    await wallet.open(`/auth/gewisweb/callback#token=${badToken}`);
    expect((await failedExchangePromise).status()).toBe(401);

    await expect(backoffice.alert()).toHaveText('Signing in with GEWIS failed. Please try again.');
    const backLink = backoffice.link('Back to sign-in');
    await expect(backLink).toHaveAttribute('href', '/backoffice/login');
    await backLink.click();
    await expect(backoffice.heading('Sign in to Backoffice', { level: 1 })).toBeVisible();
    expect(backoffice.pathname()).toBe('/backoffice/login');
  });

  test('S6: A user with only a zero-permission DB role gets no back office access', async ({
    page,
  }) => {
    const user = await scenario.arrangeUser({
      email: 'bo-s6-zeroperm@sudosos.test',
      firstName: 'Zoe',
      lastName: 'Zero',
      type: 'LOCAL_USER',
    });
    const assigned = await scenario.arrangeCustomRole({
      email: user.user.email,
      roleName: 'SudoSOS - BACFeut',
    });
    expect(assigned.permissionsCount).toBe(0);

    const wallet = new WalletSessionDriver(page);
    const backoffice = new BackofficeDriver(page);

    await wallet.open('/login');
    expect((await wallet.loginLocally(user.credentials.email, user.credentials.password)).status()).toBe(200);
    await expect(wallet.heading('Your balance')).toBeVisible();

    await wallet.accountMenu().click();
    await expect(wallet.menuItem('Sign out')).toBeVisible();
    await expect(wallet.menuItem('Back office')).toHaveCount(0);

    await backoffice.open('/backoffice');
    await expect(backoffice.heading('No backoffice access', { level: 1 })).toBeVisible();
    await expect(backoffice.sidebarNav()).toHaveCount(0);
  });

  test('S7: During maintenance, /backoffice/login switches to GEWIS LDAP only, refuses non-override accounts, and lets override admins through', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const regular = await scenario.arrangeUser({
      email: 'bo-s7-regular@sudosos.test',
      firstName: 'Reg',
      lastName: 'Regular',
      type: 'LOCAL_USER',
    });
    const admin = await scenario.arrangeUser({
      email: 'bo-s7-admin@sudosos.test',
      firstName: 'Mina',
      lastName: 'Maint',
      type: 'LOCAL_ADMIN',
    });

    const regularAuth = await loginLocalViaApi(
      regular.credentials.email,
      regular.credentials.password,
    );
    expect(decodeJwt(regularAuth.token).overrideMaintenance).toBe(false);

    const backoffice = new BackofficeDriver(page);
    const wallet = new WalletSessionDriver(page);

    await setMaintenance(true);
    try {
      const pingRes = await fetch(`${getVerifyEnv().backendUrl}/ping`);
      expect(pingRes.status).toBe(200);
      expect(await pingRes.json()).toEqual({ maintenanceMode: true });

      await backoffice.open('/backoffice/login');
      await expect(backoffice.heading('Sign in to Backoffice', { level: 1 })).toBeVisible();
      await expect(backoffice.status(/SudoSOS is in maintenance/)).toBeVisible();
      await expect(backoffice.field('GEWIS account name')).toBeVisible();
      await expect(backoffice.field('Password')).toBeVisible();
      await expect(backoffice.button('Sign in')).toBeVisible();
      await expect(backoffice.button('Sign in with GEWIS')).toHaveCount(0);
      await expect(backoffice.ldapToggleButton()).toHaveCount(0);
      await expect(backoffice.field('Email')).toHaveCount(0);
      await expect(backoffice.button('Local account')).toHaveCount(0);

      await backoffice.saveProofScreenshot('backoffice-shell-s7-maintenance-login.png');

      await page.route(
        '**/api/v1/authentication/gewis/ldap',
        (route) =>
          route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(regularAuth),
          }),
        { times: 1 },
      );

      const rejectedLdap = await backoffice.signInWithGewisLdap('reguser', 'secret123');
      expect(rejectedLdap.status()).toBe(200);
      await expect(backoffice.alert()).toHaveText(
        'SudoSOS is in maintenance. Your account cannot sign in until maintenance is over.',
      );
      expect(await backoffice.storedToken()).toBeNull();
      expect(backoffice.pathname()).toBe('/backoffice/login');

      const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
      expect(decodeJwt(adminAuth.token).overrideMaintenance).toBe(true);
      await backoffice.storeToken(adminAuth.token);

      const refreshPromise = page.waitForResponse(
        (res) =>
          new URL(res.url()).pathname.endsWith('/authentication/refresh-token') &&
          res.request().method() === 'GET',
      );
      await backoffice.open('/backoffice');
      expect((await refreshPromise).status()).toBe(200);

      await expect(backoffice.heading('Backoffice', { level: 1 })).toBeVisible();
      await expect(backoffice.sidebarNav()).toBeVisible();
      await expect(backoffice.status(/SudoSOS is in maintenance/)).toBeVisible();
      await expect(backoffice.accountMenu()).toHaveAccessibleName('Signed in as Mina Maint');

      await backoffice.saveProofScreenshot('backoffice-shell-s7-maintenance-override.png');

      await backoffice.sidebar().getByRole('link', { name: 'Go to Wallet', exact: true }).click();
      await expect(wallet.heading('Your balance')).toBeVisible();
      expect(backoffice.pathname()).toBe('/');
      await expect(wallet.status(/SudoSOS is in maintenance/)).toBeVisible();
    } finally {
      await setMaintenance(false);
    }
  });

  test('S8: A pre-ToS admin is locked to /backoffice/tos until accepting and refreshing, and blocked cleanly in maintenance', async ({
    page,
  }) => {
    const admin1 = await scenario.arrangeUser({
      email: 'bo-s8-tos-admin@sudosos.test',
      firstName: 'Tessa',
      lastName: 'Terms',
      type: 'LOCAL_ADMIN',
      skipTos: true,
    });
    const admin2 = await scenario.arrangeUser({
      email: 'bo-s8-maint-tos-admin@sudosos.test',
      firstName: 'Timo',
      lastName: 'MaintTos',
      type: 'LOCAL_ADMIN',
      skipTos: true,
    });

    const backoffice = new BackofficeDriver(page);
    const wallet = new WalletSessionDriver(page);

    const preTosAuth1 = await loginLocalViaApi(
      admin1.credentials.email,
      admin1.credentials.password,
    );
    expect(decodeJwt(preTosAuth1.token).acceptedToS).toBe('NOT_ACCEPTED');

    await backoffice.open('/backoffice/login');
    await backoffice.storeToken(preTosAuth1.token);

    const tosTraffic = backoffice.recordApiTraffic();
    await backoffice.open('/backoffice');

    await expect(backoffice.heading('Terms of Service', { level: 1 })).toBeVisible();
    expect(backoffice.pathname()).toBe('/backoffice/tos');
    await expect(backoffice.sidebarNav()).toHaveCount(0);
    await expect(backoffice.heading('1 Definitions')).toBeVisible();
    await expect(backoffice.button('Accept and continue')).toBeEnabled();

    await backoffice.open('/backoffice');
    await expect(backoffice.heading('Terms of Service', { level: 1 })).toBeVisible();
    expect(backoffice.pathname()).toBe('/backoffice/tos');
    await expect(backoffice.button('Accept and continue')).toBeEnabled();

    const acceptPromise = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname.endsWith('/users/accept-tos') &&
        res.request().method() === 'POST',
    );
    const refreshPromise = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname.endsWith('/authentication/refresh-token') &&
        res.request().method() === 'GET',
    );
    await backoffice.button('Accept and continue').click();

    expect((await acceptPromise).status()).toBe(204);
    expect((await refreshPromise).status()).toBe(200);
    await expect(backoffice.heading('Backoffice', { level: 1 })).toBeVisible();
    expect(backoffice.pathname()).toMatch(/^\/backoffice\/?$/);
    await expect(backoffice.sidebarNav()).toBeVisible();
    tosTraffic.stop();

    expect(
      tosTraffic.requests.filter((request) => !isAllowedRequest(request, PRE_TOS_ALLOW_LIST)),
    ).toEqual([]);
    const acceptIndex = tosTraffic.requests.indexOf('POST /users/accept-tos');
    expect(acceptIndex).toBeGreaterThanOrEqual(0);
    expect(
      tosTraffic.requests
        .slice(acceptIndex)
        .filter((request) => request === 'GET /authentication/refresh-token'),
    ).toHaveLength(1);
    expect((await backoffice.decodedToken())?.acceptedToS).toBe('ACCEPTED');
    expect((await scenario.inspectUser(admin1.user.email)).user.tosStatus).toBe('ACCEPTED');

    const preTosAuth2 = await loginLocalViaApi(
      admin2.credentials.email,
      admin2.credentials.password,
    );
    expect(decodeJwt(preTosAuth2.token).acceptedToS).toBe('NOT_ACCEPTED');
    await backoffice.storeToken(preTosAuth2.token);

    await setMaintenance(true);
    try {
      const maintTraffic = backoffice.recordApiTraffic();

      await backoffice.open('/backoffice/tos');
      await expect(backoffice.status(/SudoSOS is in maintenance/)).toBeVisible();
      await expect(backoffice.button('Accept and continue')).toHaveCount(0);
      await expect(backoffice.alert()).toHaveCount(0);
      await backoffice.openAccountMenu();
      await expect(backoffice.menuItem('Sign out')).toBeVisible();
      await page.keyboard.press('Escape');

      await wallet.open('/tos');
      await expect(wallet.status(/SudoSOS is in maintenance/)).toBeVisible();
      await expect(wallet.button('Accept and continue')).toHaveCount(0);
      await expect(wallet.errorAlert()).toHaveCount(0);
      await wallet.accountMenu().click();
      await expect(wallet.menuItem('Sign out')).toBeVisible();

      maintTraffic.stop();
      expect(
        maintTraffic.requests.filter((request) => request.includes('/terms-of-service/latest')),
      ).toEqual([]);

      await wallet.menuItem('Sign out').click();
      await expect(wallet.status(/SudoSOS is in maintenance/)).toBeVisible();
      expect(await wallet.storedToken()).toBeNull();
    } finally {
      await setMaintenance(false);
    }
  });

  test('S9: An inactive member admin keeps access, while a lesser POS token (even pre-ToS) is refused', async ({
    page,
  }) => {
    const inactiveAdmin = await scenario.arrangeUser({
      email: 'bo-s9-inactive-admin@sudosos.test',
      firstName: 'Ina',
      lastName: 'Admin',
      type: 'MEMBER',
      inactive: true,
    });
    expect(inactiveAdmin.user.active).toBe(false);
    await scenario.arrangeCustomRole({
      email: inactiveAdmin.user.email,
      roleName: 'Super admin',
    });

    const lesserAdmin = await scenario.arrangeUser({
      email: 'bo-s9-lesser-admin@sudosos.test',
      firstName: 'Leo',
      lastName: 'Lesser',
      type: 'MEMBER',
      pin: '2468',
      skipTos: true,
    });
    await scenario.arrangeCustomRole({
      email: lesserAdmin.user.email,
      roleName: 'Super admin',
    });
    const posFixture = await scenario.arrangePosLesserToken({
      email: lesserAdmin.user.email,
      pin: '2468',
      posName: 'S9 Shell Till',
    });

    const wallet = new WalletSessionDriver(page);
    const backoffice = new BackofficeDriver(page);

    await wallet.signInMock(inactiveAdmin.user.id);
    await expect(wallet.heading('Your balance')).toBeVisible();

    await wallet.accountMenu().click();
    await expect(wallet.menuItem('Back office')).toBeVisible();
    await wallet.menuItem('Back office').click();

    await expect(backoffice.heading('Backoffice', { level: 1 })).toBeVisible();
    await expect(backoffice.sidebarNav()).toBeVisible();
    await expect(backoffice.accountMenu()).toHaveAccessibleName('Signed in as Ina Admin');
    expect((await scenario.inspectUser(inactiveAdmin.user.email)).user.active).toBe(false);

    const lesserAuth = await mintPosLesserToken({
      posUserId: posFixture.posUserId,
      apiKey: posFixture.apiKey,
      userId: posFixture.userId,
      posId: posFixture.posId,
      pin: posFixture.pin,
    });
    const lesserClaims = decodeJwt(lesserAuth.token);
    expect(lesserClaims.posId).toBe(posFixture.posId);
    expect(lesserClaims.acceptedToS).toBe('NOT_ACCEPTED');

    await backoffice.storeToken(lesserAuth.token);

    const traffic = backoffice.recordApiTraffic();
    await backoffice.open('/backoffice');

    await expect(backoffice.heading('No backoffice access', { level: 1 })).toBeVisible();
    expect(backoffice.pathname()).toMatch(/^\/backoffice\/?$/);
    await expect(backoffice.heading('Terms of Service', { level: 1 })).toHaveCount(0);
    await expect(backoffice.sidebarNav()).toHaveCount(0);
    traffic.stop();

    expect(traffic.responses.filter((response) => response.status === 403)).toEqual([]);
  });

  test('S10: Narrow viewports fold the sidebar into an accessible drawer across tablet and phone, and footer trial links match configuration', async ({
    page,
  }) => {
    const admin = await scenario.arrangeUser({
      email: 'bo-s10-responsive@sudosos.test',
      firstName: 'Ria',
      lastName: 'Responsive',
      type: 'LOCAL_ADMIN',
    });
    const auth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    const backoffice = new BackofficeDriver(page);

    await page.setViewportSize({ width: 1280, height: 800 });
    await backoffice.open('/backoffice/login');
    await backoffice.storeToken(auth.token);
    await backoffice.open('/backoffice');

    await expect(backoffice.heading('Backoffice', { level: 1 })).toBeVisible();
    await expect(backoffice.sidebarNav()).toBeVisible();
    await expect(backoffice.openNavButton()).toBeHidden();
    expect(await backoffice.hasHorizontalOverflow()).toBe(false);

    await expect(
      backoffice.footerNav().getByRole('button', { name: 'Return to classic SudoSOS', exact: true }),
    ).toBeVisible();
    await backoffice.footerNav().getByRole('button', { name: 'Contact', exact: true }).click();
    const contactDialog = backoffice.dialog('Contact');
    await expect(contactDialog).toBeVisible();
    await expect(
      contactDialog.getByRole('link', { name: TREASURER_EMAIL, exact: true }),
    ).toHaveAttribute('href', `mailto:${TREASURER_EMAIL}`);
    await contactDialog.getByRole('button', { name: 'Ok', exact: true }).click();
    await expect(contactDialog).toHaveCount(0);

    await page.setViewportSize({ width: 768, height: 900 });
    await expect(backoffice.sidebarNav()).toHaveCount(0);
    await expect(backoffice.openNavButton()).toBeVisible();
    expect(await backoffice.hasHorizontalOverflow()).toBe(false);

    await backoffice.openMobileDrawer();
    const drawer = backoffice.drawerDialog();
    await expect(drawer.getByRole('link', { name: 'Overview', exact: true })).toBeVisible();
    await expect(drawer.getByRole('link', { name: 'Users', exact: true })).toBeVisible();
    await expect(drawer.getByRole('link', { name: 'Go to Wallet', exact: true })).toBeVisible();
    await backoffice.saveProofScreenshot('backoffice-shell-s10-tablet-drawer.png');

    await backoffice.closeMobileDrawer('escape');
    await expect(backoffice.openNavButton()).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(backoffice.drawerDialog()).toBeVisible();
    await backoffice.closeMobileDrawer('button');
    await expect(backoffice.openNavButton()).toBeFocused();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(backoffice.sidebarNav()).toHaveCount(0);
    await expect(backoffice.openNavButton()).toBeVisible();
    expect(await backoffice.hasHorizontalOverflow()).toBe(false);

    await backoffice.switchLanguage('Nederlands');
    await expect(backoffice.openNavButton()).toHaveAccessibleName('Navigatie openen');
    await expect(backoffice.menu()).toHaveCount(0);

    await backoffice.setColorMode('dark');
    await expect(backoffice.menu()).toHaveCount(0);
    expect(await backoffice.hasHorizontalOverflow()).toBe(false);

    await expect(
      backoffice
        .footerNav()
        .getByRole('button', { name: 'Terug naar het vertrouwde SudoSOS', exact: true }),
    ).toBeVisible();

    await backoffice.openMobileDrawer();
    await expect(
      backoffice.drawerDialog().getByRole('link', { name: 'Overzicht', exact: true }),
    ).toBeVisible();
    await expect(
      backoffice.drawerDialog().getByRole('link', { name: 'Gebruikers', exact: true }),
    ).toBeVisible();
    await expect(
      backoffice.drawerDialog().getByRole('link', { name: 'Naar Wallet', exact: true }),
    ).toBeVisible();
    await backoffice.closeMobileDrawer('button');
    await expect(backoffice.openNavButton()).toBeFocused();

    await backoffice.saveProofScreenshot('backoffice-shell-s10-phone.png');

    await backoffice.signOut();
    await expect(backoffice.heading('Inloggen bij Backoffice', { level: 1 })).toBeVisible();
    await expect(
      backoffice
        .footerNav()
        .getByRole('link', { name: 'Terug naar het vertrouwde SudoSOS', exact: true }),
    ).toHaveAttribute('href', '/disable-beta');
  });

  test('S11: Cross-tab sign-out, account switch, and role change keep /backoffice and / synchronized', async ({
    page,
  }) => {
    const admin = await scenario.arrangeUser({
      email: 'bo-s11-admin@sudosos.test',
      firstName: 'Alice',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const user = await scenario.arrangeUser({
      email: 'bo-s11-user@sudosos.test',
      firstName: 'Bob',
      lastName: 'Basic',
      type: 'LOCAL_USER',
    });

    const backofficeA = new BackofficeDriver(page);
    const pageB = await page.context().newPage();
    const walletB = new WalletSessionDriver(pageB);

    try {
      await walletB.open('/login');
      expect((await walletB.loginLocally(admin.credentials.email, admin.credentials.password)).status()).toBe(200);
      await expect(walletB.heading('Your balance')).toBeVisible();

      await backofficeA.open('/backoffice');
      await expect(backofficeA.heading('Backoffice', { level: 1 })).toBeVisible();
      await expect(backofficeA.sidebarNav()).toBeVisible();
      await expect(backofficeA.accountMenu()).toHaveAccessibleName('Signed in as Alice Admin');

      await walletB.signOut();
      await expect(walletB.heading('Sign in to SudoSOS')).toBeVisible();
      await expect(backofficeA.heading('Sign in to Backoffice', { level: 1 })).toBeVisible();
      expect(backofficeA.pathname()).toBe('/backoffice/login');
      expect(await backofficeA.storedToken()).toBeNull();

      const hydrateUser = page.waitForResponse(
        (res) =>
          new URL(res.url()).pathname.endsWith('/authentication/refresh-token') &&
          res.request().method() === 'GET' &&
          res.status() === 200,
      );
      expect((await walletB.loginLocally(user.credentials.email, user.credentials.password)).status()).toBe(200);
      await expect(walletB.heading('Your balance')).toBeVisible();
      await hydrateUser;

      await expect(backofficeA.heading('No backoffice access', { level: 1 })).toBeVisible();
      await expect(backofficeA.sidebarNav()).toHaveCount(0);
      await expect(backofficeA.accountMenu()).toHaveAccessibleName('Signed in as Bob Basic');

      await scenario.arrangeCustomRole({
        email: user.user.email,
        roleName: 'S11-Dynamic-Invoice',
        permissions: ['get:all:Invoice:*'],
      });

      const hydrateRoleChange = page.waitForResponse(
        (res) =>
          new URL(res.url()).pathname.endsWith('/authentication/refresh-token') &&
          res.request().method() === 'GET' &&
          res.status() === 200,
      );
      await pageB.reload();
      await expect(walletB.heading('Your balance')).toBeVisible();
      await hydrateRoleChange;

      await expect(backofficeA.heading('Backoffice', { level: 1 })).toBeVisible();
      await expect(backofficeA.sidebarNav()).toBeVisible();
      await expect(
        backofficeA.sidebarNav().getByRole('link', { name: 'Users', exact: true }),
      ).toHaveCount(0);
      await expect(
        backofficeA.sidebarNav().getByRole('link', { name: 'Invoices', exact: true }),
      ).toBeVisible();
      await expect(backofficeA.heading('No backoffice access', { level: 1 })).toHaveCount(0);

      await walletB.accountMenu().click();
      await expect(walletB.menuItem('Back office')).toBeVisible();
    } finally {
      await pageB.close();
    }
  });

  test('S12: A failed boot refresh shows an access-unknown recovery state and recovers on retry', async ({
    page,
  }) => {
    const admin = await scenario.arrangeUser({
      email: 'bo-s12-retry@sudosos.test',
      firstName: 'Rita',
      lastName: 'Retry',
      type: 'LOCAL_ADMIN',
    });
    const auth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    const backoffice = new BackofficeDriver(page);

    await backoffice.open('/backoffice/login');
    await backoffice.storeToken(auth.token);

    let failRefresh = true;
    let failedAttempts = 0;
    await page.route('**/api/v1/authentication/refresh-token', (route) => {
      if (failRefresh) {
        failedAttempts += 1;
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Internal server error.' }),
        });
      }
      return route.continue();
    });

    await backoffice.open('/backoffice');

    await expect(backoffice.heading('Access unknown', { level: 1 })).toBeVisible({
      timeout: 15_000,
    });
    await expect(backoffice.heading('No backoffice access', { level: 1 })).toHaveCount(0);
    await expect(backoffice.button('Try again')).toBeVisible();
    await expect(backoffice.main().getByRole('link', { name: 'Go to Wallet', exact: true })).toBeVisible();
    await expect(backoffice.main().getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
    await expect(backoffice.sidebarNav()).toHaveCount(0);
    expect(failedAttempts).toBeGreaterThanOrEqual(2);
    expect(await backoffice.storedToken()).not.toBeNull();

    failRefresh = false;
    const retryPromise = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname.endsWith('/authentication/refresh-token') &&
        res.request().method() === 'GET',
    );
    await backoffice.button('Try again').click();
    expect((await retryPromise).status()).toBe(200);

    await expect(backoffice.heading('Backoffice', { level: 1 })).toBeVisible();
    await expect(backoffice.sidebarNav()).toBeVisible();
    await expect(backoffice.heading('Access unknown', { level: 1 })).toHaveCount(0);
    await expect(backoffice.accountMenu()).toHaveAccessibleName('Signed in as Rita Retry');
  });

  test('Legacy /admin paths redirect to /backoffice and unknown wallet routes render Page not found', async ({
    page,
  }) => {
    const admin = await scenario.arrangeUser({
      email: 'bo-admin-redirect@sudosos.test',
      firstName: 'Ada',
      lastName: 'Redirect',
      type: 'LOCAL_ADMIN',
    });

    const backoffice = new BackofficeDriver(page);
    const wallet = new WalletSessionDriver(page);

    await wallet.open('/admin');
    await expect(backoffice.heading('Sign in to Backoffice', { level: 1 })).toBeVisible();
    expect(backoffice.pathname()).toBe('/backoffice/login');

    const auth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    await backoffice.storeToken(auth.token);

    await wallet.open('/admin');
    await expect(backoffice.heading('Backoffice', { level: 1 })).toBeVisible();
    expect(backoffice.pathname()).toBe('/backoffice');

    await wallet.open('/admin/users');
    await expect(backoffice.heading('Backoffice', { level: 1 })).toBeVisible();
    expect(backoffice.pathname()).toBe('/backoffice');

    await wallet.open('/does-not-exist');
    await expect(wallet.heading('Page not found')).toBeVisible();
    await page.getByRole('link', { name: 'Back to wallet', exact: true }).click();
    await expect(wallet.heading('Your balance')).toBeVisible();
    expect(backoffice.pathname()).toBe('/');
  });
});
