import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { BackofficeServerSettingsDriver } from '../../drivers/backoffice-server-settings-driver';
import { getVerifyEnv, loginLocalViaApi, mintPosLesserToken, scenario } from '../../fixtures/scenario';

async function api(pathname: string, token?: string, init: RequestInit = {}): Promise<Response> {
  const { backendUrl } = getVerifyEnv();
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(`${backendUrl}${pathname}`, { ...init, headers });
}

function putSettings(
  pathname: string,
  token: string,
  body: { enabled: boolean } | { message: string },
): Promise<Response> {
  return api(pathname, token, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function readStoredToken(page: Page): Promise<string> {
  const token = await page.evaluate(() => {
    const raw = localStorage.getItem('jwt_token');
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || !('token' in parsed)) return null;
    return typeof parsed.token === 'string' ? parsed.token : null;
  });
  if (!token) throw new Error('Expected a stored jwt_token');
  return token;
}

async function arrangeAdmin(email: string) {
  return scenario.arrangeUser({
    email,
    firstName: 'Ada',
    lastName: 'Admin',
    type: 'LOCAL_ADMIN',
    password: 'admin-pass',
  });
}

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error('Expected a visible bounding box');
  return rect;
}

async function holdNextPut(page: Page, pathSuffix: string) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let resolveStarted!: (body: unknown) => void;
  const started = new Promise<unknown>((resolve) => {
    resolveStarted = resolve;
  });
  let resolveFinished!: () => void;
  const finished = new Promise<void>((resolve) => {
    resolveFinished = resolve;
  });
  const pattern = `**/api/v1${pathSuffix}`;
  const handler = async (route: Route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    resolveStarted(route.request().postDataJSON());
    await gate;
    await route.continue();
    resolveFinished();
  };
  await page.route(pattern, handler);
  return {
    started,
    release,
    finished,
    stop: () => page.unroute(pattern, handler),
  };
}

