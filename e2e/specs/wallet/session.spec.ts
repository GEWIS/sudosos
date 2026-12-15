import { createHmac, randomInt } from 'node:crypto';
import { expect, test, type Page, type Route } from '@playwright/test';
import { AppShellDriver } from '../../drivers/app-drivers';
import { decodeJwt, getWithToken, WalletSessionDriver } from '../../drivers/session-drivers';
import { getVerifyEnv, scenario } from '../../fixtures/scenario';

/** Requests the pre-ToS shell may make. */
const PRE_TOS_ALLOW_LIST = [
  /^GET \/ping$/,
  /^GET \/terms-of-service\/latest$/,
  /^POST \/users\/acceptTos$/,
  /^GET \/users\/\d+\/tos$/,
  /^GET \/authentication\/refreshToken$/,
];

const STRONG_PASSWORD = 'NewPassw0rd!';

/** Pause one request until the test explicitly continues or fulfills it. */
async function holdRequest(page: Page, pattern: string) {
  let capture!: (route: Route) => void;
  const pending = new Promise<Route>((resolve) => {
    capture = resolve;
  });
  await page.route(pattern, capture, { times: 1 });
  return { pending };
}

function signGewiswebToken(claims: Record<string, unknown>, secret: string): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ alg: 'HS512', typ: 'JWT' })}.${encode(claims)}`;
  return `${unsigned}.${createHmac('sha512', secret).update(unsigned).digest('base64url')}`;
}

test.describe('wallet/session', () => {
  test('S1: member logs in with a local account', async ({ page }) => {
    const arranged = await scenario.arrangeUser({
      email: 's1@sudosos.test',
      firstName: 'Sam',
      lastName: 'One',
    });
    const driver = new WalletSessionDriver(page);
    const visited: string[] = [];
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname);
    });

    await driver.open('/login');
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
    await expect(driver.button('Sign in with GEWIS')).toBeVisible();
    await new AppShellDriver(page).saveProofScreenshot('session-s1-login-splash.png');
    const response = await driver.loginLocally(arranged.credentials.email, arranged.credentials.password);
    expect(response.status()).toBe(200);

    await expect(driver.heading('Your balance')).toBeVisible();
    expect(driver.pathname()).toBe('/');
    await expect(driver.signedInAs('Sam One')).toBeVisible();
    await expect(driver.accountMenu()).toBeVisible();
    expect(visited).not.toContain('/tos');

    const token = await driver.storedToken();
    expect(token).not.toBeNull();
    const claims = decodeJwt(token ?? '');
    expect(claims.acceptedToS).toBe('ACCEPTED');
    expect(claims.overrideMaintenance).toBe(false);
    expect(await getWithToken(`/balances/${arranged.user.id}`, token ?? '')).toBe(200);
    expect((await scenario.verifyBalances(arranged.user.id)).ok).toBe(true);
    await new AppShellDriver(page).saveProofScreenshot('session-s1-signed-in.png');
  });

  test('S2: invalid credentials are rejected with one generic message', async ({ page }) => {
    const arranged = await scenario.arrangeUser({ email: 's2@sudosos.test' });
    const before = await scenario.inspectUser(arranged.user.email);
    const driver = new WalletSessionDriver(page);
    const recorder = driver.recordApiRequests();

    await driver.open('/login');
    await driver.fillLocalLogin(arranged.credentials.email, 'wrong-password');
    expect((await driver.submitLocalLogin()).status()).toBe(403);
    await expect(driver.errorAlert()).toHaveText('Invalid email or password.');

    await driver.fillLocalLogin('nobody@sudosos.test', 'wrong-password');
    expect((await driver.submitLocalLogin()).status()).toBe(403);
    await expect(driver.errorAlert()).toHaveText('Invalid email or password.');
    await new AppShellDriver(page).saveProofScreenshot('session-s2-invalid-credentials.png');

    const loginRequests = () => recorder.requests.filter((r) => r === 'POST /authentication/local');
    expect(loginRequests()).toHaveLength(2);
    await driver.fillLocalLogin(arranged.credentials.email, '');
    await driver.button('Sign in').click();
    await expect(page.getByText('Enter your password.')).toBeVisible();
    expect(loginRequests()).toHaveLength(2);
    recorder.stop();

    expect(driver.pathname()).toBe('/login');
    expect(await driver.storedToken()).toBeNull();
    const after = await scenario.inspectUser(arranged.user.email);
    expect(after.user.lastSeen).toBe(before.user.lastSeen);
  });

  test('S3: pre-ToS user is locked to /tos, accepts, and is unlocked after a token refresh', async ({
    page,
  }) => {
    const arranged = await scenario.arrangeUser({ email: 's3@sudosos.test', skipTos: true });
    const driver = new WalletSessionDriver(page);

    const chunk = await holdRequest(page, '**/*MarkdownContent*');
    await driver.open('/login?next=%2Fbackoffice%2Foverview');
    expect(
      (await driver.loginLocally(arranged.credentials.email, arranged.credentials.password)).status(),
    ).toBe(200);
    const recorder = driver.recordApiRequests();
    await expect(driver.heading('Terms of Service')).toBeVisible();
    expect(driver.pathname()).toBe('/tos');
    expect(driver.search()).toBe('?next=%2Fbackoffice%2Foverview');

    const renderer = await chunk.pending;
    await expect(driver.status('Loading...')).toBeVisible();
    await expect(driver.button('Accept and continue')).toHaveCount(0);
    await expect(driver.consentCheckbox()).toHaveCount(0);
    await renderer.continue();
    await expect(driver.heading('1 Definitions')).toBeVisible();
    await expect(driver.button('Accept and continue')).toBeEnabled();

    await driver.navigateInApp('/login?next=%2Fbackoffice%2Foverview');
    await expect(driver.heading('Terms of Service')).toBeVisible();
    expect(driver.pathname() + driver.search()).toBe('/tos?next=%2Fbackoffice%2Foverview');

    await driver.open('/');
    await expect(driver.heading('Terms of Service')).toBeVisible();
    expect(driver.pathname()).toBe('/tos');
    expect(driver.search()).toBe('?next=%2F');
    await expect(driver.consentCheckbox()).not.toBeChecked();
    await expect(driver.status('Loading...')).toHaveCount(0);
    await expect(driver.heading('1 Definitions')).toBeVisible();
    // The terms are long; the accept controls stay pinned so nobody has to scroll to the end.
    await expect(driver.button('Accept and continue')).toBeInViewport();
    await expect(driver.consentCheckbox()).toBeInViewport();
    await new AppShellDriver(page).saveProofScreenshot('session-s3-tos.png');

    const preAcceptToken = await driver.storedToken();
    expect(decodeJwt(preAcceptToken ?? '').acceptedToS).toBe('NOT_ACCEPTED');

    const heldRefresh = await holdRequest(page, '**/api/v1/authentication/refreshToken');
    const accept = await driver.submitAndWait('Accept and continue', 'POST', '/users/acceptTos');
    expect(accept.status()).toBe(204);
    const refresh = await heldRefresh.pending;
    const refreshResponse = await refresh.fetch();
    expect(refreshResponse.status()).toBe(200);
    recorder.stop();

    const outside = recorder.requests.filter(
      (request) => !PRE_TOS_ALLOW_LIST.some((allowed) => allowed.test(request)),
    );
    expect(outside).toEqual([]);
    expect(recorder.requests).toContain('POST /users/acceptTos');
    const afterAccept = recorder.requests.slice(recorder.requests.indexOf('POST /users/acceptTos'));
    expect(afterAccept.filter((r) => r === 'GET /authentication/refreshToken')).toHaveLength(1);

    await refresh.fulfill({ response: refreshResponse });
    await expect(driver.heading('Your balance')).toBeVisible();
    expect(driver.pathname()).toBe('/');

    const token = await driver.storedToken();
    expect(decodeJwt(token ?? '').acceptedToS).toBe('ACCEPTED');
    const inspected = await scenario.inspectUser(arranged.user.email);
    expect(inspected.user.tosStatus).toBe('ACCEPTED');
    expect(inspected.user.extensiveDataProcessing).toBe(false);
    expect(await getWithToken(`/balances/${arranged.user.id}`, preAcceptToken ?? '')).toBe(403);
    expect(await getWithToken(`/balances/${arranged.user.id}`, token ?? '')).toBe(200);
    await new AppShellDriver(page).saveProofScreenshot('session-s3-unlocked.png');
  });

  test('S4: inactive (active: false) user can still log in and reach the wallet', async ({ page }) => {
    const arranged = await scenario.arrangeUser({
      email: 's4@sudosos.test',
      firstName: 'Ina',
      lastName: 'Active',
      inactive: true,
    });
    expect(arranged.user.active).toBe(false);
    const driver = new WalletSessionDriver(page);

    await driver.open('/login');
    expect(
      (await driver.loginLocally(arranged.credentials.email, arranged.credentials.password)).status(),
    ).toBe(200);
    await expect(driver.heading('Your balance')).toBeVisible();
    await expect(driver.signedInAs('Ina Active')).toBeVisible();

    const token = await driver.storedToken();
    expect(await getWithToken(`/balances/${arranged.user.id}`, token ?? '')).toBe(200);
    expect((await scenario.inspectUser(arranged.user.email)).user.active).toBe(false);
    await new AppShellDriver(page).saveProofScreenshot('session-s4-inactive-signed-in.png');
  });

  test('S5: local user requests a password reset', async ({ page }) => {
    const user = await scenario.arrangeUser({ email: 's5@sudosos.test' });
    const admin = await scenario.arrangeUser({ email: 's5-admin@sudosos.test', type: 'LOCAL_ADMIN' });
    const userBefore = await scenario.inspectResetToken(user.user.email);
    const adminBefore = await scenario.inspectResetToken(admin.user.email);
    expect(userBefore.resetToken).not.toBeNull();
    expect(adminBefore.resetToken).not.toBeNull();
    const driver = new WalletSessionDriver(page);

    await driver.open('/passwordreset');
    await expect(driver.heading('Reset your password')).toBeVisible();
    for (const email of [user.user.email, 'nobody@sudosos.test', admin.user.email]) {
      await driver.field('Email').fill(email);
      const response = await driver.submitAndWait('Send reset link', 'POST', '/authentication/local/reset');
      expect(response.status()).toBe(204);
      await expect(driver.status(/If an account exists for this email address/)).toBeVisible();
    }
    await new AppShellDriver(page).saveProofScreenshot('session-s5-reset-requested.png');

    const userAfter = await scenario.inspectResetToken(user.user.email);
    expect(userAfter.resetToken?.hash).not.toBe(userBefore.resetToken?.hash);
    expect(userAfter.resetToken?.expires).not.toBe(userBefore.resetToken?.expires);
    expect(await scenario.inspectResetToken(admin.user.email)).toEqual(adminBefore);
    expect((await scenario.inspectResetToken('nobody@sudosos.test')).userExists).toBe(false);
  });

  test('S6: local user sets a new password from a reset link', async ({ page }) => {
    const driver = new WalletSessionDriver(page);
    const openLink = async (accountMail: string, token: string) => {
      await driver.open(
        `/passwordreset?email=${encodeURIComponent(accountMail)}&token=${encodeURIComponent(token)}`,
      );
      await expect(driver.heading('Choose a new password')).toBeVisible();
      expect(driver.pathname()).toBe('/passwordreset');
      expect(driver.search()).toBe('');
    };
    const setPassword = async (expectedStatus: number) => {
      await driver.field('New password').fill(STRONG_PASSWORD);
      await driver.field('Repeat new password').fill(STRONG_PASSWORD);
      const response = await driver.submitAndWait('Set new password', 'PUT', '/authentication/local');
      expect(response.status()).toBe(expectedStatus);
    };

    // Expired link.
    await scenario.arrangeUser({ email: 's6-expired@sudosos.test' });
    const expired = await scenario.arrangeResetToken({ email: 's6-expired@sudosos.test', expired: true });
    await openLink(expired.accountMail, expired.token);
    await setPassword(403);
    await expect(driver.errorAlert()).toHaveText('This link has expired.');
    await expect(driver.button('Request a new link')).toBeVisible();

    // Superseded link.
    await scenario.arrangeUser({ email: 's6-superseded@sudosos.test' });
    const first = await scenario.arrangeResetToken({ email: 's6-superseded@sudosos.test' });
    await scenario.arrangeResetToken({ email: 's6-superseded@sudosos.test' });
    await openLink(first.accountMail, first.token);
    await setPassword(403);
    await expect(driver.errorAlert()).toHaveText('This link is invalid or already used.');

    // A valid link; the + in the email must survive.
    const arranged = await scenario.arrangeUser({ email: 's6+reset@sudosos.test' });
    const valid = await scenario.arrangeResetToken({ email: arranged.user.email });
    await openLink(valid.accountMail, valid.token);
    await setPassword(204);
    await expect(driver.status('Your password has been changed.')).toBeVisible();
    await new AppShellDriver(page).saveProofScreenshot('session-s6-password-set.png');
    expect((await scenario.inspectResetToken(arranged.user.email)).resetToken).toBeNull();

    // Coming back to /passwordreset inside the app shows the request form, not the used link.
    await driver.link('Sign in with your new password').click();
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
    await expect(driver.button('Local account')).toBeVisible();
    await expect(driver.link('Forgot your password?')).toHaveCount(0);
    await driver.button('Local account').click();
    await driver.localLoginForm().getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(driver.heading('Reset your password')).toBeVisible();
    await expect(driver.heading('Choose a new password')).toHaveCount(0);
    await driver.link('Back to sign-in').click();

    await driver.fillLocalLogin(arranged.user.email, STRONG_PASSWORD);
    expect((await driver.submitLocalLogin()).status()).toBe(200);
    await expect(driver.heading('Your balance')).toBeVisible();

    const oldPassword = await fetch(`${getVerifyEnv().backendUrl}/authentication/local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountMail: arranged.user.email, password: arranged.credentials.password }),
    });
    expect(oldPassword.status).toBe(403);
  });

  test('S7: maintenance mode disables wallet login, blocks non-override sessions, and lets override admins through', async ({
    browser,
    page,
  }) => {
    const user = await scenario.arrangeUser({
      email: 's7@sudosos.test',
      firstName: 'Regular',
      lastName: 'User',
    });
    const admin = await scenario.arrangeUser({
      email: 's7-admin@sudosos.test',
      firstName: 'Super',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const driver = new WalletSessionDriver(page);

    // Sign in a regular user before maintenance activates.
    await driver.open('/login');
    expect((await driver.loginLocally(user.credentials.email, user.credentials.password)).status()).toBe(
      200,
    );
    await expect(driver.heading('Your balance')).toBeVisible();
    const userToken = await driver.storedToken();
    expect(userToken).not.toBeNull();
    expect(decodeJwt(userToken ?? '').overrideMaintenance).toBe(false);

    await scenario.setMaintenance(true);
    try {
      // Already-signed-in non-override user sees the maintenance notice (not the dashboard)
      // while keeping their token intact so they return cleanly when maintenance ends.
      await driver.open('/');
      await expect(driver.status(/SudoSOS is in maintenance/)).toBeVisible();
      await expect(driver.heading('Your balance')).toHaveCount(0);
      await expect(driver.signedInAs('Regular User')).toBeVisible();
      expect(await driver.storedToken()).toBe(userToken);
      expect(await getWithToken(`/balances/${user.user.id}`, userToken ?? '')).toBe(503);

      // Logged-out visitor on /login (and /passwordreset) sees only the maintenance notice,
      // with zero login forms, zero GEWIS LDAP form, and zero password inputs.
      await driver.signOut();
      await expect(driver.status(/SudoSOS is in maintenance/)).toBeVisible();
      expect(driver.pathname()).toBe('/login');
      expect(await driver.storedToken()).toBeNull();
      await expect(driver.localLoginForm()).toHaveCount(0);
      await expect(driver.heading('Sign in with your GEWIS account')).toHaveCount(0);
      await expect(driver.field('Password')).toHaveCount(0);
      await expect(driver.field('Email')).toHaveCount(0);
      await expect(driver.button('Sign in')).toHaveCount(0);
      await expect(driver.button('Sign in with GEWIS')).toHaveCount(0);
      await expect(driver.link('Forgot your password?')).toHaveCount(0);
      await new AppShellDriver(page).saveProofScreenshot('session-s7-maintenance-login.png');

      await driver.open('/passwordreset');
      await expect(driver.status(/SudoSOS is in maintenance/)).toBeVisible();
      await expect(driver.heading('Reset your password')).toHaveCount(0);
      await expect(driver.field('Email')).toHaveCount(0);

      // Cold visit in a fresh browser context (empty cache) waits for /ping before mounting
      // public routes: zero login forms flash and zero guaranteed 503 requests fire.
      const coldContext = await browser.newContext();
      try {
        const coldPage = await coldContext.newPage();
        const coldDriver = new WalletSessionDriver(coldPage);
        const coldRecorder = coldDriver.recordApiRequests();
        await coldDriver.open('/login');
        await expect(coldDriver.status(/SudoSOS is in maintenance/)).toBeVisible();
        await expect(coldDriver.localLoginForm()).toHaveCount(0);
        await expect(coldDriver.heading('Sign in with your GEWIS account')).toHaveCount(0);
        await expect(coldDriver.field('Password')).toHaveCount(0);
        await expect(coldDriver.button('Sign in')).toHaveCount(0);
        await expect(coldDriver.button('Sign in with GEWIS')).toHaveCount(0);
        expect(coldRecorder.requests).toEqual(['GET /ping']);

        // Cold /terms and /auth/gewisweb/callback also skip guaranteed 503 requests.
        await coldDriver.open('/terms');
        await expect(coldDriver.status(/SudoSOS is in maintenance/)).toBeVisible();
        await coldPage.evaluate(() => {
          sessionStorage.setItem(
            'sudosos_gewisweb_login',
            JSON.stringify({ nonce: 'test-nonce', next: '/' }),
          );
        });
        await coldDriver.open('/auth/gewisweb/callback#token=fake.jwt.token');
        await expect(coldDriver.status(/SudoSOS is in maintenance/)).toBeVisible();
        coldRecorder.stop();
        expect(coldRecorder.requests.filter((r) => r !== 'GET /ping')).toEqual([]);
      } finally {
        await coldContext.close();
      }

      // Admin signed in via /backoffice/login on the shared origin (overrideMaintenance: true)
      // can open / and sees both the maintenance banner and the wallet dashboard.
      const adminAuth = await fetch(`${getVerifyEnv().backendUrl}/authentication/local`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountMail: admin.credentials.email,
          password: admin.credentials.password,
        }),
      });
      expect(adminAuth.status).toBe(200);
      const adminToken = ((await adminAuth.json()) as { token: string }).token;
      const adminClaims = decodeJwt(adminToken);
      expect(adminClaims.overrideMaintenance).toBe(true);
      await page.evaluate(
        ({ token, expires }) => {
          localStorage.setItem('jwt_token', JSON.stringify({ token, expires }));
        },
        { token: adminToken, expires: String(adminClaims.exp ?? 0) },
      );

      await driver.open('/');
      await expect(driver.heading('Your balance')).toBeVisible();
      await expect(driver.status(/SudoSOS is in maintenance/)).toBeVisible();
      await expect(driver.signedInAs('Super Admin')).toBeVisible();
      expect((await driver.decodedToken())?.overrideMaintenance).toBe(true);
      expect(await getWithToken(`/balances/${admin.user.id}`, adminToken)).toBe(200);
      await new AppShellDriver(page).saveProofScreenshot('session-s7-maintenance-admin.png');
    } finally {
      await scenario.setMaintenance(false);
    }
  });

  test("S8: member confirms a till's QR login from the wallet", async ({ page }) => {
    const arranged = await scenario.arrangeUser({ email: 's8@sudosos.test' });
    const qr = await scenario.arrangeQrSession({ name: 'Scenario Till' });
    const cancelled = await scenario.arrangeQrSession({ name: 'Side Till', cancelled: true });
    const driver = new WalletSessionDriver(page);
    const confirmPath = `/auth/qr/confirm?sessionId=${qr.sessionId}`;

    await driver.open(confirmPath);
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
    expect(driver.pathname()).toBe('/login');
    expect(driver.search()).toBe(`?next=${encodeURIComponent(confirmPath)}`);

    await driver.loginLocally(arranged.credentials.email, arranged.credentials.password);
    await expect(page.getByText('Scenario Till wants to sign in as you.')).toBeVisible();
    expect(driver.pathname() + driver.search()).toBe(confirmPath);
    await expect(
      driver.status('Only confirm if you are standing at this till and just scanned its code.'),
    ).toBeVisible();
    await new AppShellDriver(page).saveProofScreenshot('session-s8-qr-confirm.png');

    const confirm = await driver.submitAndWait(
      'Confirm sign-in',
      'POST',
      `/authentication/qr/${qr.sessionId}/confirm`,
    );
    expect(confirm.status()).toBe(200);
    await expect(driver.status('You are signed in at Scenario Till. You can close this page.')).toBeVisible();
    await expect(driver.button('Confirm sign-in')).toHaveCount(0);
    expect(await scenario.inspectQrSession(qr.sessionId)).toMatchObject({
      status: 'CONFIRMED',
      userId: arranged.user.id,
    });

    // A second code scanned without reloading starts fresh, not with the first one's result.
    const second = await scenario.arrangeQrSession({ name: 'Second Till' });
    await driver.navigateInApp(`/auth/qr/confirm?sessionId=${second.sessionId}`);
    await expect(page.getByText('Second Till wants to sign in as you.')).toBeVisible();
    const secondConfirm = await driver.submitAndWait(
      'Confirm sign-in',
      'POST',
      `/authentication/qr/${second.sessionId}/confirm`,
    );
    expect(secondConfirm.status()).toBe(200);
    await expect(driver.status('You are signed in at Second Till. You can close this page.')).toBeVisible();

    // A code someone already used does not read as "you are signed in".
    await driver.navigateInApp(confirmPath);
    await expect(driver.status('This sign-in request was already used. Scan a new code at the till.')).toBeVisible();
    await expect(driver.button('Confirm sign-in')).toHaveCount(0);

    const recorder = driver.recordApiRequests();
    await driver.open(`/auth/qr/confirm?sessionId=${cancelled.sessionId}`);
    await expect(driver.status('The till cancelled this sign-in.')).toBeVisible();
    await expect(driver.button('Confirm sign-in')).toHaveCount(0);
    recorder.stop();
    expect(recorder.requests.filter((r) => r.endsWith('/confirm'))).toEqual([]);
    expect((await scenario.inspectQrSession(cancelled.sessionId)).status).toBe('CANCELLED');
  });

  test('S9: logout survives a delayed boot refresh in another tab', async ({ page }) => {
    const arranged = await scenario.arrangeUser({ email: 's9@sudosos.test' });
    const driver = new WalletSessionDriver(page);

    await driver.open('/login');
    await driver.loginLocally(arranged.credentials.email, arranged.credentials.password);
    await expect(driver.heading('Your balance')).toBeVisible();

    const secondPage = await page.context().newPage();
    const second = new WalletSessionDriver(secondPage);
    const boot = await holdRequest(secondPage, '**/api/v1/authentication/refreshToken');
    await second.open('/');
    const refresh = await boot.pending;
    const response = await refresh.fetch();
    expect(response.status()).toBe(200);

    await driver.signOut();
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
    expect(driver.pathname()).toBe('/login');
    expect(await driver.storedToken()).toBeNull();

    await refresh.fulfill({ response });
    await expect(second.heading('Sign in to SudoSOS')).toBeVisible();
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
    expect(await second.storedToken()).toBeNull();

    await driver.open('/');
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
    expect(driver.pathname() + driver.search()).toBe('/login?next=%2F');
  });

  test('S10: GEWIS member signs in via GEWIS Web SSO', async ({ page }) => {
    const secret = process.env.GEWISWEB_JWT_SECRET;
    test.skip(!secret, 'pnpm verify sets GEWISWEB_JWT_SECRET');
    const driver = new WalletSessionDriver(page);
    const captured: { loginUrl?: URL } = {};
    await page.route('https://gewis.nl/**', async (route) => {
      captured.loginUrl = new URL(route.request().url());
      await route.fulfill({ status: 200, contentType: 'text/html', body: '<title>GEWIS</title>' });
    });

    await driver.open('/login');
    await driver.button('Sign in with GEWIS').click();
    await expect
      .poll(() => captured.loginUrl?.pathname)
      .toBe(`/user/token/${process.env.GEWISWEB_PUBLIC_TOKEN}`);
    const nonce = captured.loginUrl?.searchParams.get('nonce') ?? '';
    expect(nonce.length).toBeGreaterThan(20);

    const memberId = randomInt(900_000, 999_999);
    const email = `s10-${memberId}@gewis.test`;
    const now = Math.floor(Date.now() / 1000);
    const token = signGewiswebToken(
      {
        iss: 'https://gewis.nl',
        sub: String(memberId),
        email,
        given_name: 'Gerrit',
        family_name: 'Webber',
        is_18_plus: true,
        nonce,
        iat: now,
        exp: now + 300,
      },
      secret ?? '',
    );

    await driver.open(`/auth/gewisweb/callback#token=${token}`);
    await expect(driver.heading('Terms of Service')).toBeVisible();
    expect(driver.pathname() + driver.search()).toBe('/tos?next=%2F');
    expect(page.url()).not.toContain(token);
    await expect(driver.consentCheckbox()).toBeVisible();
    await expect(driver.status('Loading...')).toHaveCount(0);
    await expect(driver.heading('1 Definitions')).toBeVisible();
    await new AppShellDriver(page).saveProofScreenshot('session-s10-gewisweb-tos.png');

    const member = await scenario.inspectUser(email);
    expect(member.user.active).toBe(true);
    expect(member.user.tosStatus).toBe('NOT_ACCEPTED');

    const replay = await fetch(`${getVerifyEnv().backendUrl}/authentication/gewisweb`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, nonce: 'a-different-nonce' }),
    });
    expect(replay.status).toBe(403);

    // Logging out and revisiting the callback in-app must not replay a cached sign-in.
    await driver.signOut();
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
    expect(await driver.storedToken()).toBeNull();
    await driver.navigateInApp('/auth/gewisweb/callback');
    await expect(driver.errorAlert()).toHaveText('Signing in with GEWIS failed. Please try again.');
    expect(driver.pathname()).toBe('/auth/gewisweb/callback');
    expect(await driver.storedToken()).toBeNull();
  });

  test('S11: a reload refreshes the session once and shows fresh account data', async ({ page }) => {
    const arranged = await scenario.arrangeUser({
      email: 's11@sudosos.test',
      firstName: 'Old',
      lastName: 'Name',
    });
    const driver = new WalletSessionDriver(page);
    await driver.open('/login');
    await driver.loginLocally(arranged.credentials.email, arranged.credentials.password);
    await expect(driver.signedInAs('Old Name')).toBeVisible();

    await scenario.updateUser({ email: arranged.user.email, firstName: 'New' });
    const recorder = driver.recordApiRequests();
    await page.reload();
    await expect(driver.signedInAs('New Name')).toBeVisible();
    recorder.stop();
    expect(recorder.requests.filter((r) => r === 'GET /authentication/refreshToken')).toHaveLength(1);
    expect(recorder.requests.indexOf('GET /authentication/refreshToken')).toBe(0);
  });

  test('S12: a revoked or expired session is signed out', async ({ page }) => {
    const driver = new WalletSessionDriver(page);
    const qr = await scenario.arrangeQrSession({ name: 'Revoked Till' });
    const confirmPath = `/auth/qr/confirm?sessionId=${qr.sessionId}`;

    // Revoked: the backend answers 403 Invalid token supplied. once the user is deleted.
    const revoked = await scenario.arrangeUser({ email: 's12-revoked@sudosos.test' });
    await driver.open('/login');
    await driver.loginLocally(revoked.credentials.email, revoked.credentials.password);
    await expect(driver.heading('Your balance')).toBeVisible();
    await scenario.deleteUser(revoked.user.email);
    await driver.navigateInApp(confirmPath);
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
    expect(driver.pathname() + driver.search()).toBe(`/login?next=${encodeURIComponent(confirmPath)}`);
    expect(await driver.storedToken()).toBeNull();

    // Expired while the page is open: the client stops sending the token, so the backend
    // answers 401 to the next request.
    const expired = await scenario.arrangeUser({ email: 's12-expired@sudosos.test' });
    await driver.loginLocally(expired.credentials.email, expired.credentials.password);
    await expect(page.getByText('Revoked Till wants to sign in as you.')).toBeVisible();
    await driver.expireStoredToken();
    const confirm = await driver.submitAndWait(
      'Confirm sign-in',
      'POST',
      `/authentication/qr/${qr.sessionId}/confirm`,
    );
    expect(confirm.status()).toBe(401);
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
    expect(driver.pathname() + driver.search()).toBe(`/login?next=${encodeURIComponent(confirmPath)}`);
    expect(await driver.storedToken()).toBeNull();
    expect((await scenario.inspectQrSession(qr.sessionId)).status).toBe('PENDING');
  });

  test('S13: without a GEWIS Web app the sign-in page offers no GEWIS button', async ({ page }) => {
    // The backend answers an empty 200 when GEWISWEB_PUBLIC_TOKEN is unset.
    await page.route('**/api/v1/authentication/gewisweb', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '' }),
    );
    const driver = new WalletSessionDriver(page);
    const publicTokenResponse = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname.endsWith('/authentication/gewisweb') &&
        res.request().method() === 'GET',
    );
    await driver.open('/login');
    expect((await publicTokenResponse).status()).toBe(200);
    await expect(driver.localLoginForm()).toBeVisible();
    await expect(driver.button('Sign in')).toBeVisible();
    await expect(driver.button('Sign in with GEWIS')).toHaveCount(0);
  });

  test('S14: a failed Markdown import leaves no way to accept', async ({ page }) => {
    const user = await scenario.arrangeUser({ email: 's14@sudosos.test', skipTos: true });
    const driver = new WalletSessionDriver(page);
    await page.route('**/*MarkdownContent*', (route) => route.abort());
    await driver.open('/login');
    await driver.loginLocally(user.credentials.email, user.credentials.password);
    await expect(driver.errorAlert()).toHaveText('The Terms of Service could not be loaded.');
    await expect(driver.button('Accept and continue')).toHaveCount(0);
    expect((await scenario.inspectUser(user.user.email)).user.tosStatus).toBe('NOT_ACCEPTED');
  });

  test('S15: a 503 from /ping does not trigger another probe', async ({ page }) => {
    const driver = new WalletSessionDriver(page);
    let attempts = 0;
    await page.route('**/api/v1/ping', (route) => {
      attempts += 1;
      return attempts <= 3
        ? route.fulfill({ status: 503, body: 'Unavailable' })
        : route.continue();
    });
    await driver.open('/login');
    await expect(driver.button('Sign in with GEWIS')).toBeVisible();
    expect(attempts).toBe(1);
  });

  test('S16: signing out during the post-accept refresh keeps the member signed out', async ({ page }) => {
    const user = await scenario.arrangeUser({ email: 's16@sudosos.test', skipTos: true });
    const driver = new WalletSessionDriver(page);
    await driver.open('/login');
    await driver.loginLocally(user.credentials.email, user.credentials.password);
    await expect(driver.button('Accept and continue')).toBeEnabled();

    const held = await holdRequest(page, '**/api/v1/authentication/refreshToken');
    const accept = await driver.submitAndWait('Accept and continue', 'POST', '/users/acceptTos');
    expect(accept.status()).toBe(204);
    const refresh = await held.pending;
    const response = await refresh.fetch();
    expect(response.status()).toBe(200);
    await driver.signOut();
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
    expect(await driver.storedToken()).toBeNull();

    const finished = page.waitForEvent('requestfinished', (request) => request === refresh.request());
    await refresh.fulfill({ response });
    await finished;
    expect((await scenario.inspectUser(user.user.email)).user.tosStatus).toBe('ACCEPTED');
    expect(await driver.storedToken()).toBeNull();
    await expect(driver.heading('Sign in to SudoSOS')).toBeVisible();
  });

  test('S17: cross-tab logout and account switch keep open tabs in sync', async ({ page }) => {
    const alpha = await scenario.arrangeUser({
      email: 's17-alpha@sudosos.test',
      firstName: 'Alpha',
      lastName: 'One',
    });
    const bravo = await scenario.arrangeUser({
      email: 's17-bravo@sudosos.test',
      firstName: 'Bravo',
      lastName: 'Two',
    });
    const charlie = await scenario.arrangeUser({
      email: 's17-charlie@sudosos.test',
      firstName: 'Charlie',
      lastName: 'Three',
      skipTos: true,
    });
    const driverA = new WalletSessionDriver(page);
    const pageB = await page.context().newPage();
    const driverB = new WalletSessionDriver(pageB);

    try {
      await driverA.open('/login');
      expect((await driverA.loginLocally(alpha.credentials.email, alpha.credentials.password)).status()).toBe(
        200,
      );
      await expect(driverA.heading('Your balance')).toBeVisible();
      await expect(driverA.signedInAs('Alpha One')).toBeVisible();

      await driverB.open('/');
      await expect(driverB.signedInAs('Alpha One')).toBeVisible();

      // Tab B signs out -> Tab A redirects to /login with Alpha cleared.
      await driverB.signOut();
      await expect(driverB.heading('Sign in to SudoSOS')).toBeVisible();
      await expect(driverA.heading('Sign in to SudoSOS')).toBeVisible();
      expect(driverA.pathname()).toBe('/login');
      await expect(driverA.signedInAs('Alpha One')).toHaveCount(0);
      expect(await driverA.storedToken()).toBeNull();

      // Tab B signs in as Bravo -> Tab A on /login navigates to / as Bravo and hydrates.
      const hydrateBravo = page.waitForResponse(
        (res) =>
          new URL(res.url()).pathname.endsWith('/authentication/refreshToken') &&
          res.request().method() === 'GET' &&
          res.status() === 200,
      );
      expect((await driverB.loginLocally(bravo.credentials.email, bravo.credentials.password)).status()).toBe(
        200,
      );
      await expect(driverB.signedInAs('Bravo Two')).toBeVisible();
      await hydrateBravo;
      await expect(driverA.heading('Your balance')).toBeVisible();
      expect(driverA.pathname()).toBe('/');
      await expect(driverA.signedInAs('Bravo Two')).toBeVisible();
      await expect(driverA.signedInAs('Alpha One')).toHaveCount(0);

      // Tab A stays open on / as Bravo while Tab B signs out and signs in as Alpha.
      await driverB.signOut();
      await expect(driverB.heading('Sign in to SudoSOS')).toBeVisible();
      const hydrateAlpha = page.waitForResponse(
        (res) =>
          new URL(res.url()).pathname.endsWith('/authentication/refreshToken') &&
          res.request().method() === 'GET' &&
          res.status() === 200,
      );
      expect((await driverB.loginLocally(alpha.credentials.email, alpha.credentials.password)).status()).toBe(
        200,
      );
      await expect(driverB.signedInAs('Alpha One')).toBeVisible();
      await hydrateAlpha;
      await expect(driverA.heading('Your balance')).toBeVisible();
      expect(driverA.pathname()).toBe('/');
      await expect(driverA.signedInAs('Alpha One')).toBeVisible();
      await expect(driverA.signedInAs('Bravo Two')).toHaveCount(0);

      // Direct token replacement without an intermediate empty slot (Alpha -> Bravo while Tab A
      // stays open on /): Tab A switches straight to Bravo and re-hydrates permissions.
      const bravoAuth = await fetch(`${getVerifyEnv().backendUrl}/authentication/local`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountMail: bravo.credentials.email,
          password: bravo.credentials.password,
        }),
      });
      expect(bravoAuth.status).toBe(200);
      const bravoToken = ((await bravoAuth.json()) as { token: string }).token;
      const bravoExp = String(decodeJwt(bravoToken).exp ?? 0);
      const hydrateDirectBravo = page.waitForResponse(
        (res) =>
          new URL(res.url()).pathname.endsWith('/authentication/refreshToken') &&
          res.request().method() === 'GET' &&
          res.status() === 200,
      );
      await pageB.evaluate(
        ({ token, expires }) => {
          localStorage.setItem('jwt_token', JSON.stringify({ token, expires }));
        },
        { token: bravoToken, expires: bravoExp },
      );
      await hydrateDirectBravo;
      await expect(driverA.signedInAs('Bravo Two')).toBeVisible();
      await expect(driverA.signedInAs('Alpha One')).toHaveCount(0);
      expect((await driverA.decodedToken())?.user?.id).toBe(bravo.user.id);

      // Direct switch to a pre-ToS user (Bravo -> Charlie): Tab A leaves / and lands on /tos.
      const charlieAuth = await fetch(`${getVerifyEnv().backendUrl}/authentication/local`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountMail: charlie.credentials.email,
          password: charlie.credentials.password,
        }),
      });
      expect(charlieAuth.status).toBe(200);
      const charlieToken = ((await charlieAuth.json()) as { token: string }).token;
      const charlieExp = String(decodeJwt(charlieToken).exp ?? 0);
      await pageB.evaluate(
        ({ token, expires }) => {
          localStorage.setItem('jwt_token', JSON.stringify({ token, expires }));
        },
        { token: charlieToken, expires: charlieExp },
      );
      await expect(driverA.heading('Terms of Service')).toBeVisible();
      expect(driverA.pathname()).toBe('/tos');
      await expect(driverA.heading('Your balance')).toHaveCount(0);
    } finally {
      await pageB.close();
    }
  });
});
