import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, test, type Page } from '@playwright/test';
import { BackofficeOperationsDriver } from '../../drivers/backoffice-operations-driver';
import { solidPng } from '../../fixtures/png';
import { getVerifyEnv, loginLocalViaApi, scenario } from '../../fixtures/scenario';

const VALID_IMAGE = solidPng(1024, 128, [210, 35, 55]);
const WRONG_ASPECT_IMAGE = solidPng(1000, 100, [30, 120, 210]);
const TOO_SMALL_IMAGE = solidPng(100, 20, [30, 120, 210]);

function imageBlob(data: Buffer, type = 'image/png'): Blob {
  const copy = new Uint8Array(data.length);
  copy.set(data);
  return new Blob([copy.buffer], { type });
}

function localDateTimeInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function writeTempImage(name: string, data: Buffer): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudosos-banner-e2e-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, data);
  return file;
}

async function storedToken(page: Page): Promise<string> {
  const token = await page.evaluate(() => {
    const raw = localStorage.getItem('jwt_token');
    return raw ? (JSON.parse(raw) as { token?: string }).token ?? null : null;
  });
  if (!token) throw new Error('Expected a stored jwt_token');
  return token;
}

async function api(pathname: string, token: string, init: RequestInit = {}): Promise<Response> {
  const { backendUrl } = getVerifyEnv();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return fetch(`${backendUrl}${pathname}`, { ...init, headers });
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

const IMAGE_ROUTE_FIXTURE = async (page: Page) => {
  await page.route('**/static/banners/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'image/png', body: VALID_IMAGE });
  });
};