test.describe('backoffice/server-settings', () => {
  test.afterEach(async () => {
    await scenario.setMaintenance(false);
    await scenario.setWrappedEnabled(false);
    await scenario.clearOpeningCategories();
  });

  test('S1: An administrator opens Server settings and sees both settings with clear effects and load states', async ({
    page,
  }) => {
    const admin = await arrangeAdmin('e2e-server-settings-s1-admin@sudosos.test');
    await scenario.setMaintenance(false);
    await scenario.setWrappedEnabled(false);
    const driver = new BackofficeServerSettingsDriver(page);
    const auth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    await driver.open('/backoffice/login');
    await driver.storeToken(auth.token);

    let releasePing = () => {};
    const pingGate = new Promise<void>((resolve) => {
      releasePing = resolve;
    });
    let releaseWrapped = () => {};
    const wrappedGate = new Promise<void>((resolve) => {
      releaseWrapped = resolve;
    });
    const pingPattern = '**/api/v1/ping';
    const wrappedPattern = '**/api/v1/server-settings/wrapped-enabled';
    const pingHandler = async (route: Route) => {
      await pingGate;
      await route.continue();
    };
    const wrappedHandler = async (route: Route) => {
      await wrappedGate;
      await route.continue();
    };

    const requests: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/v1/server-settings/')) {
        requests.push(`${request.method()} ${url.pathname}`);
      }
    });

    try {
      await page.route(pingPattern, pingHandler);
      await page.route(wrappedPattern, wrappedHandler);
      await driver.openServerSettings();
      await expect(driver.heading('Server settings', { level: 1 })).toBeVisible();
      const maintenanceCard = driver.maintenanceCard();
      const wrappedCard = driver.wrappedCard();
      await expect(maintenanceCard).toHaveAttribute('aria-busy', 'true');
      await expect(wrappedCard).toHaveAttribute('aria-busy', 'true');
      await expect(maintenanceCard.getByText('Maintenance mode active')).toBeVisible();
      await expect(wrappedCard.getByText('Wrapped visible')).toBeVisible();
      const maintenanceBefore = await box(maintenanceCard);
      const wrappedBefore = await box(wrappedCard);

      releasePing();
      releaseWrapped();
      await expect(maintenanceCard).not.toHaveAttribute('aria-busy', 'true');
      await expect(wrappedCard).not.toHaveAttribute('aria-busy', 'true');
      await expect(maintenanceCard.getByText('Off', { exact: true })).toBeVisible();
      await expect(wrappedCard.getByText('Off', { exact: true })).toBeVisible();
      await expect(maintenanceCard).toContainText('Blocks most of SudoSOS');
      await expect(wrappedCard).toContainText('does not calculate, hide through the API, or delete Wrapped data');
      await expect(driver.sidebarNav().getByRole('link', { name: 'Server settings', exact: true })).toBeVisible();

      const maintenanceAfter = await box(maintenanceCard);
      const wrappedAfter = await box(wrappedCard);
      expect(Math.abs(maintenanceAfter.height - maintenanceBefore.height)).toBeLessThanOrEqual(1);
      expect(Math.abs(wrappedAfter.height - wrappedBefore.height)).toBeLessThanOrEqual(1);
      await driver.saveProofScreenshot('backoffice-server-settings-s1-loaded.png');

      await page.unroute(pingPattern, pingHandler);
      await page.unroute(wrappedPattern, wrappedHandler);

      let releaseStale = () => {};
      const staleGate = new Promise<void>((resolve) => {
        releaseStale = resolve;
      });
      let resolveStaleStarted!: () => void;
      const staleStarted = new Promise<void>((resolve) => {
        resolveStaleStarted = resolve;
      });
      let resolveStaleFinished!: () => void;
      const staleFinished = new Promise<void>((resolve) => {
        resolveStaleFinished = resolve;
      });
      const staleHandler = async (route: Route) => {
        if (route.request().method() !== 'GET') return route.continue();
        resolveStaleStarted();
        await staleGate;
        await route.continue();
        resolveStaleFinished();
      };
      await page.route(wrappedPattern, staleHandler);
      await page.evaluate(() => {
        window.dispatchEvent(new Event('focus'));
        window.dispatchEvent(new Event('visibilitychange'));
      });
      await staleStarted;
      await expect(wrappedCard.getByText('Checking...', { exact: true })).toBeVisible();
      await expect(wrappedCard.getByText('Off', { exact: true })).toBeVisible();
      await expect(driver.maintenanceSwitch()).not.toBeChecked();
      await expect(maintenanceCard.getByText('Off', { exact: true })).toBeVisible();
      releaseStale();
      await staleFinished;
      await page.unroute(wrappedPattern, staleHandler);
      await expect(wrappedCard.getByText('Checking...', { exact: true })).toHaveCount(0);

      expect(requests.filter((request) => !request.startsWith('GET '))).toEqual([]);
      expect(requests).toContain('GET /api/v1/server-settings/wrapped-enabled');
    } finally {
      releasePing();
      releaseWrapped();
      await page.unroute(pingPattern, pingHandler);
      await page.unroute(wrappedPattern, wrappedHandler);
    }

    const inspected = await scenario.inspectServerSettings();
    expect(inspected).toMatchObject({ maintenanceMode: false, wrappedEnabled: false });
    const ping = await api('/ping');
    expect(await ping.json()).toMatchObject({ maintenanceMode: false });
    const wrapped = await api('/server-settings/wrapped-enabled', auth.token);
    expect(await wrapped.json()).toEqual({ enabled: false });
  });

  test('S2: An administrator turning on maintenance mode sees the global notice and the setting persist immediately', async ({
    page,
  }) => {
    const admin = await arrangeAdmin('e2e-server-settings-s2-admin@sudosos.test');
    await scenario.setMaintenance(false);
    await scenario.setWrappedEnabled(false);
    const driver = new BackofficeServerSettingsDriver(page);
    await driver.loginToServerSettings(admin.credentials.email, admin.credentials.password);

    const puts: unknown[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === '/api/v1/server-settings/maintenance-mode' && request.method() === 'PUT') {
        puts.push(request.postDataJSON());
      }
    });

    const dialog = await driver.openMaintenanceConfirm();
    await expect(dialog).toContainText('Only administrators with maintenance override keep access.');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(driver.maintenanceConfirmDialog()).toHaveCount(0);
    await expect(driver.maintenanceSwitch()).not.toBeChecked();
    expect(puts).toHaveLength(0);

    const held = await holdNextPut(page, '/server-settings/maintenance-mode');
    try {
      const confirmDialog = await driver.openMaintenanceConfirm();
      await confirmDialog.getByRole('button', { name: 'Enable maintenance' }).click();
      expect(await held.started).toEqual({ enabled: true });
      await expect(confirmDialog.getByRole('button', { name: 'Saving...' })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await expect(page.locator('#maintenance-mode-switch')).toHaveAttribute('aria-busy', 'true');
      held.release();
      await held.finished;
      await held.stop();
    } finally {
      held.release();
      await held.stop();
    }

    await expect(driver.maintenanceConfirmDialog()).toHaveCount(0);
    await expect(page.getByText(/SudoSOS is in maintenance/)).toBeVisible();
    await expect(driver.maintenanceSwitch()).toBeChecked();
    await expect(driver.maintenanceCard().getByText('On', { exact: true })).toBeVisible();
    await expect(driver.status('Maintenance mode enabled.')).toBeVisible();
    expect(puts).toEqual([{ enabled: true }]);

    const inspected = await scenario.inspectServerSettings();
    expect(inspected).toMatchObject({ maintenanceMode: true, wrappedEnabled: false });
    const ping = await api('/ping');
    expect(await ping.json()).toMatchObject({ maintenanceMode: true });
    await driver.saveProofScreenshot('backoffice-server-settings-s2-enabled.png');
  });

  test('S3: An administrator turning off maintenance mode restores service and clears the notice in place', async ({
    page,
  }) => {
    const admin = await arrangeAdmin('e2e-server-settings-s3-admin@sudosos.test');
    const viewer = await scenario.arrangeUser({
      email: 'e2e-server-settings-s3-viewer@sudosos.test',
      firstName: 'Val',
      lastName: 'Viewer',
      type: 'LOCAL_USER',
      password: 'viewer-pass',
    });
    const viewerAuth = await loginLocalViaApi(viewer.credentials.email, viewer.credentials.password);
    await scenario.setWrappedEnabled(false);
    await scenario.setMaintenance(true);

    const before = await api('/server-settings/wrapped-enabled', viewerAuth.token);
    expect(before.status).toBe(503);
    expect(await before.json()).toMatchObject({ code: 'MAINTENANCE_MODE' });

    const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    const driver = new BackofficeServerSettingsDriver(page);
    await driver.open('/backoffice/login');
    await driver.storeToken(adminAuth.token);
    await driver.openServerSettings();
    await expect(driver.heading('Server settings', { level: 1 })).toBeVisible();
    await expect(page.getByText(/SudoSOS is in maintenance/)).toBeVisible();
    await expect(driver.maintenanceSwitch()).toBeChecked();

    const puts: unknown[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === '/api/v1/server-settings/maintenance-mode' && request.method() === 'PUT') {
        puts.push(request.postDataJSON());
      }
    });
    await driver.maintenanceSwitch().click();
    await expect(driver.maintenanceConfirmDialog()).toHaveCount(0);
    await expect(driver.maintenanceSwitch()).not.toBeChecked();
    await expect(page.getByText(/SudoSOS is in maintenance/)).toHaveCount(0);
    await expect(driver.status('Maintenance mode disabled.')).toBeVisible();
    await expect(driver.maintenanceCard().getByText('Off', { exact: true })).toBeVisible();
    expect(puts).toEqual([{ enabled: false }]);

    const inspected = await scenario.inspectServerSettings();
    expect(inspected).toMatchObject({ maintenanceMode: false, wrappedEnabled: false });
    const ping = await api('/ping');
    expect(await ping.json()).toMatchObject({ maintenanceMode: false });
    const after = await api('/server-settings/wrapped-enabled', viewerAuth.token);
    expect(after.status).toBe(200);
    await expect(after.json()).resolves.toEqual({ enabled: false });
  });

  test('S4: An administrator toggles Wrapped and the stored display flag changes without touching Wrapped data', async ({
    page,
  }) => {
    const admin = await arrangeAdmin('e2e-server-settings-s4-admin@sudosos.test');
    await scenario.setMaintenance(false);
    await scenario.setWrappedEnabled(false);
    const driver = new BackofficeServerSettingsDriver(page);
    await driver.loginToServerSettings(admin.credentials.email, admin.credentials.password);

    await expect(driver.wrappedCard()).toContainText(
      'does not calculate, hide through the API, or delete Wrapped data',
    );
    const methods: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/v1/server-settings/')) {
        methods.push(`${request.method()} ${url.pathname}`);
      }
    });

    let bodies: unknown[] = [];
    const heldOn = await holdNextPut(page, '/server-settings/wrapped-enabled');
    try {
      await driver.wrappedSwitch().click();
      bodies = [...bodies, await heldOn.started];
      await expect(driver.wrappedSwitch()).toHaveAttribute('aria-busy', 'true');
      await expect(driver.wrappedSwitch()).not.toBeChecked();
      heldOn.release();
      await heldOn.finished;
      await heldOn.stop();
    } finally {
      heldOn.release();
      await heldOn.stop();
    }
    await expect(driver.wrappedSwitch()).toBeChecked();
    await expect(driver.wrappedCard().getByText('On', { exact: true })).toBeVisible();
    await expect(driver.status('Wrapped visible.')).toBeVisible();
    expect((await scenario.inspectServerSettings()).wrappedEnabled).toBe(true);

    await page.reload();
    await expect(driver.heading('Server settings', { level: 1 })).toBeVisible();
    await expect(driver.wrappedSwitch()).toBeChecked();

    const heldOff = await holdNextPut(page, '/server-settings/wrapped-enabled');
    try {
      await driver.wrappedSwitch().click();
      bodies = [...bodies, await heldOff.started];
      await expect(driver.wrappedSwitch()).toHaveAttribute('aria-busy', 'true');
      await expect(driver.wrappedSwitch()).toBeChecked();
      heldOff.release();
      await heldOff.finished;
      await heldOff.stop();
    } finally {
      heldOff.release();
      await heldOff.stop();
    }
    await expect(driver.wrappedSwitch()).not.toBeChecked();
    await expect(driver.status('Wrapped hidden.')).toBeVisible();
    expect(bodies).toEqual([{ enabled: true }, { enabled: false }]);
    const inspected = await scenario.inspectServerSettings();
    expect(inspected).toMatchObject({ maintenanceMode: false, wrappedEnabled: false });
    expect(methods.filter((entry) => entry.startsWith('PUT /api/v1/server-settings/maintenance-mode'))).toEqual([]);
    const wrapped = await api('/server-settings/wrapped-enabled', await readStoredToken(page));
    expect(await wrapped.json()).toEqual({ enabled: false });
  });

  test('S5: A partial-permission administrator can change only the setting they are allowed to change', async ({
    page,
  }) => {
    const user = await scenario.arrangeUser({
      email: 'e2e-server-settings-s5-user@sudosos.test',
      firstName: 'Wes',
      lastName: 'Wrapped',
      type: 'LOCAL_USER',
      password: 'wrapped-pass',
    });
    await scenario.arrangeCustomRole({
      email: user.user.email,
      roleName: 'E2E Server Settings Wrapped',
      permissions: ['update:all:ServerSettings:wrappedEnabled'],
    });
    await scenario.setMaintenance(false);
    await scenario.setWrappedEnabled(false);
    const driver = new BackofficeServerSettingsDriver(page);
    const token = await driver.signInAs(user.credentials.email, user.credentials.password, '/backoffice');
    await expect(driver.heading('Backoffice', { level: 1 })).toBeVisible();
    await expect(driver.sidebarNav().getByRole('link', { name: 'Server settings', exact: true })).toBeVisible();
    await expect(driver.sidebarNav().getByRole('link', { name: 'Banners', exact: true })).toHaveCount(0);
    await driver.sidebarNav().getByRole('link', { name: 'Server settings', exact: true }).click();
    await expect(driver.heading('Server settings', { level: 1 })).toBeVisible();

    await expect(driver.maintenanceSwitch()).toBeDisabled();
    await expect(
      driver.maintenanceCard().getByText('You do not have permission to change maintenance mode.'),
    ).toBeVisible();
    await expect(driver.maintenanceCard().getByText('Off', { exact: true })).toBeVisible();
    await expect(driver.wrappedSwitch()).toBeEnabled();

    await driver.wrappedSwitch().click();
    await expect(driver.wrappedSwitch()).toBeChecked();
    expect((await scenario.inspectServerSettings()).wrappedEnabled).toBe(true);
    const forbidden = await putSettings('/server-settings/maintenance-mode', token, { enabled: true });
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ code: 'INSUFFICIENT_PERMISSIONS' });
    const inspected = await scenario.inspectServerSettings();
    expect(inspected).toMatchObject({ maintenanceMode: false, wrappedEnabled: true });
  });

  test('S6: A user without server-settings permissions cannot reach or change either setting', async ({ page }) => {
    const bannerOnly = await scenario.arrangeUser({
      email: 'e2e-server-settings-s6-banner@sudosos.test',
      firstName: 'Bea',
      lastName: 'Banner',
      type: 'LOCAL_USER',
      password: 'banner-pass',
    });
    await scenario.arrangeCustomRole({
      email: bannerOnly.user.email,
      roleName: 'E2E Server Settings Banner Only',
      permissions: ['get:all:Banner:*'],
    });
    const plain = await scenario.arrangeUser({
      email: 'e2e-server-settings-s6-plain@sudosos.test',
      firstName: 'Pat',
      lastName: 'Plain',
      type: 'LOCAL_USER',
      password: 'plain-pass',
    });
    await scenario.setMaintenance(false);
    await scenario.setWrappedEnabled(false);
    const driver = new BackofficeServerSettingsDriver(page);
    const token = await driver.signInAs(bannerOnly.credentials.email, bannerOnly.credentials.password, '/backoffice');
    await expect(driver.heading('Backoffice', { level: 1 })).toBeVisible();
    await expect(driver.sidebarNav().getByRole('link', { name: 'Banners', exact: true })).toBeVisible();
    await expect(driver.sidebarNav().getByRole('link', { name: 'Server settings', exact: true })).toHaveCount(0);

    await driver.openServerSettings();
    await expect(page.getByText('No access to server settings')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Server settings', exact: true })).toHaveCount(0);
    await expect(page.getByRole('switch')).toHaveCount(0);

    const read = await api('/server-settings/wrapped-enabled', token);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ enabled: false });
    const maintenancePut = await putSettings('/server-settings/maintenance-mode', token, { enabled: true });
    expect(maintenancePut.status).toBe(403);
    expect(await maintenancePut.json()).toMatchObject({ code: 'INSUFFICIENT_PERMISSIONS' });
    const wrappedPut = await putSettings('/server-settings/wrapped-enabled', token, { enabled: true });
    expect(wrappedPut.status).toBe(403);
    expect(await wrappedPut.json()).toMatchObject({ code: 'INSUFFICIENT_PERMISSIONS' });
    expect(await scenario.inspectServerSettings()).toMatchObject({
      maintenanceMode: false,
      wrappedEnabled: false,
    });

    await driver.signOut();
    await expect(driver.heading('Sign in to Backoffice', { level: 1 })).toBeVisible();
    const plainToken = await driver.signInAs(plain.credentials.email, plain.credentials.password, '/backoffice');
    await expect(driver.heading('No backoffice access', { level: 1 })).toBeVisible();
    await expect(driver.sidebarNav()).toHaveCount(0);
    expect((await api('/server-settings/wrapped-enabled', plainToken)).status).toBe(200);
    expect((await putSettings('/server-settings/wrapped-enabled', plainToken, { enabled: true })).status).toBe(403);
  });

  test('S7: A failed read or save keeps the last known value and offers a retry', async ({ page }) => {
    const admin = await arrangeAdmin('e2e-server-settings-s7-admin@sudosos.test');
    await scenario.setMaintenance(false);
    await scenario.setWrappedEnabled(false);
    const driver = new BackofficeServerSettingsDriver(page);
    const auth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    await driver.open('/backoffice/login');
    await driver.storeToken(auth.token);
    await driver.open('/backoffice');
    await expect(driver.heading('Backoffice', { level: 1 })).toBeVisible();

    const wrappedPattern = '**/api/v1/server-settings/wrapped-enabled';
    const failRead = async (route: Route) => {
      if (route.request().method() === 'GET') {
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Internal server error.' }),
        });
      }
      return route.continue();
    };
    await page.route(wrappedPattern, failRead);
    await driver.openServerSettings();
    await expect(driver.heading('Server settings', { level: 1 })).toBeVisible();
    await expect(driver.maintenanceCard().getByText('Off', { exact: true })).toBeVisible();
    const wrappedCard = driver.wrappedCard();
    await expect(wrappedCard.getByRole('alert')).toContainText('Could not load Wrapped setting.');
    await expect(wrappedCard.getByRole('alert')).toContainText('Internal server error.');
    await expect(wrappedCard.getByRole('switch')).toHaveCount(0);
    await page.unroute(wrappedPattern, failRead);
    await wrappedCard.getByRole('button', { name: 'Retry' }).click();
    await expect(wrappedCard.getByRole('alert')).toHaveCount(0);
    await expect(driver.wrappedSwitch()).not.toBeChecked();
    expect(await scenario.inspectServerSettings()).toMatchObject({
      maintenanceMode: false,
      wrappedEnabled: false,
    });

    const failPut = async (route: Route) => {
      if (route.request().method() === 'PUT') {
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Internal server error.' }),
        });
      }
      return route.continue();
    };
    await page.route(wrappedPattern, failPut);
    await driver.wrappedSwitch().click();
    await expect(wrappedCard.getByRole('alert')).toContainText('Could not save Wrapped setting.');
    await expect(driver.wrappedSwitch()).not.toBeChecked();
    expect((await scenario.inspectServerSettings()).wrappedEnabled).toBe(false);
    await page.unroute(wrappedPattern, failPut);
    await wrappedCard.getByRole('button', { name: 'Retry' }).click();
    await expect(wrappedCard.getByRole('alert')).toHaveCount(0);
    await expect(driver.wrappedSwitch()).toBeChecked();
    expect((await scenario.inspectServerSettings()).wrappedEnabled).toBe(true);

    const maintenancePattern = '**/api/v1/server-settings/maintenance-mode';
    const partialWrite = async (route: Route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      await route.fetch();
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Internal server error.' }),
      });
    };
    await page.route(maintenancePattern, partialWrite);
    const dialog = await driver.openMaintenanceConfirm();
    await dialog.getByRole('button', { name: 'Enable maintenance' }).click();
    await expect(driver.maintenanceConfirmDialog()).toHaveCount(0);
    await expect(driver.maintenanceCard().getByRole('alert')).toContainText('Could not save maintenance mode.');
    await expect(driver.maintenanceSwitch()).toBeChecked();
    await expect(page.getByText(/SudoSOS is in maintenance/)).toBeVisible();
    expect((await scenario.inspectServerSettings()).maintenanceMode).toBe(true);
    await page.unroute(maintenancePattern, partialWrite);
    await driver.maintenanceCard().getByRole('button', { name: 'Retry' }).click();
    await expect(driver.maintenanceCard().getByRole('alert')).toHaveCount(0);
    await expect(driver.maintenanceSwitch()).toBeChecked();
    expect((await scenario.inspectServerSettings()).maintenanceMode).toBe(true);

    await driver.maintenanceSwitch().click();
    await expect(driver.maintenanceSwitch()).not.toBeChecked();
    await expect(page.getByText(/SudoSOS is in maintenance/)).toHaveCount(0);
    expect((await scenario.inspectServerSettings()).maintenanceMode).toBe(false);
  });

  test('S8: Pre-ToS, deleted, inactive-admin and lesser-token callers are rejected per endpoint rules', async ({
    page,
  }) => {
    await scenario.setMaintenance(false);
    await scenario.setWrappedEnabled(false);
    const driver = new BackofficeServerSettingsDriver(page);

    const preTos = await scenario.arrangeUser({
      email: 'e2e-server-settings-s8-pretos@sudosos.test',
      firstName: 'Pre',
      lastName: 'Tos',
      type: 'LOCAL_ADMIN',
      password: 'pretos-pass',
      skipTos: true,
    });
    const preTosAuth = await loginLocalViaApi(preTos.credentials.email, preTos.credentials.password);
    await driver.open('/backoffice/login');
    await driver.storeToken(preTosAuth.token);
    await driver.open('/backoffice/operations/server-settings');
    await expect(driver.heading('Terms of Service', { level: 1 })).toBeVisible();
    await expect(driver.heading('Server settings', { level: 1 })).toHaveCount(0);

    const preTosWrapped = await putSettings('/server-settings/wrapped-enabled', preTosAuth.token, {
      enabled: true,
    });
    expect(preTosWrapped.status).toBe(403);
    expect(await preTosWrapped.json()).toMatchObject({ code: 'TOS_NOT_ACCEPTED' });
    const preTosMaintenance = await putSettings('/server-settings/maintenance-mode', preTosAuth.token, {
      enabled: true,
    });
    expect(preTosMaintenance.status).toBe(204);
    expect((await scenario.inspectServerSettings()).maintenanceMode).toBe(true);
    await scenario.setMaintenance(false);

    const deleted = await arrangeAdmin('e2e-server-settings-s8-deleted@sudosos.test');
    const deletedAuth = await loginLocalViaApi(deleted.credentials.email, deleted.credentials.password);
    await scenario.deleteUser(deleted.user.email);
    const deletedWrapped = await putSettings('/server-settings/wrapped-enabled', deletedAuth.token, {
      enabled: true,
    });
    expect(deletedWrapped.status).toBe(401);
    expect(await deletedWrapped.json()).toMatchObject({ code: 'INVALID_TOKEN' });
    const deletedMaintenance = await putSettings('/server-settings/maintenance-mode', deletedAuth.token, {
      enabled: true,
    });
    expect(deletedMaintenance.status).toBe(401);
    expect(await deletedMaintenance.json()).toMatchObject({ code: 'INVALID_TOKEN' });
    expect(await scenario.inspectServerSettings()).toMatchObject({
      maintenanceMode: false,
      wrappedEnabled: false,
    });
    await driver.open('/backoffice/login');
    await driver.storeToken(deletedAuth.token);
    await driver.open('/backoffice');
    await expect.poll(() => driver.storedToken()).toBeNull();
    await driver.open('/backoffice/login');
    await expect(driver.heading('Sign in to Backoffice', { level: 1 })).toBeVisible();

    const lesserUser = await scenario.arrangeUser({
      email: 'e2e-server-settings-s8-lesser@sudosos.test',
      firstName: 'Les',
      lastName: 'Lesser',
      type: 'MEMBER',
      pin: '2468',
      password: 'lesser-pass',
      skipTos: true,
    });
    await scenario.arrangeCustomRole({
      email: lesserUser.user.email,
      roleName: 'Super admin',
    });
    const posFixture = await scenario.arrangePosLesserToken({
      email: lesserUser.user.email,
      pin: '2468',
      posName: 'E2E Server Settings Till',
    });
    const lesserAuth = await mintPosLesserToken({
      posUserId: posFixture.posUserId,
      apiKey: posFixture.apiKey,
      userId: posFixture.userId,
      posId: posFixture.posId,
      pin: posFixture.pin,
    });
    const lesserWrapped = await putSettings('/server-settings/wrapped-enabled', lesserAuth.token, {
      enabled: true,
    });
    expect(lesserWrapped.status).toBe(403);
    expect(await lesserWrapped.json()).toMatchObject({ code: 'LESSER_TOKEN_FORBIDDEN' });
    const lesserMaintenance = await putSettings('/server-settings/maintenance-mode', lesserAuth.token, {
      enabled: true,
    });
    expect(lesserMaintenance.status).toBe(403);
    expect(await lesserMaintenance.json()).toMatchObject({ code: 'LESSER_TOKEN_FORBIDDEN' });
    expect(await scenario.inspectServerSettings()).toMatchObject({
      maintenanceMode: false,
      wrappedEnabled: false,
    });
  });

  test('S9: Maintenance blocks non-override sessions while an override administrator can manage both settings', async ({
    page,
  }) => {
    const admin = await arrangeAdmin('e2e-server-settings-s9-admin@sudosos.test');
    const wrappedAdmin = await scenario.arrangeUser({
      email: 'e2e-server-settings-s9-wrapped@sudosos.test',
      firstName: 'Wim',
      lastName: 'Wrapped',
      type: 'LOCAL_USER',
      password: 'wrapped-pass',
    });
    await scenario.arrangeCustomRole({
      email: wrappedAdmin.user.email,
      roleName: 'E2E Server Settings S9 Wrapped',
      permissions: ['update:all:ServerSettings:wrappedEnabled'],
    });
    await scenario.setWrappedEnabled(false);
    const wrappedAuth = await loginLocalViaApi(wrappedAdmin.credentials.email, wrappedAdmin.credentials.password);
    await scenario.setMaintenance(true);
    const driver = new BackofficeServerSettingsDriver(page);
    await driver.open('/backoffice/login');
    await driver.storeToken(wrappedAuth.token);
    await driver.openServerSettings();
    await expect(page.getByText(/SudoSOS is in maintenance/)).toBeVisible();
    await expect(driver.heading('Server settings', { level: 1 })).toHaveCount(0);
    expect(await driver.storedToken()).toBe(wrappedAuth.token);
    const blocked = await api('/server-settings/wrapped-enabled', wrappedAuth.token);
    expect(blocked.status).toBe(503);
    expect(await blocked.json()).toMatchObject({ code: 'MAINTENANCE_MODE' });

    await driver.signOut();
    await expect(driver.heading('Sign in to Backoffice', { level: 1 })).toBeVisible();
    const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    await driver.open('/backoffice/login');
    await driver.storeToken(adminAuth.token);
    await driver.openServerSettings();
    await expect(driver.heading('Server settings', { level: 1 })).toBeVisible();
    await expect(page.getByText(/SudoSOS is in maintenance/)).toBeVisible();
    await expect(driver.maintenanceSwitch()).toBeChecked();
    await expect(driver.wrappedSwitch()).not.toBeChecked();

    await driver.wrappedSwitch().click();
    await expect(driver.wrappedSwitch()).toBeChecked();
    expect((await scenario.inspectServerSettings()).wrappedEnabled).toBe(true);
    await driver.maintenanceSwitch().click();
    await expect(driver.maintenanceSwitch()).not.toBeChecked();
    await expect(page.getByText(/SudoSOS is in maintenance/)).toHaveCount(0);
    await expect(driver.status('Maintenance mode disabled.')).toBeVisible();
    expect(await scenario.inspectServerSettings()).toMatchObject({
      maintenanceMode: false,
      wrappedEnabled: true,
    });
    const restored = await api('/server-settings/wrapped-enabled', wrappedAuth.token);
    expect(restored.status).toBe(200);
  });

  test('S10: An administrator previews and publishes a service message, and removes it again', async ({ page }) => {
    const admin = await arrangeAdmin('e2e-server-settings-s10-admin@sudosos.test');
    const driver = new BackofficeServerSettingsDriver(page);
    try {
      await scenario.setServiceMessage('');
      await driver.loginToServerSettings(admin.credentials.email, admin.credentials.password);
      await expect(driver.serviceMessageField()).toHaveValue('');
      await expect(driver.saveServiceMessageButton()).toBeDisabled();
      await expect(
        driver.serviceMessageCard().getByText('No message, so the wallet shows no warning.'),
      ).toBeVisible();

      const message = 'Top-ups are **down**. See [gewis.nl](https://gewis.nl).';
      await driver.serviceMessageField().fill(`  ${message}  `);
      await expect(driver.serviceMessagePreview()).toHaveText('Top-ups are down. See gewis.nl.');
      await expect(driver.serviceMessagePreview().getByRole('link', { name: 'gewis.nl' })).toHaveAttribute(
        'href',
        'https://gewis.nl',
      );
      expect((await scenario.inspectServerSettings()).serviceMessage).toBe('');
      await driver.saveProofScreenshot('backoffice-server-settings-s10-preview.png');

      await driver.sidebarNav().getByRole('link', { name: 'Banners', exact: true }).click();
      const leave = driver.dialog('Leave without saving?');
      await expect(leave).toBeVisible();
      await leave.getByRole('button', { name: 'Cancel' }).click();
      await expect(driver.serviceMessageField()).toHaveValue(`  ${message}  `);

      await driver.saveServiceMessageButton().click();
      const saved = driver.serviceMessageCard().getByRole('status').filter({ hasText: 'Service message saved.' });
      await expect(saved).toBeInViewport();
      await driver.saveProofScreenshot('backoffice-server-settings-s10-saved.png');
      await expect(driver.serviceMessageField()).toHaveValue(message);
      await expect(driver.saveServiceMessageButton()).toBeDisabled();
      expect((await scenario.inspectServerSettings()).serviceMessage).toBe(message);
      const published = await api('/public/service-message');
      expect(published.status).toBe(200);
      expect(await published.json()).toEqual({ message });

      await driver.serviceMessageField().fill(`${message} Sorry!`);
      await expect(saved).toHaveCount(0);
      await driver.serviceMessageField().fill(message);

      await page.reload();
      await expect(driver.serviceMessageField()).toHaveValue(message);
      await expect(saved).toHaveCount(0);
      await driver.serviceMessageField().fill('');
      await driver.saveServiceMessageButton().click();
      await expect(driver.status('Service message removed.')).toBeVisible();
      await expect(driver.serviceMessagePreview()).toHaveCount(0);
      expect(await (await api('/public/service-message')).json()).toEqual({ message: '' });
    } finally {
      await scenario.setServiceMessage('');
    }
  });

  test('S11: A role that may only change the service message can change nothing else', async ({ page }) => {
    const editor = await scenario.arrangeUser({
      email: 'e2e-server-settings-s11-editor@sudosos.test',
      firstName: 'Mia',
      lastName: 'Message',
      type: 'LOCAL_USER',
      password: 'message-pass',
    });
    await scenario.arrangeCustomRole({
      email: editor.user.email,
      roleName: 'E2E Server Settings Message',
      permissions: ['update:all:ServerSettings:serviceMessage'],
    });
    const wrappedOnly = await scenario.arrangeUser({
      email: 'e2e-server-settings-s11-wrapped@sudosos.test',
      firstName: 'Wes',
      lastName: 'Wrapped',
      type: 'LOCAL_USER',
      password: 'wrapped-pass',
    });
    await scenario.arrangeCustomRole({
      email: wrappedOnly.user.email,
      roleName: 'E2E Server Settings S11 Wrapped',
      permissions: ['update:all:ServerSettings:wrappedEnabled'],
    });
    const driver = new BackofficeServerSettingsDriver(page);
    try {
      await scenario.setServiceMessage('');
      const token = await driver.loginToServerSettings(editor.credentials.email, editor.credentials.password);
      await expect(driver.maintenanceSwitch()).toBeDisabled();
      await expect(driver.wrappedSwitch()).toBeDisabled();
      await driver.serviceMessageField().fill('The bar is closed');
      await driver.saveServiceMessageButton().click();
      await expect(driver.status('Service message saved.')).toBeVisible();
      expect((await putSettings('/server-settings/wrapped-enabled', token, { enabled: true })).status).toBe(403);

      const otherToken = await driver.loginToServerSettings(
        wrappedOnly.credentials.email,
        wrappedOnly.credentials.password,
      );
      await expect(driver.serviceMessageField()).toHaveValue('The bar is closed');
      await expect(driver.serviceMessageField()).toBeDisabled();
      const refused = await putSettings('/server-settings/service-message', otherToken, { message: 'Changed' });
      expect(refused.status).toBe(403);
      expect(await scenario.inspectServerSettings()).toMatchObject({
        wrappedEnabled: false,
        serviceMessage: 'The bar is closed',
      });
    } finally {
      await scenario.setServiceMessage('');
    }
  });

  test('S12: An administrator picks the categories tills open on, and every till gets them', async ({ page }) => {
    const admin = await arrangeAdmin('e2e-server-settings-s12-admin@sudosos.test');
    const soda = (await scenario.arrangeProductCategory({ name: 'S12 Soda' })).category;
    const beer = (await scenario.arrangeProductCategory({ name: 'S12 Beer' })).category;
    await scenario.arrangeCatalogOrgan({ name: 'S12 Organ' });
    const { pos } = await scenario.arrangePos({ name: 'S12 Till', organName: 'S12 Organ' });
    const driver = new BackofficeServerSettingsDriver(page);
    const token = await driver.loginToServerSettings(admin.credentials.email, admin.credentials.password);
    await expect(driver.openingCategory('Before alcohol time')).toHaveText('All');
    await expect(driver.openingCategory('From alcohol time')).toHaveText('All');

    await driver.pickOpeningCategory('Before alcohol time', 'S12 Soda');
    await driver.pickOpeningCategory('From alcohol time', 'S12 Beer');
    await expect(driver.status('Opening categories saved.')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-server-settings-s12-opening-categories.png');

    const stored = { beforeAlcoholTimeId: soda.id, fromAlcoholTimeId: beer.id };
    expect((await scenario.inspectServerSettings()).openingCategories).toEqual(stored);
    const till = await api(`/points-of-sale/${pos.id}`, token);
    expect(await till.json()).toMatchObject({ openingCategories: stored });

    await page.reload();
    await expect(driver.openingCategory('Before alcohol time')).toHaveText('S12 Soda');
    await driver.pickOpeningCategory('Before alcohol time', 'All');
    expect((await scenario.inspectServerSettings()).openingCategories).toEqual({
      ...stored,
      beforeAlcoholTimeId: null,
    });
  });
});
