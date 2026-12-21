import { expect, test, type Page } from '@playwright/test';
import {
  AccessControlDriver,
  callApiAs,
  type ApiTimelineEvent,
} from '../../drivers/access-control-driver';
import { loginMockViaApi, scenario } from '../../fixtures/scenario';

const DESKTOP = { width: 1440, height: 900 };

const SYSTEM_ROLES = [
  'User',
  'Local User',
  'Buyer',
  'Invoice',
  'AuthorizedBuyer',
  'Point of Sale',
  'Super admin',
  'Seller',
] as const;

const SYSTEM_ROLE_NOTICE =
  'System roles come from SudoSOS itself; their permissions cannot be changed here.';
const NEW_ROLE_HELP =
  'If an AD group with exactly this name is synced, the sync decides who has this role from then on.';
const DUPLICATE_NAME = 'A role with this name already exists.';
const EMPTY_ROLE = 'This role has no permissions.';
const RENAME_WARNING = 'If this role follows an AD group, renaming it stops that.';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function expectSteady(before: Box | null, after: Box | null, dimensions: readonly (keyof Box)[]): void {
  expect(before).not.toBeNull();
  expect(after).not.toBeNull();
  for (const dimension of dimensions) {
    expect(Math.abs((before?.[dimension] ?? 0) - (after?.[dimension] ?? 0))).toBeLessThanOrEqual(2);
  }
}

function isRbacRequest(event: ApiTimelineEvent): boolean {
  return event.kind === 'request' && event.path.startsWith('/rbac');
}

function arrangeSam(email: string) {
  return scenario.arrangeUser({
    email,
    firstName: 'Sam',
    lastName: 'Super',
    type: 'LOCAL_ADMIN',
    testLogin: true,
  });
}

function arrangeMember(email: string, firstName: string, lastName: string) {
  return scenario.arrangeUser({ email, firstName, lastName, type: 'MEMBER' });
}

async function signedInDriver(page: Page, credentials: { email: string; password: string }) {
  await page.setViewportSize(DESKTOP);
  const driver = new AccessControlDriver(page);
  const token = await driver.signInThroughWallet(credentials.email, credentials.password);
  return { driver, token };
}

async function signedInMemberDriver(page: Page, member: { user: { id: number } }) {
  await page.setViewportSize(DESKTOP);
  const driver = new AccessControlDriver(page);
  const token = await driver.signInMemberThroughWallet(member.user.id);
  return { driver, token };
}

