import { expect, test } from '@playwright/test';
import {
  BackofficeUsersDriver,
  moneyPattern,
  patchUserViaApi,
} from '../../drivers/backoffice-users-driver';
import {
  getVerifyEnv,
  loginLocalViaApi,
  loginMockViaApi,
  mintPosLesserToken,
  runScenario,
  scenario,
  type InspectedUserResult,
} from '../../fixtures/scenario';

function dateValueMonthsFromNow(monthsOffset: number): string {
  const date = new Date();
  date.setUTCDate(15);
  date.setUTCMonth(date.getUTCMonth() + monthsOffset);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function setLocalPasswordViaApi(
  token: string,
  userId: number,
  password: string,
): Promise<void> {
  const { backendUrl } = getVerifyEnv();
  const res = await fetch(`${backendUrl}/users/${userId}/authenticators/local`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PUT /users/${userId}/authenticators/local failed (${res.status}): ${text}`);
  }
}

test.describe('backoffice/users', () => {
  test.beforeEach(async () => {
    await scenario.reset();
  });

  test('S1: An admin searches and filters the account directory with URL-synced filters', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'u-s1-admin@sudosos.test',
      firstName: 'S1Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const member = await scenario.arrangeUser({
      email: 'u-s1-member@sudosos.test',
      firstName: 'S1Member',
      lastName: 'Alpha',
      type: 'MEMBER',
    });
    const inactiveLocal = await scenario.arrangeUser({
      email: 'u-s1-inactive@sudosos.test',
      firstName: 'S1Inactive',
      lastName: 'Beta',
      type: 'LOCAL_USER',
      inactive: true,
    });
    await scenario.arrangeOrganMember({
      email: member.user.email,
      organName: 'S1Organ',
    });
    const deletedLocal = await scenario.arrangeUser({
      email: 'u-s1-deleted@sudosos.test',
      firstName: 'S1Deleted',
      lastName: 'Gamma',
      type: 'LOCAL_USER',
    });
    await scenario.deleteUser(deletedLocal.user.email);
    await scenario.arrangePosLesserToken({
      email: member.user.email,
      posName: 'S1 Hidden Till',
    });

    const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    await patchUserViaApi(adminAuth.token, inactiveLocal.user.id, { ofAge: false });

    const driver = new BackofficeUsersDriver(page);
    await driver.open('/backoffice/login');
    await driver.storeToken(adminAuth.token);

    const traffic = driver.recordDetailedApiTraffic();
    await driver.openDirectory();

    await expect(driver.heading('Users', { level: 1 })).toBeVisible();
    await expect(
      driver.sidebarNav().getByRole('link', { name: 'Users', exact: true }),
    ).toHaveAttribute('aria-current', 'page');

    await expect(driver.userLink('S1Member Alpha')).toBeVisible();
    await expect(driver.userLink('S1Inactive Beta')).toBeVisible();
    await expect(driver.userLink('S1Organ')).toBeVisible();
    await expect(driver.tableRow('S1Deleted Gamma')).toHaveCount(0);
    await expect(driver.tableRow('S1 Hidden Till')).toHaveCount(0);

    const typeOptions = await driver.openSelectOptions(driver.typeFilter());
    expect(typeOptions.some((option) => /point.?of.?sale/i.test(option))).toBe(false);

    await driver.saveProofScreenshot('backoffice-users-s1-light.png');
    await driver.setColorMode('dark');
    await driver.saveProofScreenshot('backoffice-users-s1-dark.png');
    await driver.setColorMode('light');

    await page.setViewportSize({ width: 768, height: 900 });
    await expect(driver.heading('Users', { level: 1 })).toBeVisible();
    expect(await driver.hasHorizontalOverflow()).toBe(false);
    await driver.saveProofScreenshot('backoffice-users-s1-tablet.png');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(driver.heading('Users', { level: 1 })).toBeVisible();
    expect(await driver.hasHorizontalOverflow()).toBe(false);
    await driver.saveProofScreenshot('backoffice-users-s1-phone.png');

    await page.setViewportSize({ width: 1280, height: 800 });

    await driver.searchInput().fill('S1Inactive');
    await driver.selectOption(driver.typeFilter(), 'Local user');
    await driver.selectOption(driver.statusFilter(), 'Inactive');
    const filteredResponse = driver.waitForApiResponse(
      'GET',
      '/users',
      (params) =>
        params.get('search') === 'S1Inactive' &&
        params.get('type') === 'LOCAL_USER' &&
        params.get('active') === 'false' &&
        params.get('ofAge') === 'false' &&
        params.get('deleted') === 'false',
    );
    await driver.selectOption(driver.ageFilter(), 'Under 18');
    expect((await filteredResponse).status()).toBe(200);

    await expect(driver.userLink('S1Inactive Beta')).toBeVisible();
    await expect(driver.tableRow('S1Member Alpha')).toHaveCount(0);
    await expect(driver.tableRow('S1Organ')).toHaveCount(0);

    expect(driver.searchParam('q')).toBe('S1Inactive');
    expect(driver.searchParam('type')).toBe('LOCAL_USER');
    expect(driver.searchParam('status')).toBe('inactive');
    expect(driver.searchParam('ofAge')).toBe('false');

    const matchingFilterRequest = traffic.requests.find(
      (req) =>
        req.method === 'GET' &&
        req.path === '/users' &&
        req.searchParams.get('search') === 'S1Inactive' &&
        req.searchParams.get('type') === 'LOCAL_USER' &&
        req.searchParams.get('active') === 'false' &&
        req.searchParams.get('ofAge') === 'false' &&
        req.searchParams.get('deleted') === 'false',
    );
    expect(matchingFilterRequest).toBeDefined();

    await driver.reload();
    await expect(driver.userLink('S1Inactive Beta')).toBeVisible();
    expect(driver.searchParam('q')).toBe('S1Inactive');
    expect(driver.searchParam('type')).toBe('LOCAL_USER');
    expect(driver.searchParam('status')).toBe('inactive');
    expect(driver.searchParam('ofAge')).toBe('false');

    await driver.clearFiltersButton().click();
    await expect(driver.userLink('S1Member Alpha')).toBeVisible();
    expect(driver.search()).toBe('');

    const deletedResponse = driver.waitForApiResponse(
      'GET',
      '/users',
      (params) => params.get('deleted') === 'true',
    );
    await driver.setSwitch(driver.deletedOnlySwitch(), true);
    expect((await deletedResponse).status()).toBe(200);

    const deletedRow = driver.tableRow('S1Deleted Gamma');
    await expect(deletedRow).toBeVisible();
    await expect(deletedRow.getByText('Deleted', { exact: true })).toBeVisible();
    await expect(deletedRow.getByRole('link', { name: 'S1Deleted Gamma', exact: true })).toBeVisible();
    await expect(driver.tableRow('S1Member Alpha')).toHaveCount(0);
    expect(driver.searchParam('deleted')).toBe('true');

    await driver.reload();
    await expect(driver.tableRow('S1Deleted Gamma')).toBeVisible();
    expect(driver.searchParam('deleted')).toBe('true');

    await driver.userLink('S1Deleted Gamma').click();
    await expect(driver.heading('S1Deleted Gamma', { level: 1 })).toBeVisible();
    await expect(driver.detailBadges().getByText('Deleted', { exact: true })).toBeVisible();
    await expect(
      driver.status(/This account has been deleted and is shown read-only/),
    ).toBeVisible();
    await expect(driver.saveChangesButton()).toHaveCount(0);
    await driver.backToUsersLink().click();
    await expect(driver.heading('Users', { level: 1 })).toBeVisible();
    await expect(driver.userLink('S1Member Alpha')).toBeVisible();
    expect(driver.search()).toBe('');

    const deletedQueryRequest = traffic.requests.find(
      (req) =>
        req.method === 'GET' &&
        req.path === '/users' &&
        req.searchParams.get('deleted') === 'true',
    );
    expect(deletedQueryRequest).toBeDefined();

    traffic.stop();
    expect(traffic.responses.filter((res) => res.status >= 400)).toEqual([]);
  });

  test('S2: An admin creates a local account and activates it', async ({ page }) => {
    const admin = await scenario.arrangeUser({
      email: 'u-s2-admin@sudosos.test',
      firstName: 'S2Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });

    const driver = new BackofficeUsersDriver(page);
    await driver.signInAs(admin.credentials.email, admin.credentials.password);
    await expect(driver.heading('Users', { level: 1 })).toBeVisible();

    const dialog = await driver.openCreateDialog();
    await expect(
      dialog.getByRole('checkbox', { name: 'Activate immediately', exact: true }),
    ).toHaveAttribute('aria-checked', 'true');

    await driver.fillCreateAccountForm({
      type: 'Local user',
      firstName: 'S2Clara',
      lastName: 'Created',
      nickname: 'Cla',
      email: 'u-s2-clara@sudosos.test',
      ofAge: true,
      canGoIntoDebt: false,
      activateImmediately: true,
    });

    const createResponsePromise = driver.waitForApiResponse('POST', '/users');
    const activateResponsePromise = driver.waitForApiResponse('PATCH', /^\/users\/\d+$/);
    await dialog.getByRole('button', { name: 'Create account', exact: true }).click();

    const createResponse = await createResponsePromise;
    expect(createResponse.status()).toBe(201);
    const createdUser = (await createResponse.json()) as {
      id: number;
      type: string;
      tosRequired: boolean;
      expiryDate: string | null;
    };
    expect(createdUser.type).toBe('LOCAL_USER');
    expect(createdUser.tosRequired).toBe(true);
    expect(createdUser.expiryDate).toBeTruthy();

    const expiryMs = new Date(createdUser.expiryDate ?? '').getTime();
    const minExpected = new Date();
    minExpected.setMonth(minExpected.getMonth() + 17);
    const maxExpected = new Date();
    maxExpected.setMonth(maxExpected.getMonth() + 19);
    expect(expiryMs).toBeGreaterThan(minExpected.getTime());
    expect(expiryMs).toBeLessThan(maxExpected.getTime());

    const activateResponse = await activateResponsePromise;
    expect(activateResponse.status()).toBe(200);
    expect(new URL(activateResponse.url()).pathname.replace('/api/v1', '')).toBe(
      `/users/${createdUser.id}`,
    );
    expect(JSON.parse(activateResponse.request().postData() ?? '{}')).toEqual({ active: true });

    await expect(driver.heading('S2Clara "Cla" Created', { level: 1 })).toBeVisible();
    expect(driver.pathname()).toBe(`/backoffice/users/${createdUser.id}`);
    await expect(driver.detailBadges().getByText('Active', { exact: true })).toBeVisible();
    await expect(driver.detailBadges().getByText('Local user', { exact: true })).toBeVisible();
    await expect(driver.switchControl('Active')).toHaveAttribute('aria-checked', 'true');
    await expect(driver.switchControl('18+')).toHaveAttribute('aria-checked', 'true');
    await expect(driver.switchControl('Allow negative balance')).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(driver.field('Expiry date')).toHaveValue(/^\d{2}\/\d{2}\/\d{4}$/);

    const inspected = await scenario.inspectUser('u-s2-clara@sudosos.test');
    expect(inspected.user.active).toBe(true);

    await driver.backToUsersLink().click();
    await expect(driver.heading('Users', { level: 1 })).toBeVisible();
    expect(driver.pathname()).toBe('/backoffice/users');
    await driver.searchInput().fill('S2Clara');
    await expect(driver.userLink('S2Clara "Cla" Created')).toBeVisible();
  });

  test('S3: An admin edits account details and local expiry date with field-level permissions', async ({
    page,
  }) => {
    const admin = await scenario.arrangeUser({
      email: 'u-s3-admin@sudosos.test',
      firstName: 'S3Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const localTarget = await scenario.arrangeUser({
      email: 'u-s3-local@sudosos.test',
      firstName: 'S3Local',
      lastName: 'Target',
      type: 'LOCAL_USER',
    });
    const organMember = await scenario.arrangeUser({
      email: 'u-s3-orgmem@sudosos.test',
      firstName: 'S3Org',
      lastName: 'Member',
      type: 'MEMBER',
    });
    const organFixture = await scenario.arrangeOrganMember({
      email: organMember.user.email,
      organName: 'S3Organ',
    });
    const narrowActor = await scenario.arrangeUser({
      email: 'u-s3-narrow@sudosos.test',
      firstName: 'S3Narrow',
      lastName: 'Editor',
      type: 'LOCAL_USER',
    });
    await scenario.arrangeCustomRole({
      email: narrowActor.user.email,
      roleName: 'S3 Active Only Editor',
      permissions: ['get:all:User:*', 'update:all:User:active'],
    });

    const driver = new BackofficeUsersDriver(page);
    await driver.signInAs(
      admin.credentials.email,
      admin.credentials.password,
      `/backoffice/users/${localTarget.user.id}`,
    );

    await expect(driver.heading('S3Local Target', { level: 1 })).toBeVisible();
    await expect(driver.saveChangesButton()).toBeDisabled();

    const localTraffic = driver.recordDetailedApiTraffic();
    const tooFarExpiry = dateValueMonthsFromNow(24);
    const validExpiry = dateValueMonthsFromNow(6);

    await driver.field('Nickname').fill('Nick');
    await driver.setSwitch(driver.switchControl('Allow negative balance'), true);
    await driver.field('Expiry date').fill(tooFarExpiry);
    await driver.saveChangesButton().click();

    await expect(
      page.getByText('Expiry date cannot be more than 18 months in the future.', { exact: true }),
    ).toBeVisible();
    expect(
      localTraffic.requests.filter(
        (req) => req.method === 'PATCH' && req.path === `/users/${localTarget.user.id}`,
      ),
    ).toHaveLength(0);

    await driver.field('Expiry date').fill(validExpiry);
    const editResponsePromise = driver.waitForApiResponse(
      'PATCH',
      `/users/${localTarget.user.id}`,
    );
    await driver.saveChangesButton().click();
    const editResponse = await editResponsePromise;
    expect(editResponse.status()).toBe(200);

    const editBody = JSON.parse(editResponse.request().postData() ?? '{}') as Record<
      string,
      unknown
    >;
    expect(Object.keys(editBody).sort()).toEqual(['canGoIntoDebt', 'expiryDate', 'nickname']);
    expect(editBody.nickname).toBe('Nick');
    expect(editBody.canGoIntoDebt).toBe(true);
    expect(String(editBody.expiryDate)).toContain(validExpiry);

    const editResult = (await editResponse.json()) as {
      nickname: string | null;
      canGoIntoDebt: boolean;
      expiryDate: string | null;
    };
    expect(editResult.nickname).toBe('Nick');
    expect(editResult.canGoIntoDebt).toBe(true);
    expect(editResult.expiryDate).toContain(validExpiry);

    await expect(driver.status('Changes saved.')).toBeVisible();
    await expect(driver.heading('S3Local "Nick" Target', { level: 1 })).toBeVisible();
    await expect(driver.saveChangesButton()).toBeDisabled();

    await driver.field('Nickname').fill('');
    const clearNickResponsePromise = driver.waitForApiResponse(
      'PATCH',
      `/users/${localTarget.user.id}`,
    );
    await driver.saveChangesButton().click();
    const clearNickResponse = await clearNickResponsePromise;
    expect(clearNickResponse.status()).toBe(200);
    expect(JSON.parse(clearNickResponse.request().postData() ?? '{}')).toEqual({ nickname: '' });
    const clearedResult = (await clearNickResponse.json()) as { nickname: string | null };
    expect(clearedResult.nickname).toBeNull();
    await expect(driver.heading('S3Local Target', { level: 1 })).toBeVisible();
    localTraffic.stop();

    await driver.openUser(organFixture.organ.id);
    await expect(driver.heading('S3Organ', { level: 1 })).toBeVisible();
    await expect(driver.field('Email')).toHaveValue('s3organ@organ.test');

    const selfServiceSwitch = driver.switchControl('Organ product self-service');
    await expect(selfServiceSwitch).toHaveAttribute('aria-checked', 'false');

    await driver.setSwitch(selfServiceSwitch, true);
    const organEnablePromise = driver.waitForApiResponse(
      'PATCH',
      `/users/${organFixture.organ.id}`,
    );
    await driver.saveChangesButton().click();
    const organEnableResponse = await organEnablePromise;
    expect(organEnableResponse.status()).toBe(200);
    expect(JSON.parse(organEnableResponse.request().postData() ?? '{}')).toEqual({
      productSelfService: true,
    });
    expect(
      ((await organEnableResponse.json()) as { productSelfService?: boolean }).productSelfService,
    ).toBe(true);

    await driver.setSwitch(selfServiceSwitch, false);
    const organDisablePromise = driver.waitForApiResponse(
      'PATCH',
      `/users/${organFixture.organ.id}`,
    );
    await driver.saveChangesButton().click();
    const organDisableResponse = await organDisablePromise;
    expect(organDisableResponse.status()).toBe(200);
    expect(JSON.parse(organDisableResponse.request().postData() ?? '{}')).toEqual({
      productSelfService: false,
    });
    expect(
      ((await organDisableResponse.json()) as { productSelfService?: boolean }).productSelfService,
    ).toBe(false);

    const narrowAuth = await loginLocalViaApi(
      narrowActor.credentials.email,
      narrowActor.credentials.password,
    );
    await driver.storeToken(narrowAuth.token);

    const narrowTraffic = driver.recordDetailedApiTraffic();
    await driver.openUser(localTarget.user.id);
    await expect(driver.heading('S3Local Target', { level: 1 })).toBeVisible();

    await expect(driver.readOnlyField('firstName')).toHaveText('S3Local');
    await expect(driver.readOnlyField('lastName')).toHaveText('Target');
    await expect(driver.readOnlyField('email')).toHaveText('u-s3-local@sudosos.test');
    await expect(driver.switchControl('18+')).toBeDisabled();
    await expect(driver.switchControl('Allow negative balance')).toBeDisabled();
    await expect(driver.switchControl('Extensive data processing')).toBeDisabled();
    await expect(driver.switchControl('Active')).toBeEnabled();

    await driver.setSwitch(driver.switchControl('Active'), false);
    const narrowPatchPromise = driver.waitForApiResponse(
      'PATCH',
      `/users/${localTarget.user.id}`,
    );
    await driver.saveChangesButton().click();
    const narrowPatchResponse = await narrowPatchPromise;
    expect(narrowPatchResponse.status()).toBe(200);
    expect(JSON.parse(narrowPatchResponse.request().postData() ?? '{}')).toEqual({
      active: false,
    });

    narrowTraffic.stop();
    expect(narrowTraffic.responses.filter((res) => res.status === 403)).toEqual([]);
  });

  test('S4: An admin converts an account between MEMBER and LOCAL_USER', async ({ page }) => {
    const admin = await scenario.arrangeUser({
      email: 'u-s4-admin@sudosos.test',
      firstName: 'S4Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const member = await scenario.arrangeUser({
      email: 'u-s4-member@sudosos.test',
      firstName: 'S4Mina',
      lastName: 'Member',
      type: 'MEMBER',
    });
    await scenario.profileMember({ email: member.user.email, memberId: 7702 });
    const unlinkedLocal = await scenario.arrangeUser({
      email: 'u-s4-unlinked@sudosos.test',
      firstName: 'S4Unlinked',
      lastName: 'Local',
      type: 'LOCAL_USER',
    });

    const driver = new BackofficeUsersDriver(page);
    const adminToken = await driver.signInAs(
      admin.credentials.email,
      admin.credentials.password,
      `/backoffice/users/${member.user.id}`,
    );

    await expect(driver.heading('S4Mina Member', { level: 1 })).toBeVisible();
    await expect(driver.detailBadges().getByText('Member', { exact: true })).toBeVisible();
    await expect(driver.detailBadges().getByText('m7702', { exact: true })).toBeVisible();
    await expect(driver.field('Expiry date')).toHaveCount(0);

    await driver.button('Convert to Local user').click();
    const toLocalDialog = driver.convertDialog('Convert to Local user');
    await expect(toLocalDialog).toBeVisible();

    const toLocalPromise = driver.waitForApiResponse(
      'PATCH',
      `/users/${member.user.id}/user-type`,
    );
    await toLocalDialog.getByRole('button', { name: 'Convert to Local user', exact: true }).click();
    const toLocalResponse = await toLocalPromise;
    expect(toLocalResponse.status()).toBe(200);
    expect(JSON.parse(toLocalResponse.request().postData() ?? '{}')).toEqual({
      userType: 'LOCAL_USER',
    });

    await expect(driver.detailBadges().getByText('Local user', { exact: true })).toBeVisible();
    await expect(driver.status('Account type updated.')).toBeVisible();
    await expect(driver.field('Expiry date')).toBeVisible();

    const tempExpiry = dateValueMonthsFromNow(6);
    await patchUserViaApi(adminToken, member.user.id, {
      expiryDate: new Date(`${tempExpiry}T00:00:00.000Z`).toISOString(),
    });
    await setLocalPasswordViaApi(adminToken, member.user.id, 'ConvertPass!99');

    await driver.reload();
    await expect(driver.field('Expiry date')).toHaveValue(
      tempExpiry.split('-').reverse().join('/'),
    );

    await driver.button('Convert to Member').click();
    const toMemberDialog = driver.convertDialog('Convert to Member');
    await expect(toMemberDialog).toBeVisible();

    const toMemberPromise = driver.waitForApiResponse(
      'PATCH',
      `/users/${member.user.id}/user-type`,
    );
    await toMemberDialog.getByRole('button', { name: 'Convert to Member', exact: true }).click();
    const toMemberResponse = await toMemberPromise;
    expect(toMemberResponse.status()).toBe(200);
    expect(JSON.parse(toMemberResponse.request().postData() ?? '{}')).toEqual({
      userType: 'MEMBER',
    });

    await expect(driver.detailBadges().getByText('Member', { exact: true })).toBeVisible();
    await expect(driver.field('Expiry date')).toHaveCount(0);

    const loginAttempt = await fetch(`${getVerifyEnv().backendUrl}/authentication/local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accountMail: member.user.email,
        password: 'ConvertPass!99',
      }),
    });
    expect(loginAttempt.ok).toBe(false);

    const unlinkedTraffic = driver.recordDetailedApiTraffic();
    await driver.openUser(unlinkedLocal.user.id);
    await expect(driver.heading('S4Unlinked Local', { level: 1 })).toBeVisible();
    await expect(driver.button('Convert to Member')).toBeDisabled();
    await expect(
      page.getByText('No GEWIS member number is linked to this account.', { exact: true }),
    ).toBeVisible();
    unlinkedTraffic.stop();

    expect(
      unlinkedTraffic.requests.filter(
        (req) => req.method === 'PATCH' && req.path.endsWith('/user-type'),
      ),
    ).toEqual([]);
  });

  test('S5: Soft-deletion requires a zero balance and refuses deleting yourself', async ({
    page,
  }) => {
    const admin = await scenario.arrangeUser({
      email: 'u-s5-admin@sudosos.test',
      firstName: 'S5Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const fundedUser = await scenario.arrangeUser({
      email: 'u-s5-funded@sudosos.test',
      firstName: 'S5Funded',
      lastName: 'User',
      type: 'LOCAL_USER',
      balanceCents: 500,
    });
    const zeroUser = await scenario.arrangeUser({
      email: 'u-s5-zero@sudosos.test',
      firstName: 'S5Zero',
      lastName: 'User',
      type: 'LOCAL_USER',
      balanceCents: 0,
    });

    const driver = new BackofficeUsersDriver(page);
    await driver.signInAs(
      admin.credentials.email,
      admin.credentials.password,
      `/backoffice/users/${admin.user.id}`,
    );

    await expect(driver.heading('S5Ada Admin', { level: 1 })).toBeVisible();
    await expect(driver.link('Open my profile')).toHaveAttribute('href', '/profile');
    await expect(driver.button('Delete account')).toBeDisabled();
    await expect(
      page.getByText('You cannot delete your own account.', { exact: true }),
    ).toBeVisible();

    await driver.openUser(fundedUser.user.id);
    await expect(driver.heading('S5Funded User', { level: 1 })).toBeVisible();
    await expect(driver.balanceAmount()).toHaveText(moneyPattern(500));
    await expect(driver.button('Delete account')).toBeDisabled();
    await expect(
      page.getByText('Balance must be EUR 0.00 before deleting.', { exact: true }),
    ).toBeVisible();

    await driver.openUser(zeroUser.user.id);
    await expect(driver.heading('S5Zero User', { level: 1 })).toBeVisible();
    await expect(driver.balanceAmount()).toHaveText(moneyPattern(0));
    await expect(driver.button('Delete account')).toBeEnabled();

    const deleteTraffic = driver.recordDetailedApiTraffic();
    await driver.button('Delete account').click();
    const confirmDialog = driver.deleteDialog('S5Zero User');
    await expect(confirmDialog).toBeVisible();

    const deleteResponsePromise = driver.waitForApiResponse(
      'DELETE',
      `/users/${zeroUser.user.id}`,
    );
    await confirmDialog.getByRole('button', { name: 'Delete account', exact: true }).click();
    expect((await deleteResponsePromise).status()).toBe(204);

    await expect(driver.heading('Users', { level: 1 })).toBeVisible();
    expect(driver.pathname()).toBe('/backoffice/users');
    deleteTraffic.stop();

    expect(
      deleteTraffic.requests.filter(
        (req) => req.method === 'PATCH' && req.path === `/users/${zeroUser.user.id}`,
      ),
    ).toEqual([]);

    await driver.searchInput().fill('S5Zero');
    await expect(
      page.getByText('No accounts match the current filters.', { exact: true }),
    ).toBeVisible();

    await driver.setSwitch(driver.deletedOnlySwitch(), true);
    const archivedRow = driver.tableRow('S5Zero User');
    await expect(archivedRow).toBeVisible();
    await expect(archivedRow.getByText('Deleted', { exact: true })).toBeVisible();
    await expect(archivedRow.getByRole('link', { name: 'S5Zero User', exact: true })).toBeVisible();

    const inspected = await runScenario<InspectedUserResult>([
      'inspect-user',
      '--id',
      String(zeroUser.user.id),
    ]);
    expect(inspected.user.deleted).toBe(true);

    const balanceCheck = await scenario.verifyBalances();
    expect(balanceCheck.ok).toBe(true);
    expect(balanceCheck.drifts).toEqual([]);
  });

  test('S6: An admin inspects an account balance and opens ledger details for members and organs', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'u-s6-admin@sudosos.test',
      firstName: 'S6Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const buyer = await scenario.arrangeUser({
      email: 'u-s6-buyer@sudosos.test',
      firstName: 'S6Buyer',
      lastName: 'Member',
      type: 'MEMBER',
    });
    const sale = await scenario.arrangeSharedOrganSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'S6Canteen',
      posOrganName: 'S6Bar',
      priceCents: 250,
      productName: 'Bitterballen',
      buyerCreditCents: 1000,
    });

    const driver = new BackofficeUsersDriver(page);
    await driver.signInAs(
      admin.credentials.email,
      admin.credentials.password,
      `/backoffice/users/${sale.buyerId}`,
    );

    await expect(driver.heading('S6Buyer Member', { level: 1 })).toBeVisible();
    await expect(driver.balanceAmount()).toHaveText(moneyPattern(750));

    await driver.openTab('Ledger');
    const purchaseRow = driver.ledgerEntryButton('Purchase at S6Bar Shared Till');
    await expect(purchaseRow).toBeVisible();
    await expect(purchaseRow).toContainText(moneyPattern(-250));

    const buyerTxPromise = driver.waitForApiResponse(
      'GET',
      `/transactions/${sale.transactionId}`,
    );
    await purchaseRow.click();
    expect((await buyerTxPromise).status()).toBe(200);

    const buyerReceipt = driver.ledgerDialog('Purchase at S6Bar Shared Till');
    await expect(buyerReceipt).toBeVisible();
    await expect(buyerReceipt.getByText('Bitterballen', { exact: true })).toBeVisible();
    await expect(buyerReceipt.getByTestId('purchase-total')).toHaveText(moneyPattern(250));

    await driver.saveProofScreenshot('backoffice-users-s6-member-detail.png');
    await driver.closeDialogWithEscape();

    await driver.openUser(sale.sellerOrganId);
    await expect(driver.heading('S6Canteen', { level: 1 })).toBeVisible();
    await expect(driver.balanceAmount()).toHaveText(moneyPattern(250));

    await driver.openTab('Ledger');
    const saleRow = driver.ledgerEntryButton('Sale at S6Bar Shared Till');
    await expect(saleRow).toBeVisible();
    await expect(saleRow).toContainText(moneyPattern(250));

    const organTxPromise = driver.waitForApiResponse(
      'GET',
      `/transactions/${sale.transactionId}`,
    );
    await saleRow.click();
    expect((await organTxPromise).status()).toBe(200);

    const organReceipt = driver.ledgerDialog('Sale at S6Bar Shared Till');
    await expect(organReceipt).toBeVisible();
    await expect(organReceipt.getByText('Bitterballen', { exact: true })).toBeVisible();
    await expect(organReceipt.getByTestId('purchase-total')).toHaveText(moneyPattern(250));
    await expect(
      organReceipt.getByText("This entry no longer exists or isn't on this account"),
    ).toHaveCount(0);

    await driver.saveProofScreenshot('backoffice-users-s6-organ-ledger-detail.png');
    await driver.closeDialogWithEscape();
  });

  test('S7: An admin waives unpaid fines partially and then in full', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'u-s7-admin@sudosos.test',
      firstName: 'S7Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const debtor = await scenario.arrangeUser({
      email: 'u-s7-debtor@sudosos.test',
      firstName: 'S7Debtor',
      lastName: 'Member',
      type: 'MEMBER',
    });
    const arrangedFine = await scenario.arrangeUserFine({
      email: debtor.user.email,
      debtCents: 500,
      fineCents: 500,
    });
    expect(arrangedFine.balanceCents).toBe(-1000);
    expect(arrangedFine.fineCents).toBe(500);
    expect(arrangedFine.waivedCents).toBe(0);

    const driver = new BackofficeUsersDriver(page);
    await driver.signInAs(
      admin.credentials.email,
      admin.credentials.password,
      `/backoffice/users/${debtor.user.id}`,
    );

    await expect(driver.heading('S7Debtor Member', { level: 1 })).toBeVisible();
    await expect(driver.balanceAmount()).toHaveText(moneyPattern(-1000));
    await expect(driver.finesSection()).toBeVisible();
    await expect(driver.finesSection()).toContainText(moneyPattern(500));

    await driver.saveProofScreenshot('backoffice-users-s7-overview.png');
    await driver.button('Waive fines').click();
    const firstDialog = driver.waiveFinesDialog();
    await expect(firstDialog).toBeVisible();
    await firstDialog.getByLabel('Total waived amount (EUR)', { exact: true }).fill('2.00');

    await driver.saveProofScreenshot('backoffice-users-s7-waive-fines.png');

    const firstWaivePromise = driver.waitForApiResponse(
      'POST',
      `/users/${debtor.user.id}/fines/waive`,
    );
    await firstDialog.getByRole('button', { name: 'Waive fines', exact: true }).click();
    expect((await firstWaivePromise).status()).toBe(204);
    await expect(firstDialog).toHaveCount(0);

    await expect(driver.balanceAmount()).toHaveText(moneyPattern(-800));
    await expect(driver.finesSection()).toContainText('already waived');
    await expect(driver.finesSection()).toContainText(moneyPattern(200));
    await expect(driver.finesSection()).toContainText(moneyPattern(300));

    await driver.openTab('Ledger');
    await expect(driver.balanceSection()).toHaveCount(0);
    await expect(
      driver.ledgerEntryButton('Fines waived').filter({ hasText: moneyPattern(200) }),
    ).toBeVisible();

    await driver.openTab('Overview');
    await driver.button('Waive fines').click();
    const secondDialog = driver.waiveFinesDialog();
    await expect(secondDialog).toBeVisible();
    await expect(
      secondDialog.getByRole('status').filter({
        hasText: /is already waived\. Entering a new amount replaces that waiver transfer/,
      }),
    ).toContainText(moneyPattern(200));

    await secondDialog.getByLabel('Total waived amount (EUR)', { exact: true }).fill('5.00');

    const secondWaivePromise = driver.waitForApiResponse(
      'POST',
      `/users/${debtor.user.id}/fines/waive`,
    );
    await secondDialog.getByRole('button', { name: 'Waive fines', exact: true }).click();
    expect((await secondWaivePromise).status()).toBe(204);
    await expect(secondDialog).toHaveCount(0);

    await expect(driver.balanceAmount()).toHaveText(moneyPattern(-500));
    await expect(driver.finesSection()).toHaveCount(0);

    await driver.openTab('Ledger');
    const waivedEntries = driver.ledgerEntryButton('Fines waived');
    await expect(waivedEntries).toHaveCount(2);
    await expect(waivedEntries.nth(0)).toContainText(moneyPattern(300));
    await expect(waivedEntries.nth(1)).toContainText(moneyPattern(200));

    const balanceCheck = await scenario.verifyBalances();
    expect(balanceCheck.ok).toBe(true);
    expect(balanceCheck.drifts).toEqual([]);
  });

  test('S8: An admin inspects organ members and manages credentials within RBAC and type bounds', async ({
    page,
  }) => {
    const admin = await scenario.arrangeUser({
      email: 'u-s8-admin@sudosos.test',
      firstName: 'S8Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const memberOne = await scenario.arrangeUser({
      email: 'u-s8-member1@sudosos.test',
      firstName: 'S8Member',
      lastName: 'One',
      type: 'MEMBER',
    });
    const memberTwo = await scenario.arrangeUser({
      email: 'u-s8-member2@sudosos.test',
      firstName: 'S8Member',
      lastName: 'Two',
      type: 'MEMBER',
    });
    const organFixture = await scenario.arrangeOrganMember({
      email: memberOne.user.email,
      organName: 'S8Committee',
    });
    await scenario.arrangeOrganMember({
      email: memberTwo.user.email,
      organName: 'S8Committee',
    });
    const localOne = await scenario.arrangeUser({
      email: 'u-s8-local1@sudosos.test',
      firstName: 'S8Local',
      lastName: 'One',
      type: 'LOCAL_USER',
    });
    const localTwo = await scenario.arrangeUser({
      email: 'u-s8-local2@sudosos.test',
      firstName: 'S8Local',
      lastName: 'Two',
      type: 'LOCAL_USER',
    });
    const posFixture = await scenario.arrangePosLesserToken({
      email: localOne.user.email,
      pin: '1111',
      posName: 'S8 Pin Verification Till',
    });

    const driver = new BackofficeUsersDriver(page);
    await driver.signInAs(
      admin.credentials.email,
      admin.credentials.password,
      `/backoffice/users/${organFixture.organ.id}`,
    );

    await expect(driver.heading('S8Committee', { level: 1 })).toBeVisible();
    await driver.openTab('Members');
    await expect(
      page.getByText('Organ membership is synced from AD every 15 minutes.', { exact: true }),
    ).toBeVisible();
    await expect(driver.memberLink('S8Member One')).toBeVisible();
    await expect(driver.memberLink('S8Member Two')).toBeVisible();

    await driver.memberLink('S8Member One').click();
    await expect(driver.heading('S8Member One', { level: 1 })).toBeVisible();
    expect(driver.pathname()).toBe(`/backoffice/users/${memberOne.user.id}`);

    await driver.openTab('Access & credentials');
    await expect(driver.balanceSection()).toHaveCount(0);
    await expect(driver.button('Set local password')).toHaveCount(0);
    await expect(driver.tabPanel().getByText('Seller', { exact: true })).toBeVisible();
    await driver.saveProofScreenshot('backoffice-users-s8-access.png');

    await driver.openUser(localOne.user.id);
    await expect(driver.heading('S8Local One', { level: 1 })).toBeVisible();
    await driver.openTab('Access & credentials');
    await expect(
      driver.status(
        'SudoSOS does not show which credentials are currently set. Saving replaces any existing value.',
      ),
    ).toBeVisible();

    await driver.button('Set PIN').click();
    const pinDialog = driver.pinDialog();
    await expect(pinDialog).toBeVisible();
    await pinDialog.getByLabel('PIN', { exact: true }).fill('4321');
    const pinResponsePromise = driver.waitForApiResponse(
      'PUT',
      `/users/${localOne.user.id}/authenticators/pin`,
    );
    await pinDialog.getByRole('button', { name: 'Save changes', exact: true }).click();
    expect((await pinResponsePromise).status()).toBe(204);
    await expect(driver.status('PIN updated.')).toBeVisible();

    const pinLogin = await mintPosLesserToken({
      posUserId: posFixture.posUserId,
      apiKey: posFixture.apiKey,
      userId: posFixture.userId,
      posId: posFixture.posId,
      pin: '4321',
    });
    expect(pinLogin.user.id).toBe(localOne.user.id);

    const nfcCode = 'S8-NFC-CARD-001';
    await driver.button('Link NFC card').click();
    const nfcDialog = driver.nfcDialog();
    await expect(nfcDialog).toBeVisible();
    await nfcDialog.getByLabel('NFC code', { exact: true }).fill(nfcCode);
    const nfcLinkPromise = driver.waitForApiResponse(
      'PUT',
      `/users/${localOne.user.id}/authenticators/nfc`,
    );
    await nfcDialog.getByRole('button', { name: 'Link NFC card', exact: true }).click();
    expect((await nfcLinkPromise).status()).toBe(204);
    await expect(driver.status('NFC card linked.')).toBeVisible();

    await driver.openUser(localTwo.user.id);
    await expect(driver.heading('S8Local Two', { level: 1 })).toBeVisible();
    await driver.openTab('Access & credentials');
    await driver.button('Link NFC card').click();
    const dupNfcDialog = driver.nfcDialog();
    await expect(dupNfcDialog).toBeVisible();
    await dupNfcDialog.getByLabel('NFC code', { exact: true }).fill(nfcCode);
    const dupNfcPromise = driver.waitForApiResponse(
      'PUT',
      `/users/${localTwo.user.id}/authenticators/nfc`,
    );
    await dupNfcDialog.getByRole('button', { name: 'Link NFC card', exact: true }).click();
    expect((await dupNfcPromise).status()).toBe(409);
    await expect(dupNfcDialog.getByRole('alert')).toHaveText(
      'This NFC card is already linked to another account.',
    );
    await dupNfcDialog.getByRole('button', { name: 'Cancel', exact: true }).click();

    await driver.openUser(localOne.user.id);
    await expect(driver.heading('S8Local One', { level: 1 })).toBeVisible();
    await driver.openTab('Access & credentials');

    const unlinkPromise = driver.waitForApiResponse(
      'DELETE',
      `/users/${localOne.user.id}/authenticators/nfc`,
    );
    await driver.button('Unlink NFC card').click();
    expect((await unlinkPromise).status()).toBe(204);
    await expect(driver.status('NFC card unlinked.')).toBeVisible();

    const secondUnlinkPromise = driver.waitForApiResponse(
      'DELETE',
      `/users/${localOne.user.id}/authenticators/nfc`,
    );
    await driver.button('Unlink NFC card').click();
    expect((await secondUnlinkPromise).status()).toBe(403);
    await expect(driver.status('No NFC card is linked to this account.')).toBeVisible();

    await driver.button('Set local password').click();
    const passwordDialog = driver.passwordDialog();
    await expect(passwordDialog).toBeVisible();
    await passwordDialog.getByLabel('New password', { exact: true }).fill('StrongPass!99');
    const passwordPromise = driver.waitForApiResponse(
      'PUT',
      `/users/${localOne.user.id}/authenticators/local`,
    );
    await passwordDialog.getByRole('button', { name: 'Save changes', exact: true }).click();
    expect((await passwordPromise).status()).toBe(204);
    await expect(driver.status('Local password updated.')).toBeVisible();

    const localAuthCheck = await loginLocalViaApi(localOne.user.email, 'StrongPass!99');
    expect(localAuthCheck.user.id).toBe(localOne.user.id);

    await driver.button('Generate new API key').click();
    const confirmKeyDialog = driver.apiKeyConfirmDialog();
    await expect(confirmKeyDialog).toBeVisible();
    const generateKeyPromise = driver.waitForApiResponse(
      'POST',
      `/users/${localOne.user.id}/authenticators/key`,
    );
    await confirmKeyDialog
      .getByRole('button', { name: 'Generate new API key', exact: true })
      .click();
    const generateKeyResponse = await generateKeyPromise;
    expect(generateKeyResponse.status()).toBe(201);
    const keyPayload = (await generateKeyResponse.json()) as { key: string };
    expect(keyPayload.key.length).toBeGreaterThan(20);

    const generatedDialog = driver.apiKeyGeneratedDialog();
    await expect(generatedDialog).toBeVisible();
    await expect(generatedDialog.getByLabel('API key', { exact: true })).toHaveValue(
      keyPayload.key,
    );
    await driver.closeDialogWithEscape();

    await driver.button('Revoke API key').click();
    const revokeDialog = driver.apiKeyRevokeDialog();
    await expect(revokeDialog).toBeVisible();
    const revokeKeyPromise = driver.waitForApiResponse(
      'DELETE',
      `/users/${localOne.user.id}/authenticators/key`,
    );
    await revokeDialog.getByRole('button', { name: 'Revoke API key', exact: true }).click();
    expect((await revokeKeyPromise).status()).toBe(204);
    await expect(driver.status('API key revoked.')).toBeVisible();
  });

  test('S9: A committee seller views their organ ledger and read-only user directory without 403s', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const seller = await scenario.arrangeUser({
      email: 'u-s9-seller@sudosos.test',
      firstName: 'S9Sanne',
      lastName: 'Seller',
      type: 'MEMBER',
    });
    const otherMember = await scenario.arrangeUser({
      email: 'u-s9-other@sudosos.test',
      firstName: 'S9Other',
      lastName: 'Member',
      type: 'MEMBER',
    });
    const buyer = await scenario.arrangeUser({
      email: 'u-s9-buyer@sudosos.test',
      firstName: 'S9Buyer',
      lastName: 'Member',
      type: 'MEMBER',
    });
    await scenario.arrangeOrganMember({
      email: seller.user.email,
      organName: 'BAC',
    });
    const sale = await scenario.arrangeSharedOrganSale({
      buyerEmail: buyer.user.email,
      sellerOrganName: 'BAC',
      posOrganName: 'BarOrgan',
      priceCents: 300,
      productName: 'BAC Cola',
      buyerCreditCents: 1000,
    });

    const sellerAuth = await loginMockViaApi(seller.user.id);
    const driver = new BackofficeUsersDriver(page);
    await driver.open('/backoffice/login');
    await driver.storeToken(sellerAuth.token);

    const traffic = driver.recordDetailedApiTraffic();
    await driver.openDirectory();

    await expect(driver.heading('Users', { level: 1 })).toBeVisible();
    await expect(driver.newAccountButton()).toHaveCount(0);

    await driver.searchInput().fill('BAC');
    await expect(driver.userLink('BAC')).toBeVisible();
    await driver.userLink('BAC').click();

    await expect(driver.heading('BAC', { level: 1 })).toBeVisible();
    expect(driver.pathname()).toBe(`/backoffice/users/${sale.sellerOrganId}`);
    await expect(driver.balanceAmount()).toHaveText(moneyPattern(300));

    await driver.openTab('Ledger');
    const saleRow = driver.ledgerEntryButton('Sale at BarOrgan Shared Till');
    await expect(saleRow).toBeVisible();

    const saleTxPromise = driver.waitForApiResponse(
      'GET',
      `/transactions/${sale.transactionId}`,
    );
    await saleRow.click();
    expect((await saleTxPromise).status()).toBe(200);

    const saleDialog = driver.ledgerDialog('Sale at BarOrgan Shared Till');
    await expect(saleDialog).toBeVisible();
    await expect(saleDialog.getByText('BAC Cola', { exact: true })).toBeVisible();
    await expect(
      saleDialog.getByText("This entry no longer exists or isn't on this account"),
    ).toHaveCount(0);

    await driver.saveProofScreenshot('backoffice-users-s9-seller.png');
    await driver.closeDialogWithEscape();

    await driver.openTab('Members');
    await expect(driver.memberLink('S9Sanne Seller')).toBeVisible();

    await driver.openUser(otherMember.user.id);
    await expect(driver.heading('S9Other Member', { level: 1 })).toBeVisible();
    await expect(driver.readOnlyField('firstName')).toHaveText('S9Other');
    await expect(driver.readOnlyField('lastName')).toHaveText('Member');
    await expect(driver.saveChangesButton()).toHaveCount(0);
    await expect(driver.balanceSection()).toHaveCount(0);
    await expect(driver.tab('Ledger')).toHaveCount(0);
    await expect(driver.button('Delete account')).toHaveCount(0);
    await expect(driver.button('Convert to Local user')).toHaveCount(0);
    await expect(driver.link('Open my profile')).toHaveCount(0);

    await driver.openTab('Access & credentials');
    await expect(driver.heading('Terms of Service')).toBeVisible();
    await expect(driver.heading('Effective roles')).toHaveCount(0);
    await expect(driver.heading('Credentials')).toHaveCount(0);
    await expect(driver.alert()).toHaveCount(0);

    traffic.stop();

    expect(traffic.responses.filter((res) => res.status === 403)).toEqual([]);
    expect(
      traffic.responses.some(
        (res) =>
          res.method === 'GET' &&
          res.path === `/transactions/${sale.transactionId}` &&
          res.status === 200,
      ),
    ).toBe(true);
    expect(
      traffic.requests.some(
        (req) => req.method === 'GET' && req.path === `/balances/${sale.sellerOrganId}`,
      ),
    ).toBe(true);
    expect(
      traffic.requests.some(
        (req) => req.method === 'GET' && req.path === `/balances/${otherMember.user.id}`,
      ),
    ).toBe(false);
    expect(
      traffic.requests.some(
        (req) =>
          req.method === 'GET' &&
          req.path === `/users/${sale.sellerOrganId}/financial-mutations`,
      ),
    ).toBe(true);
    expect(
      traffic.requests.some(
        (req) =>
          req.method === 'GET' &&
          req.path === `/users/${otherMember.user.id}/financial-mutations`,
      ),
    ).toBe(false);
  });

  test('S10: Narrow roles and loading states stay accurate and stable', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const noEmailViewer = await scenario.arrangeUser({
      email: 'u-s10-noemail@sudosos.test',
      firstName: 'S10NoEmail',
      lastName: 'Viewer',
      type: 'LOCAL_USER',
    });
    await scenario.arrangeCustomRole({
      email: noEmailViewer.user.email,
      roleName: 'S10 No Email Role',
      permissions: ['get:all:User:id,firstName,lastName'],
    });

    const createOnlyActor = await scenario.arrangeUser({
      email: 'u-s10-createonly@sudosos.test',
      firstName: 'S10CreateOnly',
      lastName: 'Actor',
      type: 'LOCAL_USER',
    });
    await scenario.arrangeCustomRole({
      email: createOnlyActor.user.email,
      roleName: 'S10 Create Only Role',
      permissions: ['create:all:User:*'],
    });

    const admin = await scenario.arrangeUser({
      email: 'u-s10-admin@sudosos.test',
      firstName: 'S10Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });

    const driver = new BackofficeUsersDriver(page);

    const noEmailAuth = await loginLocalViaApi(
      noEmailViewer.credentials.email,
      noEmailViewer.credentials.password,
    );
    await driver.open('/backoffice/login');
    await driver.storeToken(noEmailAuth.token);
    const noEmailTraffic = driver.recordDetailedApiTraffic();
    await driver.openDirectory();

    await expect(driver.heading('Users', { level: 1 })).toBeVisible();
    await expect(driver.columnHeader('Name')).toBeVisible();
    await expect(driver.columnHeader('Type')).toBeVisible();
    await expect(driver.columnHeader('Status')).toBeVisible();
    await expect(driver.columnHeader('Email')).toHaveCount(0);
    noEmailTraffic.stop();
    expect(noEmailTraffic.responses.filter((res) => res.status === 403)).toEqual([]);

    const createOnlyAuth = await loginLocalViaApi(
      createOnlyActor.credentials.email,
      createOnlyActor.credentials.password,
    );
    await driver.storeToken(createOnlyAuth.token);
    const createOnlyTraffic = driver.recordDetailedApiTraffic();
    await driver.openDirectory();

    await expect(driver.heading('Users', { level: 1 })).toBeVisible();
    await expect(driver.createOnlyCard()).toBeVisible();
    await expect(driver.createOnlyCard().getByRole('button', { name: 'New account' })).toBeVisible();
    await expect(driver.directoryCard()).toHaveCount(0);
    createOnlyTraffic.stop();
    expect(
      createOnlyTraffic.requests.filter((req) => req.method === 'GET' && req.path === '/users'),
    ).toEqual([]);
    expect(createOnlyTraffic.responses.filter((res) => res.status === 403)).toEqual([]);

    const adminAuth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);
    await driver.storeToken(adminAuth.token);

    let releaseDirectory: (() => void) | undefined;
    const directoryGate = new Promise<void>((resolve) => {
      releaseDirectory = resolve;
    });
    const directoryMatcher = (url: URL) => url.pathname === '/api/v1/users';
    await page.route(
      directoryMatcher,
      async (route) => {
        if (route.request().method() === 'GET') {
          await directoryGate;
        }
        await route.continue();
      },
      { times: 1 },
    );

    const openDirectoryPromise = driver.openDirectory();
    await expect(driver.loadingTable()).toBeVisible();
    const loadingDirectoryBox = await driver.directoryCard().boundingBox();
    expect(loadingDirectoryBox).not.toBeNull();
    expect(loadingDirectoryBox?.height ?? 0).toBeGreaterThanOrEqual(360);

    releaseDirectory?.();
    await openDirectoryPromise;
    await expect(driver.loadingTable()).toHaveCount(0);
    await expect(driver.directoryTable()).toBeVisible();
    const loadedDirectoryBox = await driver.directoryCard().boundingBox();
    expect(loadedDirectoryBox).not.toBeNull();
    expect(Math.abs((loadingDirectoryBox?.x ?? 0) - (loadedDirectoryBox?.x ?? 0))).toBeLessThanOrEqual(2);
    expect(
      Math.abs((loadingDirectoryBox?.width ?? 0) - (loadedDirectoryBox?.width ?? 0)),
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs((loadingDirectoryBox?.height ?? 0) - (loadedDirectoryBox?.height ?? 0)),
    ).toBeLessThanOrEqual(2);
    await page.unroute(directoryMatcher);

    let releaseDetail: (() => void) | undefined;
    const detailGate = new Promise<void>((resolve) => {
      releaseDetail = resolve;
    });
    const detailMatcher = (url: URL) => url.pathname === `/api/v1/users/${admin.user.id}`;
    await page.route(
      detailMatcher,
      async (route) => {
        if (route.request().method() === 'GET') {
          await detailGate;
        }
        await route.continue();
      },
      { times: 1 },
    );

    const openDetailPromise = driver.openUser(admin.user.id);
    await expect(driver.detailSkeleton()).toBeVisible();
    const loadingRootBox = await driver.detailRoot().boundingBox();
    const loadingTabsBox = await driver.detailTabs().boundingBox();
    expect(loadingRootBox).not.toBeNull();
    expect(loadingTabsBox).not.toBeNull();

    releaseDetail?.();
    await openDetailPromise;
    await expect(driver.detailSkeleton()).toHaveCount(0);
    await expect(driver.detailReady()).toBeVisible();
    const loadedRootBox = await driver.detailRoot().boundingBox();
    const loadedTabsBox = await driver.detailTabs().boundingBox();
    expect(loadedRootBox).not.toBeNull();
    expect(loadedTabsBox).not.toBeNull();
    expect(Math.abs((loadingRootBox?.x ?? 0) - (loadedRootBox?.x ?? 0))).toBeLessThanOrEqual(2);
    expect(
      Math.abs((loadingRootBox?.width ?? 0) - (loadedRootBox?.width ?? 0)),
    ).toBeLessThanOrEqual(2);
    expect(Math.abs((loadingTabsBox?.x ?? 0) - (loadedTabsBox?.x ?? 0))).toBeLessThanOrEqual(2);
    expect(
      Math.abs((loadingTabsBox?.width ?? 0) - (loadedTabsBox?.width ?? 0)),
    ).toBeLessThanOrEqual(2);
    await page.unroute(detailMatcher);
  });

  test('S11: An admin reopens a closed account, which comes back inactive', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const admin = await scenario.arrangeUser({
      email: 'u-s11-admin@sudosos.test',
      firstName: 'S11Ada',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const viewer = await scenario.arrangeUser({
      email: 'u-s11-viewer@sudosos.test',
      firstName: 'S11Vera',
      lastName: 'Viewer',
      type: 'LOCAL_USER',
    });
    await scenario.arrangeCustomRole({
      email: viewer.user.email,
      roleName: 'S11 User Viewer',
      permissions: ['get:all:User:*'],
    });
    const carla = await scenario.arrangeUser({
      email: 'u-s11-carla@sudosos.test',
      firstName: 'S11Carla',
      lastName: 'Closed',
      type: 'MEMBER',
      balanceCents: 0,
    });
    await scenario.deleteUser(carla.user.email);

    const driver = new BackofficeUsersDriver(page);
    const carlaPath = `/backoffice/users/${carla.user.id}`;
    const viewerToken = await driver.signInAs(
      viewer.credentials.email,
      viewer.credentials.password,
      carlaPath,
    );
    await expect(driver.heading('S11Carla Closed', { level: 1 })).toBeVisible();
    await expect(driver.detailBadges().getByText('Deleted', { exact: true })).toBeVisible();
    await expect(driver.button('Reopen account')).toHaveCount(0);
    const refused = await fetch(`${getVerifyEnv().backendUrl}/users/${carla.user.id}/reopen`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${viewerToken}` },
    });
    expect(refused.status).toBe(403);

    await driver.signInAs(
      admin.credentials.email,
      admin.credentials.password,
      '/backoffice/users?q=S11Carla&deleted=true',
    );
    await driver.userLink('S11Carla Closed').click();
    await expect(driver.heading('S11Carla Closed', { level: 1 })).toBeVisible();

    const traffic = driver.recordDetailedApiTraffic();
    await driver.button('Reopen account').click();
    const dialog = driver.reopenDialog('S11Carla Closed');
    await expect(dialog.getByText('The account comes back inactive.')).toBeVisible();
    await expect(dialog.getByText('Going into debt stays off.')).toBeVisible();
    await expect(dialog.getByText('An NFC card has to be linked again.')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-users-s11-reopen.png');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(driver.detailBadges().getByText('Deleted', { exact: true })).toBeVisible();
    expect(traffic.requests.filter((request) => request.method !== 'GET')).toEqual([]);

    await driver.button('Reopen account').click();
    const reopened = driver.waitForApiResponse('POST', `/users/${carla.user.id}/reopen`);
    await dialog.getByRole('button', { name: 'Reopen account', exact: true }).click();
    expect((await reopened).status()).toBe(200);
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByText('The account is open again. It is still inactive.', { exact: true }),
    ).toBeVisible();
    await expect(driver.detailBadges().getByText('Inactive', { exact: true })).toBeVisible();
    await expect(driver.detailBadges().getByText('Deleted', { exact: true })).toHaveCount(0);
    await expect(driver.button('Reopen account')).toHaveCount(0);
    await expect(driver.switchControl('Allow negative balance')).not.toBeChecked();
    expect((await scenario.inspectUser(carla.user.email)).user).toMatchObject({
      active: false,
      deleted: false,
    });

    await driver.setCheckbox(driver.switchControl('Active'), true);
    const saved = driver.waitForApiResponse('PATCH', `/users/${carla.user.id}`);
    await driver.saveChangesButton().click();
    expect((await saved).status()).toBe(200);
    await expect(driver.detailBadges().getByText('Active', { exact: true })).toBeVisible();
    traffic.stop();
    expect(
      traffic.requests
        .filter((request) => request.method !== 'GET')
        .map((request) => `${request.method} ${request.path}`),
    ).toEqual([`POST /users/${carla.user.id}/reopen`, `PATCH /users/${carla.user.id}`]);
    expect((await scenario.inspectUser(carla.user.email)).user).toMatchObject({
      active: true,
      deleted: false,
    });
  });
});