test.describe('backoffice/operations banners', () => {
  test.beforeEach(async ({ page }) => {
    await IMAGE_ROUTE_FIXTURE(page);
  });

  test('S1: An administrator browses, filters and sorts banners and keeps the view in the URL', async ({ page }) => {
    const prefix = 'E2E S1 ';
    const admin = await arrangeAdmin('e2e-s1-admin@sudosos.test');
    const driver = new BackofficeOperationsDriver(page);
    await scenario.cleanupBanners(prefix);
    await scenario.arrangeBanners({ prefix, extra: 30 });
    try {
      await driver.loginToBanners(admin.credentials.email, admin.credentials.password);
      const current = driver.row(`${prefix}current`);
      const future = driver.row(`${prefix}future`);
      const expired = driver.row(`${prefix}expired`);
      await expect(current).toBeVisible();
      await expect(future).toBeVisible();
      await expect(expired).toBeVisible();
      await expect(current.getByText('Active', { exact: true })).toBeVisible();
      await expect(expired.getByText('Expired', { exact: true })).toBeVisible();
      await expect(current.getByText('Current', { exact: true })).toBeVisible();
      await expect(future.getByText('Scheduled', { exact: true })).toBeVisible();
      await current.getByRole('button', { name: `Enlarge ${prefix}current` }).click();
      await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
      await driver.saveProofScreenshot('backoffice-operations-s1-enlarged.png');
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await driver.saveProofScreenshot('backoffice-operations-s1-loaded.png');

      const requests: string[] = [];
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (url.pathname === '/api/v1/banners') requests.push(url.search);
      });

      await page.route('**/api/v1/banners?**', async (route) => {
        await delay(400);
        await route.continue();
      });
      await page.reload();
      await expect(page.locator('[data-testid="banners-table-card-loading"]')).toBeVisible();
      expect(await page.locator('tbody tr').count()).toBe(3);
      await expect(driver.row(`${prefix}current`)).toBeVisible();
      await page.unroute('**/api/v1/banners?**');

      await driver.selectOption(driver.activeFilter(), 'Yes');
      await expect.poll(() => driver.searchParam('active')).toBe('true');
      await expect(driver.row(`${prefix}current`)).toBeVisible();
      await expect(driver.row(`${prefix}future`)).toHaveCount(0);
      expect(requests.some((search) => search.includes('active=true'))).toBe(true);

      await driver.selectOption(driver.expiredFilter(), 'Yes');
      await expect.poll(() => driver.searchParam('expired')).toBe('true');
      await expect(driver.row(`${prefix}expired`)).toBeVisible();
      await expect(driver.row(`${prefix}current`)).toHaveCount(0);

      await driver.selectOption(driver.expiredFilter(), 'Any');
      await driver.selectOption(driver.activeFilter(), 'Any');
      await driver.selectOption(driver.orderFilter(), 'Oldest first');
      await expect.poll(() => driver.searchParam('order')).toBe('ASC');
      await expect(driver.row(`${prefix}extra 30`)).toBeVisible();
      expect(requests.some((search) => search.includes('orderDirection=ASC'))).toBe(true);

      await page.getByRole('button', { name: 'Next' }).click();
      await expect.poll(() => driver.searchParam('page')).toBe('2');
      await expect(driver.row(`${prefix}extra 01`)).toBeVisible();
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Banners', exact: true })).toBeVisible();
      expect(driver.searchParam('page')).toBe('2');
      expect(driver.searchParam('order')).toBe('ASC');
      await expect(driver.row(`${prefix}extra 01`)).toBeVisible();
      await page.goBack();
      await expect.poll(() => driver.searchParam('page')).toBeNull();
      expect(driver.searchParam('order')).toBe('ASC');
      await expect(driver.row(`${prefix}extra 30`)).toBeVisible();
    } finally {
      await scenario.cleanupBanners(prefix);
    }
  });

  test('S2: An administrator creates a banner and sees it in place', async ({ page }) => {
    const prefix = 'E2E S2 ';
    const admin = await arrangeAdmin('e2e-s2-admin@sudosos.test');
    const driver = new BackofficeOperationsDriver(page);
    await scenario.cleanupBanners(prefix);
    const name = `${prefix}created`;
    const now = Date.now();
    const start = new Date(now + 60 * 60 * 1000);
    const end = new Date(now + 2 * 24 * 60 * 60 * 1000);
    const posts: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === '/api/v1/banners' && request.method() === 'POST') posts.push(request.method());
    });
    try {
      await driver.loginToBanners(admin.credentials.email, admin.credentials.password);
      await driver.openCreateDialog();
      await driver.dialog().getByLabel('Name').fill(name);
      await driver.dialog().getByLabel('Duration (seconds)').fill('12');
      await driver.dialog().getByLabel('Start date', { exact: true }).fill(localDateTimeInput(start));
      await driver.dialog().getByLabel('End date', { exact: true }).fill(localDateTimeInput(end));
      await driver.dialog().getByRole('button', { name: 'Save' }).click();
      await expect(driver.dialog()).toHaveCount(0);
      await expect(driver.row(name)).toBeVisible();
      await expect(driver.row(name).getByText('12s', { exact: true })).toBeVisible();
      await expect(driver.row(name).getByText('Active', { exact: true })).toBeVisible();
      expect(posts).toHaveLength(1);

      const inspected = await scenario.inspectBanners({ name });
      expect(inspected.banners).toHaveLength(1);
      expect(inspected.banners[0]).toMatchObject({
        name,
        duration: 12,
        active: true,
        startDate: new Date(localDateTimeInput(start)).toISOString(),
        endDate: new Date(localDateTimeInput(end)).toISOString(),
      });
    } finally {
      await scenario.cleanupBanners(prefix);
    }
  });

  test('S3: Invalid banner input is rejected without losing what was entered', async ({ page }) => {
    const prefix = 'E2E S3 ';
    const admin = await arrangeAdmin('e2e-s3-admin@sudosos.test');
    const driver = new BackofficeOperationsDriver(page);
    const name = `${prefix}input`;
    const posts: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === '/api/v1/banners' && request.method() === 'POST') posts.push(url.pathname);
    });
    try {
      await driver.loginToBanners(admin.credentials.email, admin.credentials.password);
      await driver.openCreateDialog();
      await driver.dialog().getByRole('button', { name: 'Save' }).click();
      await expect(driver.dialog().getByText('Name is required.')).toBeVisible();

      await driver.dialog().getByLabel('Name').fill(name);
      await driver.dialog().getByLabel('Duration (seconds)').fill('0');
      await driver.dialog().getByRole('button', { name: 'Save' }).click();
      await expect(driver.dialog().getByText(/positive whole number/)).toBeVisible();

      await driver.dialog().getByLabel('Duration (seconds)').fill('1.5');
      await driver.dialog().getByRole('button', { name: 'Save' }).click();
      await expect(driver.dialog().getByText(/positive whole number/)).toBeVisible();

      const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const earlier = new Date(Date.now() - 48 * 60 * 60 * 1000);
      await driver.dialog().getByLabel('Duration (seconds)').fill('10');
      await driver.dialog().getByLabel('Start date', { exact: true }).fill(localDateTimeInput(earlier));
      await driver.dialog().getByLabel('End date', { exact: true }).fill(localDateTimeInput(past));
      await driver.dialog().getByRole('button', { name: 'Save' }).click();
      await expect(driver.dialog().getByText('End date cannot be in the past.')).toBeVisible();
      expect(posts).toHaveLength(0);
      await expect(driver.dialog().getByLabel('Name')).toHaveValue(name);

      await page.route('**/api/v1/banners', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ valid: false, errors: ['name: Server rejected name.'] }),
        });
      });
      const futureStart = new Date(Date.now() + 60 * 60 * 1000);
      const futureEnd = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      await driver.dialog().getByLabel('Start date', { exact: true }).fill(localDateTimeInput(futureStart));
      await driver.dialog().getByLabel('End date', { exact: true }).fill(localDateTimeInput(futureEnd));
      await driver.dialog().getByRole('button', { name: 'Save' }).click();
      await expect(driver.dialog().getByText('Server rejected name.', { exact: true })).toBeVisible();
      await expect(driver.dialog()).toBeVisible();
      await expect(driver.dialog().getByLabel('Name')).toHaveValue(name);
      await page.unroute('**/api/v1/banners');
      expect((await scenario.inspectBanners({ name })).banners).toHaveLength(0);

      const token = await storedToken(page);
      const apiResponse = await api('/banners', token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '', duration: 0, startDate: '', endDate: '' }),
      });
      expect(apiResponse.status).toBe(400);
      const apiBody = (await apiResponse.json()) as { valid: boolean; errors: string[] };
      expect(apiBody.valid).toBe(false);
      expect(apiBody.errors.length).toBeGreaterThan(0);
    } finally {
      await scenario.cleanupBanners(prefix);
    }
  });

  test('S4: An administrator edits a banner; an expired banner needs a future end date', async ({ page }) => {
    const prefix = 'E2E S4 ';
    const admin = await arrangeAdmin('e2e-s4-admin@sudosos.test');
    const driver = new BackofficeOperationsDriver(page);
    await scenario.cleanupBanners(prefix);
    const arranged = await scenario.arrangeBanners({ prefix });
    const current = arranged.banners.find((banner) => banner.name === `${prefix}current`)!;
    const patches: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/v1/banners/') && request.method() === 'PATCH') {
        patches.push(url.pathname);
      }
    });
    try {
      await driver.loginToBanners(admin.credentials.email, admin.credentials.password);
      await driver.row(`${prefix}current`).getByRole('button', { name: 'Edit' }).click();
      await driver.dialog().getByLabel('Name').fill(`${prefix}renamed`);
      await driver.dialog().getByLabel('Duration (seconds)').fill('11');
      await driver.dialog().getByRole('button', { name: 'Save' }).click();
      await expect(driver.dialog()).toHaveCount(0);
      await expect(driver.row(`${prefix}renamed`)).toBeVisible();
      await expect(driver.row(`${prefix}renamed`).locator('img')).toHaveCount(1);
      expect(patches).toHaveLength(1);

      const renamed = await scenario.inspectBanners({ name: `${prefix}renamed` });
      expect(renamed.banners).toHaveLength(1);
      expect(renamed.banners[0]).toMatchObject({
        name: `${prefix}renamed`,
        duration: 11,
        image: current.image,
      });

      await driver.row(`${prefix}expired`).getByRole('button', { name: 'Edit' }).click();
      await driver.dialog().getByLabel('Name').fill(`${prefix}expired renamed`);
      await driver.dialog().getByRole('button', { name: 'Save' }).click();
      await expect(driver.dialog().getByText('End date cannot be in the past.')).toBeVisible();
      expect(patches).toHaveLength(1);

      const futureEnd = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      await driver.dialog().getByLabel('End date', { exact: true }).fill(localDateTimeInput(futureEnd));
      await driver.dialog().getByRole('button', { name: 'Save' }).click();
      await expect(driver.dialog()).toHaveCount(0);
      const row = driver.row(`${prefix}expired renamed`);
      await expect(row).toBeVisible();
      await expect(row.getByText('Expired', { exact: true })).toHaveCount(0);
      await expect(row.getByText('Current', { exact: true })).toBeVisible();
      expect(patches).toHaveLength(2);
      const updated = await scenario.inspectBanners({ name: `${prefix}expired renamed` });
      expect(updated.banners[0]!.endDate).toBe(new Date(localDateTimeInput(futureEnd)).toISOString());
    } finally {
      await scenario.cleanupBanners(prefix);
    }
  });

  test('S5: An administrator uploads a valid image and invalid uploads are rejected with reasons', async ({ page }) => {
    const prefix = 'E2E S5 ';
    const admin = await arrangeAdmin('e2e-s5-admin@sudosos.test');
    const driver = new BackofficeOperationsDriver(page);
    await scenario.cleanupBanners(prefix);
    const arranged = await scenario.arrangeBanners({ prefix });
    const target = arranged.banners.find((banner) => banner.name === `${prefix}future`)!;
    const validFile = writeTempImage('banner-valid.png', VALID_IMAGE);
    const wrongAspectFile = writeTempImage('banner-wrong.png', WRONG_ASPECT_IMAGE);
    const tooSmallFile = writeTempImage('banner-small.png', TOO_SMALL_IMAGE);
    try {
      await driver.loginToBanners(admin.credentials.email, admin.credentials.password);
      await driver.row(`${prefix}future`).getByRole('button', { name: 'Edit' }).click();
      await page.route('**/api/v1/banners/*/image', async (route) => {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 'INVALID_UPLOAD',
            message: 'Image aspect ratio must be 8:1 (+/- 20%).',
          }),
        });
      });
      await driver.dialog().locator('#banner-image').setInputFiles(validFile);
      await expect(driver.dialog().locator('img')).toBeVisible();
      await driver.dialog().getByRole('button', { name: 'Save' }).click();
      await expect(driver.dialog().getByText('Image aspect ratio must be 8:1 (+/- 20%).')).toBeVisible();
      await expect(driver.dialog()).toBeVisible();
      await page.unroute('**/api/v1/banners/*/image');
      await driver.dialog().getByRole('button', { name: 'Save' }).click();
      await expect(driver.dialog()).toHaveCount(0);
      const row = driver.row(`${prefix}future`);
      await expect(row.locator('img')).toHaveAttribute('src', /^\/static\/banners\//);
      const refreshed = await scenario.inspectBanners({ name: `${prefix}future` });
      expect(refreshed.banners[0]!.image).toBeTruthy();
      expect(refreshed.banners[0]!.imageExists).toBe(true);
      const firstImage = refreshed.banners[0]!.image!;
      await expect(row.locator('img')).toHaveJSProperty('naturalWidth', 1024);
      await driver.saveProofScreenshot('backoffice-operations-s5-image.png');

      await row.getByRole('button', { name: 'Edit' }).click();
      await driver.dialog().locator('#banner-image').setInputFiles(wrongAspectFile);
      await expect(driver.dialog().getByRole('alert')).toContainText(/aspect ratio must be 8:1/);
      await driver.dialog().locator('#banner-image').setInputFiles(tooSmallFile);
      await expect(driver.dialog().getByRole('alert')).toContainText(/at least 512x64px/);
      await driver.dialog().locator('#banner-image').setInputFiles({
        name: 'banner.bmp',
        mimeType: 'image/bmp',
        buffer: VALID_IMAGE,
      });
      await expect(driver.dialog().getByRole('alert')).toContainText(/Unsupported image format/);
      expect((await scenario.inspectBanners({ name: `${prefix}future` })).banners[0]!.image).toBe(firstImage);

      const token = await storedToken(page);
      const form = new FormData();
      form.append('file', imageBlob(WRONG_ASPECT_IMAGE), 'wrong.png');
      const badUpload = await api(`/banners/${target.id}/image`, token, { method: 'POST', body: form });
      expect(badUpload.status).toBe(400);
      expect(await badUpload.json()).toMatchObject({
        code: 'INVALID_UPLOAD',
        message: expect.stringContaining('aspect ratio'),
      });
      expect((await scenario.inspectBanners({ name: `${prefix}future` })).banners[0]!.image).toBe(firstImage);

      const missingForm = new FormData();
      missingForm.append('file', imageBlob(VALID_IMAGE), 'valid.png');
      const missing = await api('/banners/9999999/image', token, { method: 'POST', body: missingForm });
      expect(missing.status).toBe(404);
      expect(await missing.json()).toMatchObject({ code: 'BANNER_NOT_FOUND' });
    } finally {
      await scenario.cleanupBanners(prefix);
    }
  });

  test('S6: An administrator deletes a banner and its image is removed', async ({ page }) => {
    const prefix = 'E2E S6 ';
    const admin = await arrangeAdmin('e2e-s6-admin@sudosos.test');
    const driver = new BackofficeOperationsDriver(page);
    await scenario.cleanupBanners(prefix);
    const arranged = await scenario.arrangeBanners({ prefix });
    const current = arranged.banners.find((banner) => banner.name === `${prefix}current`)!;
    const deletes: number[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/v1/banners/') && request.method() === 'DELETE') deletes.push(1);
    });
    try {
      await driver.loginToBanners(admin.credentials.email, admin.credentials.password);
      const row = driver.row(`${prefix}current`);
      await row.getByRole('button', { name: 'Delete' }).click();
      await expect(driver.dialog()).toBeVisible();
      await driver.dialog().getByRole('button', { name: 'Cancel' }).last().click();
      await expect(driver.dialog()).toHaveCount(0);
      await expect(row).toBeVisible();
      expect(deletes).toHaveLength(0);

      await row.getByRole('button', { name: 'Delete' }).click();
      await driver.dialog().getByRole('button', { name: 'Delete' }).click();
      await expect(driver.dialog()).toHaveCount(0);
      await expect(driver.row(`${prefix}current`)).toHaveCount(0);
      expect(deletes).toHaveLength(1);
      expect((await scenario.inspectBanners({ name: `${prefix}current` })).banners).toHaveLength(0);
      expect((await scenario.inspectBannerFile(current.image!)).exists).toBe(false);
    } finally {
      await scenario.cleanupBanners(prefix);
    }
  });

  test('S7: A non-admin cannot open banners or call the API', async ({ page }) => {
    const prefix = 'E2E S7 ';
    const user = await scenario.arrangeUser({
      email: 'e2e-s7-user@sudosos.test',
      firstName: 'Una',
      lastName: 'User',
      type: 'LOCAL_USER',
      password: 'user-pass',
    });
    await scenario.arrangeCustomRole({
      email: user.user.email,
      roleName: 'E2E Invoice Viewer',
      permissions: ['get:all:Invoice:*'],
    });
    const driver = new BackofficeOperationsDriver(page);
    await scenario.cleanupBanners(prefix);
    const arranged = await scenario.arrangeBanners({ prefix });
    const banner = arranged.banners[0]!;
    try {
      const token = await driver.signInAs(
        user.credentials.email,
        user.credentials.password,
        '/backoffice',
      );
      await expect(driver.heading('Backoffice', { level: 1 })).toBeVisible();
      await expect(
        driver.sidebarNav().getByRole('link', { name: 'Banners', exact: true }),
      ).toHaveCount(0);
      await driver.openBanners();
      await expect(page.getByText('No access to banners')).toBeVisible();
      await expect(page.getByRole('button', { name: 'New banner' })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Banners', exact: true })).toHaveCount(0);
      expect((await api('/banners', token)).status).toBe(403);
      const body = JSON.stringify({
        name: 'Forbidden',
        duration: 10,
        active: true,
        startDate: new Date(Date.now() + 60_000).toISOString(),
        endDate: new Date(Date.now() + 120_000).toISOString(),
      });
      expect((await api('/banners', token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      })).status).toBe(403);
      expect((await api(`/banners/${banner.id}`, token, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body,
      })).status).toBe(403);
      expect((await api(`/banners/${banner.id}`, token, { method: 'DELETE' })).status).toBe(403);
      const form = new FormData();
      form.append('file', imageBlob(VALID_IMAGE), 'valid.png');
      expect((await api(`/banners/${banner.id}/image`, token, { method: 'POST', body: form })).status).toBe(403);
      const after = await scenario.inspectBanners({ prefix });
      expect(after.banners).toHaveLength(arranged.banners.length);
    } finally {
      await scenario.cleanupBanners(prefix);
    }
  });

  test('S8: Maintenance blocks ordinary sessions while an override administrator can manage banners', async ({ page }) => {
    const prefix = 'E2E S8 ';
    const admin = await arrangeAdmin('e2e-s8-admin@sudosos.test');
    const viewer = await scenario.arrangeUser({
      email: 'e2e-s8-viewer@sudosos.test',
      firstName: 'Val',
      lastName: 'Viewer',
      type: 'LOCAL_USER',
      password: 'viewer-pass',
    });
    await scenario.arrangeCustomRole({
      email: viewer.user.email,
      roleName: 'E2E Banner Viewer',
      permissions: ['get:all:Banner:*'],
    });
    const driver = new BackofficeOperationsDriver(page);
    await scenario.cleanupBanners(prefix);
    await scenario.arrangeBanners({ prefix });
    try {
      await driver.loginToBanners(viewer.credentials.email, viewer.credentials.password);
      const viewerToken = await storedToken(page);

      await scenario.setMaintenance(true);
      await page.reload();
      await expect(page.getByText(/SudoSOS is in maintenance/)).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Banners', exact: true })).toHaveCount(0);
      expect(await storedToken(page)).toBe(viewerToken);
      expect((await api('/banners', viewerToken)).status).toBe(503);
      expect((await api('/ping', viewerToken, { headers: {} })).status).toBe(200);

      await driver.signOut();
      await expect(driver.heading('Sign in to Backoffice', { level: 1 })).toBeVisible();
      const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
      await driver.open('/backoffice/login');
      await driver.storeToken(adminAuth.token);
      await driver.openBanners();
      await expect(page.getByRole('heading', { name: 'Banners', exact: true })).toBeVisible();
      await expect(page.getByText(/SudoSOS is in maintenance/)).toBeVisible();
      await expect(driver.row(`${prefix}current`)).toBeVisible();

      await driver.row(`${prefix}current`).getByRole('button', { name: 'Edit' }).click();
      await driver.dialog().getByLabel('Name').fill(`${prefix}admin edited`);
      await driver.dialog().getByRole('button', { name: 'Save' }).click();
      await expect(driver.dialog()).toHaveCount(0);
      await expect(driver.row(`${prefix}admin edited`)).toBeVisible();
      const inspected = await scenario.inspectBanners({ name: `${prefix}admin edited` });
      expect(inspected.banners).toHaveLength(1);
    } finally {
      await scenario.setMaintenance(false);
      await scenario.cleanupBanners(prefix);
    }
  });
});