test.describe('backoffice/access-control', () => {
  test.describe.configure({ timeout: 90_000 });

  test.beforeEach(async () => {
    await scenario.reset();
  });

  test('S1: an admin sees every role and tells system roles from custom ones', async ({ page }) => {
    const sam = await arrangeSam('ac-s1-sam@sudosos.test');
    await scenario.accessRole({ name: 'Bar committee' });
    const { driver } = await signedInDriver(page, sam.credentials);

    const linkNames = await driver.sidebarLinkNames();
    expect(linkNames).toContain('Users');
    expect(linkNames.indexOf('Access control')).toBe(linkNames.indexOf('Users') + 1);
    const navText = (await driver.sidebarNav().textContent()) ?? '';
    expect(navText.indexOf('People & Access')).toBeGreaterThanOrEqual(0);
    expect(navText.indexOf('People & Access')).toBeLessThan(navText.indexOf('Users'));

    const traffic = driver.recordApiTimeline();
    await driver.openFromSidebar();
    expect(driver.pathname()).toBe('/backoffice/access-control');
    await expect(driver.sidebarLink('Access control')).toHaveAttribute('aria-current', 'page');
    await expect(driver.columnHeader('Name')).toBeVisible();
    await expect(driver.columnHeader('Kind')).toBeVisible();

    for (const name of SYSTEM_ROLES) {
      const row = driver.roleRow(name);
      await expect(row).toHaveCount(1);
      await expect(driver.rowCell(row, 'System')).toBeVisible();
      await expect(driver.rowCell(row, 'Custom')).toHaveCount(0);
    }

    const barCommittee = driver.roleRow('Bar committee');
    await expect(barCommittee).toHaveCount(1);
    await expect(driver.rowCell(barCommittee, 'Custom')).toBeVisible();
    await expect(driver.rowCell(barCommittee, 'System')).toHaveCount(0);

    const expectedOrder = [...SYSTEM_ROLES, 'Bar committee'].sort((a, b) => a.localeCompare(b, 'en'));
    const rows = driver.rolesTable().getByRole('row').filter({ has: page.getByRole('cell') });
    const rowCount = await rows.count();
    const shownNames: string[] = [];
    for (let index = 0; index < rowCount; index++) {
      shownNames.push(((await rows.nth(index).getByRole('cell').first().textContent()) ?? '').trim());
    }
    expect(shownNames.filter((name) => expectedOrder.includes(name))).toEqual(expectedOrder);

    await driver.saveProofScreenshot('backoffice-access-control-s1-role-list.png');
    traffic.stop();

    const requests = traffic.events.filter((event) => event.kind === 'request');
    expect(requests.filter((event) => event.method !== 'GET')).toEqual([]);
    expect(requests.some((event) => event.path === '/rbac/roles')).toBe(true);
    expect(
      traffic.events.filter((event) => event.kind === 'response' && (event.status ?? 0) >= 400),
    ).toEqual([]);
  });

  test('S2: an admin reads a system role but cannot change its permissions', async ({ page }) => {
    const sam = await arrangeSam('ac-s2-sam@sudosos.test');
    const { driver, token } = await signedInDriver(page, sam.credentials);

    await driver.openFromSidebar();
    const traffic = driver.recordApiTimeline();
    const roleId = await driver.openRoleFromList('Point of Sale');

    await expect(driver.main().getByText('System', { exact: true })).toBeVisible();
    await expect(driver.main().getByText(SYSTEM_ROLE_NOTICE, { exact: true })).toBeVisible();
    await expect(driver.tab('Permissions')).toHaveAttribute('aria-selected', 'true');
    const permissions = driver.permissionsTable();
    await expect(permissions).toBeVisible();
    for (const resource of ['Balance', 'Container', 'Product', 'Transaction']) {
      await expect(permissions).toContainText(resource);
    }
    await expect(permissions).toContainText("Everyone's");
    await expect(permissions).toContainText('Their own');
    await expect(permissions).toContainText('All fields');

    await expect(driver.renameButton()).toHaveCount(0);
    await expect(driver.deleteButton()).toHaveCount(0);
    await expect(driver.addPermissionButton()).toHaveCount(0);
    await expect(driver.removePermissionButtons()).toHaveCount(0);

    await driver.saveProofScreenshot('backoffice-access-control-s2-system-role.png');
    traffic.stop();
    expect(
      traffic.events.filter((event) => event.kind === 'request' && event.method !== 'GET'),
    ).toEqual([]);

    const directPatch = await callApiAs(token, 'PATCH', `/rbac/roles/${roleId}`, {
      name: 'Point of Sale renamed',
    });
    expect(directPatch.status).toBe(400);
    expect(JSON.stringify(directPatch.body)).toContain('SYSTEM_DEFAULT_ROLE');
    const inspected = await scenario.inspectRole('Point of Sale');
    expect(inspected?.id).toBe(roleId);
    expect(inspected?.systemDefault).toBe(true);
  });

  test('S3: an admin creates a custom role and a taken name is refused', async ({ page }) => {
    const sam = await arrangeSam('ac-s3-sam@sudosos.test');
    const { driver } = await signedInDriver(page, sam.credentials);

    await driver.openFromSidebar();
    const traffic = driver.recordApiTimeline();

    const createDialog = await driver.openNewRoleDialog();
    await expect(createDialog).toContainText(NEW_ROLE_HELP);
    await driver.dialogNameField(createDialog).fill('Treasurer');
    await driver.saveProofScreenshot('backoffice-access-control-s3-new-role-dialog.png');
    const created = await driver.submitDialog(createDialog, 'Create role', 'POST', '/rbac/roles');
    expect(created.status()).toBe(200);

    await expect(driver.roleHeading('Treasurer')).toBeVisible();
    await expect(driver.main().getByText(EMPTY_ROLE, { exact: true })).toBeVisible();

    await driver.backLink().click();
    await expect(driver.listHeading()).toBeVisible();
    await expect(driver.roleRow('Treasurer')).toHaveCount(1);

    const duplicateDialog = await driver.openNewRoleDialog();
    const nameField = driver.dialogNameField(duplicateDialog);
    await nameField.fill('treasurer');
    await nameField.press('Enter');
    await expect(duplicateDialog).toContainText(DUPLICATE_NAME);
    await expect(nameField).toHaveValue('treasurer');
    await expect(duplicateDialog).toBeVisible();
    traffic.stop();

    const posts = traffic.events.filter(
      (event) => event.kind === 'request' && event.method === 'POST' && event.path === '/rbac/roles',
    );
    expect(posts).toHaveLength(1);

    const inspected = await scenario.inspectRole('Treasurer');
    expect(inspected).not.toBeNull();
    expect(inspected?.systemDefault).toBe(false);
    expect(inspected?.permissions).toEqual([]);
    expect(inspected?.userIds).toEqual([]);
  });

  test('S8: renaming a custom role keeps it for everyone who has it', async ({ page }) => {
    const sam = await arrangeSam('ac-s8-sam@sudosos.test');
    const anna = await arrangeMember('ac-s8-anna@sudosos.test', 'Anna', 'Treasurer');
    const treasurer = await scenario.arrangeCustomRole({
      email: anna.user.email,
      roleName: 'Treasurer',
      permissions: ['get:all:Invoice:*'],
    });
    const annaToken = (await loginMockViaApi(anna.user.id)).token;
    expect((await callApiAs(annaToken, 'GET', '/invoices')).status).toBe(200);

    const { driver } = await signedInDriver(page, sam.credentials);
    await driver.openRole(treasurer.role.id);
    await expect(driver.roleHeading('Treasurer')).toBeVisible();
    await expect(driver.main().getByText('Custom', { exact: true })).toBeVisible();
    await expect(driver.tab('Permissions')).toHaveAttribute('aria-selected', 'true');
    const permissions = driver.permissionsTable();
    await expect(permissions).toContainText('Invoice');
    await expect(permissions).toContainText("Everyone's");
    await expect(permissions).toContainText('All fields');
    await driver.saveProofScreenshot('backoffice-access-control-s8-custom-role-permissions.png');

    const renameDialog = await driver.openRenameDialog();
    const nameField = driver.dialogNameField(renameDialog);
    await expect(nameField).toHaveValue('Treasurer');
    await expect(driver.dialogButton(renameDialog, 'Rename')).toBeDisabled();
    await expect(renameDialog).toContainText(RENAME_WARNING);
    await nameField.fill('Treasury');
    await expect(driver.dialogButton(renameDialog, 'Rename')).toBeEnabled();
    await driver.saveProofScreenshot('backoffice-access-control-s8-rename-dialog.png');
    const renamed = await driver.submitDialog(
      renameDialog,
      'Rename',
      'PATCH',
      `/rbac/roles/${treasurer.role.id}`,
    );
    expect(renamed.status()).toBe(200);
    await expect(driver.renameDialog()).toHaveCount(0);
    await expect(driver.roleHeading('Treasury')).toBeVisible();

    expect((await callApiAs(annaToken, 'GET', '/invoices')).status).toBe(200);

    expect(await scenario.inspectRole('Treasurer')).toBeNull();
    const treasury = await scenario.inspectRole('Treasury');
    expect(treasury?.id).toBe(treasurer.role.id);
    expect(treasury?.permissions).toEqual([
      { action: 'get', relation: 'all', entity: 'Invoice', attributes: ['*'] },
    ]);
    expect(treasury?.userIds).toEqual([anna.user.id]);
  });

  test('S9: deleting a custom role removes it from everyone who had it', async ({ page }) => {
    const sam = await arrangeSam('ac-s9-sam@sudosos.test');
    const anna = await arrangeMember('ac-s9-anna@sudosos.test', 'Anna', 'Treasury');
    const treasury = await scenario.arrangeCustomRole({
      email: anna.user.email,
      roleName: 'Treasury',
      permissions: ['get:all:Invoice:*'],
    });
    const annaToken = (await loginMockViaApi(anna.user.id)).token;
    expect((await callApiAs(annaToken, 'GET', '/invoices')).status).toBe(200);

    const { driver } = await signedInDriver(page, sam.credentials);
    await driver.openFromSidebar();
    const roleId = await driver.openRoleFromList('Treasury');
    expect(roleId).toBe(treasury.role.id);

    const deleteDialog = await driver.openDeleteDialog('Treasury');
    await expect(deleteDialog).toContainText(
      '1 person given this role directly loses it right away, along with its 1 permission. Deleted accounts that held it lose it too. This cannot be undone.',
    );
    await expect(driver.dialogButton(deleteDialog, 'Cancel')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-access-control-s9-delete-dialog.png');

    const rolePath = `/rbac/roles/${roleId}`;
    const traffic = driver.recordApiTimeline();
    const deleted = await driver.submitDialog(deleteDialog, 'Delete role', 'DELETE', rolePath);
    expect(deleted.status()).toBe(204);
    await expect(driver.listHeading()).toBeVisible();
    await expect(driver.roleRow('Super admin')).toHaveCount(1);
    expect(driver.pathname()).toBe('/backoffice/access-control');
    await expect(driver.roleRow('Treasury')).toHaveCount(0);
    await driver.settle();
    traffic.stop();

    const deleteAnswered = traffic.events.findIndex(
      (event) => event.kind === 'response' && event.method === 'DELETE' && event.path === rolePath,
    );
    expect(deleteAnswered).toBeGreaterThanOrEqual(0);
    expect(
      traffic.events
        .slice(deleteAnswered + 1)
        .filter(
          (event) =>
            event.kind === 'request' &&
            event.method === 'GET' &&
            (event.path === rolePath || event.path === `${rolePath}/users`),
        ),
    ).toEqual([]);

    expect(await scenario.inspectRole('Treasury')).toBeNull();
    expect((await callApiAs(annaToken, 'GET', '/invoices')).status).toBe(403);
    const annaRoles = await callApiAs(annaToken, 'GET', `/users/${anna.user.id}/roles`);
    expect(annaRoles.status).toBe(200);
    expect(JSON.stringify(annaRoles.body)).not.toContain('Treasury');
  });

  test('S11: a committee member cannot open access control', async ({ page }) => {
    const carl = await arrangeMember('ac-s11-carl@sudosos.test', 'Carl', 'Committee');
    await scenario.arrangeOrganMember({ email: carl.user.email, organName: 'BAC' });
    const { driver } = await signedInMemberDriver(page, carl);

    await expect(driver.sidebarLink('Users')).toBeVisible();
    await expect(driver.sidebarLink('Access control')).toHaveCount(0);

    const traffic = driver.recordApiTimeline();
    await driver.openList();
    await expect(driver.notFoundHeading()).toBeVisible();
    await expect(driver.backToOverviewLink()).toBeVisible();
    await expect(driver.sidebarNav()).toBeVisible();
    await expect(driver.sidebarLink('Users')).toBeVisible();
    await expect(driver.sidebarLink('Access control')).toHaveCount(0);
    await driver.saveProofScreenshot('backoffice-access-control-s11-not-found.png');

    await driver.openRole(1);
    await expect(driver.notFoundHeading()).toBeVisible();
    await expect(driver.backToOverviewLink()).toBeVisible();
    await expect(driver.sidebarNav()).toBeVisible();
    await driver.settle();
    traffic.stop();

    expect(traffic.events.filter(isRbacRequest)).toEqual([]);
  });

  test('S13: the role pages keep their size while loading', async ({ page }) => {
    const sam = await arrangeSam('ac-s13-sam@sudosos.test');
    const superAdmin = await scenario.inspectRole('Super admin');
    if (!superAdmin) {
      throw new Error('The dev seed has no Super admin role');
    }
    const { driver } = await signedInDriver(page, sam.credentials);

    const heldList = await driver.holdRoleReads();
    const openingList = driver.openList();
    await expect(driver.listHeading()).toBeVisible();
    await expect(driver.columnHeader('Name')).toBeVisible();
    await expect(driver.columnHeader('Kind')).toBeVisible();
    await expect(driver.loadingStatus()).toHaveCount(1);
    await expect(driver.roleRow('Super admin')).toHaveCount(0);
    const loadingHeadingBox = await driver.listHeading().boundingBox();
    const loadingTableBox = await driver.rolesTable().boundingBox();

    heldList.release();
    await openingList;
    await expect(driver.roleRow('Super admin')).toHaveCount(1);
    await expect(driver.loadingStatus()).toHaveCount(0);
    expectSteady(loadingHeadingBox, await driver.listHeading().boundingBox(), ['x', 'y', 'width', 'height']);
    expectSteady(loadingTableBox, await driver.rolesTable().boundingBox(), ['x', 'y', 'width']);
    await heldList.dispose();

    const heldRole = await driver.holdRoleReads();
    const openingRole = driver.openRole(superAdmin.id);
    await expect(driver.backLink()).toBeVisible();
    await expect(driver.tab('Permissions')).toBeVisible();
    await expect(driver.loadingStatus()).toHaveCount(1);
    await expect(driver.roleHeading('Super admin')).toHaveCount(0);
    const loadingBackLinkBox = await driver.backLink().boundingBox();
    const loadingTabsBox = await driver.tabList().boundingBox();

    heldRole.release();
    await openingRole;
    await expect(driver.roleHeading('Super admin')).toBeVisible();
    await expect(driver.permissionsTable()).toBeVisible();
    await expect(driver.loadingStatus()).toHaveCount(0);
    expectSteady(loadingBackLinkBox, await driver.backLink().boundingBox(), ['x', 'y', 'width', 'height']);
    expectSteady(loadingTabsBox, await driver.tabList().boundingBox(), ['x', 'y', 'width', 'height']);
    await heldRole.dispose();
  });
});
