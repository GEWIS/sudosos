import { expect, test, type Page } from '@playwright/test';
import {
  AccessControlDriver,
  callApiAs,
  type ApiTimelineEvent,
} from '../../drivers/access-control-driver';
import { WalletSessionDriver } from '../../drivers/session-drivers';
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
  "System roles' permissions cannot be changed.";
const NEW_ROLE_HELP =
  'If an AD group with exactly this name is synced, the sync decides who has this role from then on.';
const DUPLICATE_NAME = 'A role with this name already exists.';
const EMPTY_ROLE = 'This role has no permissions.';
const RENAME_WARNING = 'Renaming stops the sync with an AD group.';
const MANAGEMENT_LOCKOUT =
  'This would leave nobody able to manage roles. Give another role this permission first.';
const DUPLICATE_PERMISSION = 'This role already has this permission.';
const PERMISSION_CHANGED = 'Saved. This applies right away.';
const SAVE_FAILED = 'That did not save. Check your connection and try again.';
const NOBODY_ASSIGNED = 'Nobody has been given this role directly.';
const ASSIGNED_TAIL =
  'gets this role within 30 minutes.';
const REMOVED_TAIL =
  'loses this role within 30 minutes.';
const REMOVE_PERMISSION_TAIL = 'Everyone with this role loses it right away.';
const IMMEDIATE_LOCKOUT = /This removes your own access to .+ right away\./;
const IMMEDIATE_LOCKOUT_TAIL = 'You may not be able to undo it. Continue?';

const S10_ADMINS_PERMISSIONS = [
  'get:all:Role:*',
  'create:all:Role:*',
  'update:all:Role:*',
  'delete:all:Role:*',
  'create:all:Permission:*',
  'delete:all:Permission:*',
  'create:all:Roles:*',
  'delete:all:Roles:*',
  'get:all:User:*',
] as const;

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

function isBackgroundPing(event: ApiTimelineEvent): boolean {
  return event.method === 'GET' && event.path === '/ping';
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

async function arrangeBeaManagingRoles(email: string) {
  const bea = await arrangeMember(email, 'Bea', 'Admin');
  const admins = await scenario.arrangeCustomRole({
    email: bea.user.email,
    roleName: 'Admins',
    permissions: S10_ADMINS_PERMISSIONS,
  });
  return { bea, admins };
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

    const directPatch = await callApiAs(token, 'PUT', `/rbac/roles/${roleId}`, {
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
    expect(created.status()).toBe(201);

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

  test('S4: a permission given to a custom role works at once for its holders', async ({ page }) => {
    const sam = await arrangeSam('ac-s4-sam@sudosos.test');
    const anna = await arrangeMember('ac-s4-anna@sudosos.test', 'Anna', 'Treasurer');
    const treasurer = await scenario.arrangeCustomRole({
      email: anna.user.email,
      roleName: 'Treasurer',
    });
    const annaToken = (await loginMockViaApi(anna.user.id)).token;
    expect((await callApiAs(annaToken, 'GET', '/invoices')).status).toBe(403);

    const { driver } = await signedInDriver(page, sam.credentials);
    await driver.openRole(treasurer.role.id);
    await expect(driver.main().getByText(EMPTY_ROLE, { exact: true })).toBeVisible();

    const permissionsPath = `/rbac/roles/${treasurer.role.id}/permissions`;
    const permissionLabel = "Get · Everyone's · Invoice";
    const addDialog = await driver.openAddPermissionDialog();
    await driver.pickPermission(addDialog, { resource: 'Invoice', action: 'Get', scope: "Everyone's" });
    await expect(driver.dialogRadio(addDialog, 'All fields')).toBeChecked();
    await driver.saveProofScreenshot('backoffice-access-control-s4-add-permission-dialog.png');
    const added = await driver.submitDialog(addDialog, 'Add', 'POST', permissionsPath);
    expect(added.status()).toBe(201);

    await expect(driver.addPermissionDialog()).toHaveCount(0);
    await expect(driver.main().getByText(PERMISSION_CHANGED, { exact: true })).toBeVisible();
    await expect(driver.permissionsTable()).toContainText('Invoice');
    await expect(driver.permissionsTable()).toContainText('All fields');
    await expect(driver.removePermissionButton(permissionLabel)).toBeVisible();
    await driver.saveProofScreenshot('backoffice-access-control-s4-permission-added.png');

    expect((await callApiAs(annaToken, 'GET', '/invoices')).status).toBe(200);
    const withPermission = await scenario.inspectRole('Treasurer');
    expect(withPermission?.permissions).toEqual([
      { action: 'get', relation: 'all', entity: 'Invoice', attributes: ['*'] },
    ]);
    expect(withPermission?.userIds).toEqual([anna.user.id]);

    const removeConfirm = await driver.openRemovePermissionConfirm(
      `Remove ${permissionLabel} from Treasurer?`,
      permissionLabel,
    );
    const removed = await driver.submitDialog(
      removeConfirm,
      'Remove',
      'DELETE',
      `${permissionsPath}/Invoice/get/all`,
    );
    expect(removed.status()).toBe(204);
    await expect(driver.main().getByText(EMPTY_ROLE, { exact: true })).toBeVisible();
    await expect(driver.main().getByText(PERMISSION_CHANGED, { exact: true })).toBeVisible();

    const refused = await callApiAs(annaToken, 'GET', '/invoices');
    expect(refused.status).toBe(403);
    expect(JSON.stringify(refused.body)).toContain('INSUFFICIENT_PERMISSIONS');
    const withoutPermission = await scenario.inspectRole('Treasurer');
    expect(withoutPermission?.permissions).toEqual([]);
    expect(withoutPermission?.userIds).toEqual([anna.user.id]);
  });

  test('S5: a permission the role already has is refused', async ({ page }) => {
    const sam = await arrangeSam('ac-s5-sam@sudosos.test');
    const treasurer = await scenario.accessRole({
      name: 'Treasurer',
      permissions: ['get:all:Invoice:*'],
    });
    const before = await scenario.inspectRole('Treasurer');
    const { driver } = await signedInDriver(page, sam.credentials);
    await driver.openRole(treasurer.id);
    await expect(driver.permissionsTable()).toContainText('Invoice');

    const traffic = driver.recordApiTimeline();
    const addDialog = await driver.openAddPermissionDialog();
    await driver.pickPermission(addDialog, { resource: 'Invoice', action: 'Get', scope: "Everyone's" });
    await expect(addDialog.getByText(DUPLICATE_PERMISSION, { exact: true })).toBeVisible();
    await expect(driver.dialogButton(addDialog, 'Add')).toBeDisabled();
    await driver.saveProofScreenshot('backoffice-access-control-s5-duplicate-permission.png');
    await driver.cancelDialog(addDialog);
    await driver.settle();
    traffic.stop();

    expect(
      traffic.events.filter((event) => event.kind === 'request' && event.method === 'POST'),
    ).toEqual([]);
    expect(before?.permissions).toEqual([
      { action: 'get', relation: 'all', entity: 'Invoice', attributes: ['*'] },
    ]);
    expect(await scenario.inspectRole('Treasurer')).toEqual(before);
  });

  test('S6: an admin assigns a member to a custom role and removes them', async ({ page }) => {
    const sam = await arrangeSam('ac-s6-sam@sudosos.test');
    const anna = await arrangeMember('ac-s6-anna@sudosos.test', 'Anna', 'Treasurer');
    await scenario.profileMember({ email: anna.user.email, memberId: 7001 });
    const treasurer = await scenario.accessRole({
      name: 'Treasurer',
      permissions: ['get:all:Invoice:*'],
    });
    const { driver } = await signedInDriver(page, sam.credentials);
    await driver.openRole(treasurer.id);

    const traffic = driver.recordApiTimeline();
    await driver.openPeopleTab();
    await expect(driver.main().getByText(NOBODY_ASSIGNED, { exact: true })).toBeVisible();

    const assignDialog = await driver.openAssignDialog('Treasurer');
    await driver.pickPerson(assignDialog, '7001', 'Anna Treasurer');
    await driver.saveProofScreenshot('backoffice-access-control-s6-assign-dialog.png');
    const assigned = await driver.submitDialog(
      assignDialog,
      'Assign',
      'POST',
      `/users/${anna.user.id}/roles`,
    );
    expect(assigned.status()).toBe(204);

    const annaRow = driver.personRow('Anna Treasurer');
    await expect(annaRow).toHaveCount(1);
    await expect(annaRow).toContainText('7001');
    await expect(driver.status(`Anna Treasurer ${ASSIGNED_TAIL}`)).toBeVisible();
    await driver.saveProofScreenshot('backoffice-access-control-s6-people.png');
    expect((await scenario.inspectRole('Treasurer'))?.userIds).toEqual([anna.user.id]);

    const removeConfirm = await driver.openRemovePersonConfirm(
      'Anna Treasurer',
      'Remove Treasurer from Anna Treasurer? They lose it within 30 minutes.',
    );
    await driver.saveProofScreenshot('backoffice-access-control-s6-remove-person-dialog.png');
    const removed = await driver.submitDialog(
      removeConfirm,
      'Remove',
      'DELETE',
      `/users/${anna.user.id}/roles/${treasurer.id}`,
    );
    expect(removed.status()).toBe(204);
    await expect(driver.main().getByText(NOBODY_ASSIGNED, { exact: true })).toBeVisible();
    await expect(driver.status(`Anna Treasurer ${REMOVED_TAIL}`)).toBeVisible();
    traffic.stop();

    expect(
      traffic.events.some(
        (event) =>
          event.kind === 'request' &&
          event.method === 'GET' &&
          event.path === `/rbac/roles/${treasurer.id}/users`,
      ),
    ).toBe(true);
    expect((await scenario.inspectRole('Treasurer'))?.userIds).toEqual([]);
  });

  test('S7: a new assignment reaches the member without a new sign-in', async ({ browser, page }) => {
    const sam = await arrangeSam('ac-s7-sam@sudosos.test');
    const anna = await arrangeMember('ac-s7-anna@sudosos.test', 'Anna', 'Treasurer');
    await scenario.profileMember({ email: anna.user.email, memberId: 7001 });
    const treasurer = await scenario.accessRole({
      name: 'Treasurer',
      permissions: ['get:all:Invoice:*'],
    });

    const annaContext = await browser.newContext();
    try {
      const annaPage = await annaContext.newPage();
      const wallet = new WalletSessionDriver(annaPage);
      await wallet.signInMock(anna.user.id);
      await expect(wallet.heading('Your balance')).toBeVisible();
      const tokenBefore = await wallet.storedToken();
      if (!tokenBefore) throw new Error('Anna has no stored token after signing in');
      expect((await wallet.decodedToken())?.roles).not.toContain('Treasurer');

      const { driver } = await signedInDriver(page, sam.credentials);
      await driver.openRole(treasurer.id);
      await driver.openPeopleTab();
      const assignDialog = await driver.openAssignDialog('Treasurer');
      await driver.pickPerson(assignDialog, '7001', 'Anna Treasurer');
      const assigned = await driver.submitDialog(
        assignDialog,
        'Assign',
        'POST',
        `/users/${anna.user.id}/roles`,
      );
      expect(assigned.status()).toBe(204);
      await expect(driver.status(`Anna Treasurer ${ASSIGNED_TAIL}`)).toBeVisible();
      await driver.saveProofScreenshot('backoffice-access-control-s7-assigned.png');
      expect((await callApiAs(tokenBefore, 'GET', '/invoices')).status).toBe(403);

      await annaPage.reload();
      await expect(wallet.heading('Your balance')).toBeVisible();
      await expect
        .poll(async () => (await wallet.decodedToken())?.roles ?? [])
        .toContain('Treasurer');
      const tokenAfter = await wallet.storedToken();
      if (!tokenAfter) throw new Error('Anna was signed out by the reload');
      expect((await callApiAs(tokenAfter, 'GET', '/invoices')).status).toBe(200);
    } finally {
      await annaContext.close();
    }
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
    await expect(driver.breadcrumb().getByRole('link')).toHaveText(['Access control']);
    await expect(driver.breadcrumb().locator('[aria-current="page"]')).toHaveText('Treasurer');
    await expect(driver.main().getByText('Custom', { exact: true })).toBeVisible();
    await expect(driver.tab('Permissions')).toHaveAttribute('aria-selected', 'true');
    const permissions = driver.permissionsTable();
    await expect(permissions).toContainText('Invoice');
    await expect(permissions).toContainText("Everyone's");
    await expect(permissions).toContainText('All fields');
    await driver.saveProofScreenshot('backoffice-access-control-s8-custom-role-permissions.png');

    const cancelTraffic = driver.recordApiTimeline();
    const removeConfirm = await driver.openRemovePermissionConfirm(/Remove .+ from Treasurer\?/);
    await expect(removeConfirm).toContainText(REMOVE_PERMISSION_TAIL);
    await expect(driver.dialogButton(removeConfirm, 'Remove')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-access-control-s8-remove-permission-dialog.png');
    await driver.cancelDialog(removeConfirm);
    cancelTraffic.stop();
    expect(cancelTraffic.events.filter((event) => !isBackgroundPing(event))).toEqual([]);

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
      'PUT',
      `/rbac/roles/${treasurer.role.id}`,
    );
    expect(renamed.status()).toBe(200);
    await expect(driver.renameDialog()).toHaveCount(0);
    await expect(driver.roleHeading('Treasury')).toBeVisible();
    await expect(driver.breadcrumb().locator('[aria-current="page"]')).toHaveText('Treasury');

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
      '1 person given this role directly loses it right away, along with its 1 permission. This cannot be undone.',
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

  test('S10: a member with a custom admin role manages roles', async ({ page }) => {
    const { bea } = await arrangeBeaManagingRoles('ac-s10-bea@sudosos.test');
    const anna = await arrangeMember('ac-s10-anna@sudosos.test', 'Anna', 'Helper');
    await scenario.profileMember({ email: anna.user.email, memberId: 7001 });
    const { driver } = await signedInMemberDriver(page, bea);

    await driver.openFromSidebar();
    const createDialog = await driver.openNewRoleDialog();
    await driver.dialogNameField(createDialog).fill('Bar helpers');
    const created = await driver.submitDialog(createDialog, 'Create role', 'POST', '/rbac/roles');
    expect(created.status()).toBe(201);
    await expect(driver.roleHeading('Bar helpers')).toBeVisible();
    await expect(driver.renameButton()).toBeVisible();
    await expect(driver.deleteButton()).toBeVisible();
    await expect(driver.addPermissionButton()).toBeVisible();
    const roleId = driver.roleIdFromUrl();

    await driver.openPeopleTab();
    const assignDialog = await driver.openAssignDialog('Bar helpers');
    await driver.pickPerson(assignDialog, '7001', 'Anna Helper');
    const assigned = await driver.submitDialog(
      assignDialog,
      'Assign',
      'POST',
      `/users/${anna.user.id}/roles`,
    );
    expect(assigned.status()).toBe(204);
    await expect(driver.personRow('Anna Helper')).toHaveCount(1);
    await expect(driver.status(`Anna Helper ${ASSIGNED_TAIL}`)).toBeVisible();
    await driver.saveProofScreenshot('backoffice-access-control-s10-member-admin.png');
    const withAnna = await scenario.inspectRole('Bar helpers');
    expect(withAnna?.id).toBe(roleId);
    expect(withAnna?.permissions).toEqual([]);
    expect(withAnna?.userIds).toEqual([anna.user.id]);

    const removeConfirm = await driver.openRemovePersonConfirm(
      'Anna Helper',
      'Remove Bar helpers from Anna Helper?',
    );
    const removed = await driver.submitDialog(
      removeConfirm,
      'Remove',
      'DELETE',
      `/users/${anna.user.id}/roles/${roleId}`,
    );
    expect(removed.status()).toBe(204);
    await expect(driver.main().getByText(NOBODY_ASSIGNED, { exact: true })).toBeVisible();
    expect((await scenario.inspectRole('Bar helpers'))?.userIds).toEqual([]);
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

  test('S12: an admin is warned before taking away their own access', async ({ browser, page }) => {
    const { bea, admins } = await arrangeBeaManagingRoles('ac-s12-bea@sudosos.test');
    const beaContext = await browser.newContext();
    try {
      const { driver: beaDriver } = await signedInMemberDriver(await beaContext.newPage(), bea);
      await beaDriver.openRole(admins.role.id);
      await beaDriver.openPeopleTab();
      await expect(beaDriver.personRow('Bea Admin')).toHaveCount(1);
      const beaTraffic = beaDriver.recordApiTimeline();
      const beaConfirm = await beaDriver.openRemovePersonConfirm('Bea Admin', IMMEDIATE_LOCKOUT);
      await expect(beaConfirm).toContainText(IMMEDIATE_LOCKOUT_TAIL);
      await expect(beaDriver.dialogButton(beaConfirm, 'Remove my access')).toBeVisible();
      await beaDriver.saveProofScreenshot('backoffice-access-control-s12-remove-yourself.png');
      await beaDriver.cancelDialog(beaConfirm);
      beaTraffic.stop();
      expect(beaTraffic.events.filter((event) => !isBackgroundPing(event))).toEqual([]);
      expect((await scenario.inspectRole('Admins'))?.userIds).toEqual([bea.user.id]);
    } finally {
      await beaContext.close();
    }
    const dana = await arrangeMember('ac-s12-dana@sudosos.test', 'Dana', 'Keeper');
    await scenario.arrangeOrganMember({ email: dana.user.email, organName: 'BAC' });
    const keepers = await scenario.arrangeCustomRole({
      email: dana.user.email,
      roleName: 'Permission keepers',
      permissions: ['get:all:Role:*', 'delete:all:Permission:*'],
    });
    const removedPermission = "Delete · Everyone's · Permission";
    const { driver } = await signedInMemberDriver(page, dana);

    await expect(driver.sidebarLink('Users')).toBeVisible();
    await driver.openFromSidebar();
    const roleId = await driver.openRoleFromList('Permission keepers');
    expect(roleId).toBe(keepers.role.id);
    await expect(driver.addPermissionButton()).toHaveCount(0);
    await expect(driver.removePermissionButtons()).toHaveCount(2);

    const cancelTraffic = driver.recordApiTimeline();
    const lockoutConfirm = await driver.openRemovePermissionConfirm(IMMEDIATE_LOCKOUT, removedPermission);
    await expect(lockoutConfirm).toContainText(IMMEDIATE_LOCKOUT_TAIL);
    await expect(driver.dialogButton(lockoutConfirm, 'Remove my access')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-access-control-s12-immediate-self-lockout.png');
    await driver.cancelDialog(lockoutConfirm);
    cancelTraffic.stop();
    expect(cancelTraffic.events.filter((event) => !isBackgroundPing(event))).toEqual([]);
    expect((await scenario.inspectRole('Permission keepers'))?.permissions).toHaveLength(2);

    const removalPath = `/rbac/roles/${roleId}/permissions/Permission/delete/all`;
    const traffic = driver.recordApiTimeline();
    const confirmAgain = await driver.openRemovePermissionConfirm(IMMEDIATE_LOCKOUT, removedPermission);
    const [removal, refresh] = await Promise.all([
      driver.waitForApiResponse('DELETE', removalPath),
      driver.waitForApiResponse('GET', '/authentication/refresh-token'),
      driver.dialogButton(confirmAgain, 'Remove my access').click(),
    ]);
    expect(removal.status()).toBe(204);
    expect(refresh.status()).toBe(200);

    await expect(driver.sidebarLink('Access control')).toHaveCount(0);
    await expect(driver.sidebarLink('Users')).toBeVisible();
    await expect(driver.notFoundHeading()).toBeVisible();
    await expect(driver.backToOverviewLink()).toBeVisible();
    await driver.settle();
    traffic.stop();

    const events = traffic.events;
    const removalRequests = events.filter(
      (event) => event.kind === 'request' && event.method === 'DELETE' && event.path === removalPath,
    );
    expect(removalRequests).toHaveLength(1);
    const removalAnswered = events.findIndex(
      (event) => event.kind === 'response' && event.method === 'DELETE' && event.path === removalPath,
    );
    const refreshSent = events.findIndex(
      (event) => event.kind === 'request' && event.path === '/authentication/refresh-token',
    );
    const refreshAnswered = events.findIndex(
      (event) =>
        event.kind === 'response' &&
        event.path === '/authentication/refresh-token' &&
        event.status === 200,
    );
    expect(removalAnswered).toBeGreaterThanOrEqual(0);
    expect(refreshSent).toBeGreaterThan(removalAnswered);
    expect(refreshAnswered).toBeGreaterThan(refreshSent);
    expect(events.slice(refreshAnswered + 1).filter(isRbacRequest)).toEqual([]);

    const inspected = await scenario.inspectRole('Permission keepers');
    expect(inspected?.permissions).toEqual([
      { action: 'get', relation: 'all', entity: 'Role', attributes: ['*'] },
    ]);
    expect(inspected?.userIds).toEqual([dana.user.id]);
  });

  test('S17: the server refuses a change that would leave nobody able to manage roles', async ({
    page,
  }) => {
    const { bea, admins } = await arrangeBeaManagingRoles('ac-s17-bea@sudosos.test');
    const before = await scenario.inspectRole('Admins');
    expect(before?.userIds).toEqual([bea.user.id]);
    const { driver } = await signedInMemberDriver(page, bea);

    await driver.openFromSidebar();
    const roleId = await driver.openRoleFromList('Admins');
    expect(roleId).toBe(admins.role.id);

    const permissionLabel = "Create · Everyone's · Roles";
    const removalPath = `/rbac/roles/${roleId}/permissions/Roles/create/all`;
    const traffic = driver.recordApiTimeline();
    const lockoutConfirm = await driver.openRemovePermissionConfirm(IMMEDIATE_LOCKOUT, permissionLabel);
    await expect(lockoutConfirm).toContainText(IMMEDIATE_LOCKOUT_TAIL);
    const [removal] = await Promise.all([
      driver.waitForApiResponse('DELETE', removalPath),
      driver.dialogButton(lockoutConfirm, 'Remove my access').click(),
    ]);
    expect(removal.status()).toBe(409);
    expect(await removal.json()).toMatchObject({ code: 'ROLE_MANAGEMENT_LOCKOUT' });

    const removeDialog = driver.confirmDialog(MANAGEMENT_LOCKOUT);
    await expect(removeDialog.getByRole('alert')).toContainText(MANAGEMENT_LOCKOUT);
    await driver.saveProofScreenshot('backoffice-access-control-s17-management-lockout.png');
    await driver.settle();
    traffic.stop();
    await driver.cancelDialog(removeDialog);

    expect(
      traffic.events.filter(
        (event) => event.kind === 'request' && event.method === 'DELETE' && event.path === removalPath,
      ),
    ).toHaveLength(1);
    expect(
      traffic.events.filter(
        (event) => event.kind === 'request' && event.path === '/authentication/refresh-token',
      ),
    ).toEqual([]);
    await expect(driver.removePermissionButton(permissionLabel)).toBeVisible();
    expect(await scenario.inspectRole('Admins')).toEqual(before);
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
    const loadingRowBox = await driver.rolesTable().getByRole('row').nth(1).boundingBox();

    heldList.release();
    await openingList;
    await expect(driver.roleRow('Super admin')).toHaveCount(1);
    await expect(driver.loadingStatus()).toHaveCount(0);
    expectSteady(loadingHeadingBox, await driver.listHeading().boundingBox(), ['x', 'y', 'width', 'height']);
    expectSteady(loadingTableBox, await driver.rolesTable().boundingBox(), ['x', 'y', 'width']);
    expectSteady(loadingRowBox, await driver.rolesTable().getByRole('row').nth(1).boundingBox(), ['height']);
    await heldList.dispose();

    const heldRole = await driver.holdRoleReads();
    const openingRole = driver.openRole(superAdmin.id);
    await expect(driver.breadcrumb()).toBeVisible();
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

  test('S14: a failed change keeps the form and says what happened', async ({ page }) => {
    const sam = await arrangeSam('ac-s14-sam@sudosos.test');
    const treasurer = await scenario.accessRole({ name: 'Treasurer' });
    const { driver } = await signedInDriver(page, sam.credentials);
    await driver.openRole(treasurer.id);
    await expect(driver.main().getByText(EMPTY_ROLE, { exact: true })).toBeVisible();

    const permissionsPath = `/rbac/roles/${treasurer.id}/permissions`;
    const stopFailing = await driver.failFirstPost(permissionsPath);
    const traffic = driver.recordApiTimeline();
    const addDialog = await driver.openAddPermissionDialog();
    await driver.pickPermission(addDialog, { resource: 'User', action: 'Get', scope: "Everyone's" });
    await driver.dialogRadio(addDialog, 'Only these fields').click();
    await driver.dialogCheckbox(addDialog, 'firstName').click();

    const failed = await driver.submitDialog(addDialog, 'Add', 'POST', permissionsPath);
    expect(failed.status()).toBe(500);
    await expect(addDialog.getByRole('alert')).toContainText(SAVE_FAILED);
    await expect(driver.dialogSelect(addDialog, 'Resource')).toHaveText('User');
    await expect(driver.dialogSelect(addDialog, 'Action')).toHaveText('Get');
    await expect(driver.dialogRadio(addDialog, "Everyone's")).toBeChecked();
    await expect(driver.dialogRadio(addDialog, 'Only these fields')).toBeChecked();
    await expect(driver.dialogCheckbox(addDialog, 'firstName')).toBeChecked();
    await driver.saveProofScreenshot('backoffice-access-control-s14-failed-change.png');
    expect((await scenario.inspectRole('Treasurer'))?.permissions).toEqual([]);

    const saved = await driver.submitDialog(addDialog, 'Add', 'POST', permissionsPath);
    expect(saved.status()).toBe(201);
    await expect(driver.addPermissionDialog()).toHaveCount(0);
    await expect(driver.main().getByText(PERMISSION_CHANGED, { exact: true })).toBeVisible();
    await expect(driver.removePermissionButton("Get · Everyone's · User")).toBeVisible();
    traffic.stop();
    await stopFailing();

    expect(
      traffic.events
        .filter(
          (event) =>
            event.kind === 'response' && event.method === 'POST' && event.path === permissionsPath,
        )
        .map((event) => event.status),
    ).toEqual([500, 201]);
    expect((await scenario.inspectRole('Treasurer'))?.permissions).toEqual([
      { action: 'get', relation: 'all', entity: 'User', attributes: ['firstName'] },
    ]);
  });

  test('S15: a role managed by the LDAP sync does not take manual assignments', async ({ page }) => {
    const sam = await arrangeSam('ac-s15-sam@sudosos.test');
    const anna = await arrangeMember('ac-s15-anna@sudosos.test', 'Anna', 'Network');
    const synced = await scenario.accessRole({
      name: 'Network admins',
      ldapGroup: 'Network admins',
    });
    await scenario.arrangeCustomRole({ email: anna.user.email, roleName: 'Network admins' });
    const { driver } = await signedInDriver(page, sam.credentials);

    await page.route(`**/api/v1/rbac/roles/${synced.id}`, async (route) => {
      if (route.request().method() !== 'GET') {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const body = (await response.json()) as Record<string, unknown>;
      await route.fulfill({
        response,
        json: { ...body, ldapGroup: 'Network admins' },
      });
    });

    const traffic = driver.recordApiTimeline();
    await driver.openRole(synced.id);
    await expect(
      driver.main().getByText(
        'The AD group Network admins decides who has this role.',
        { exact: true },
      ),
    ).toBeVisible();
    await driver.openPeopleTab();
    await expect(driver.personRow('Anna Network')).toHaveCount(1);
    await expect(driver.assignPersonButton()).toHaveCount(0);
    await expect(driver.removePersonButton('Anna Network')).toHaveCount(0);
    await driver.saveProofScreenshot('backoffice-access-control-s15-ldap-managed.png');
    traffic.stop();

    expect(
      traffic.events.filter((event) => event.kind === 'request' && event.method !== 'GET'),
    ).toEqual([]);
    expect((await scenario.inspectRole('Network admins'))?.userIds).toEqual([anna.user.id]);
  });

  test('S16: assigning a role that manages roles warns that it gives full control', async ({
    page,
  }) => {
    const sam = await arrangeSam('ac-s16-sam@sudosos.test');
    const anna = await arrangeMember('ac-s16-anna@sudosos.test', 'Anna', 'Treasurer');
    await scenario.profileMember({ email: anna.user.email, memberId: 7001 });
    const admins = await scenario.accessRole({
      name: 'Admins',
      permissions: S10_ADMINS_PERMISSIONS,
    });
    const fullControl =
      'Admins can manage roles and permissions. Anna Treasurer could give themselves any access in SudoSOS. Assign anyway?';
    const assignPath = `/users/${anna.user.id}/roles`;
    const { driver } = await signedInDriver(page, sam.credentials);
    await driver.openRole(admins.id);
    await driver.openPeopleTab();

    const traffic = driver.recordApiTimeline();
    const cancelled = await driver.openAssignDialog('Admins');
    await driver.pickPerson(cancelled, '7001', 'Anna Treasurer');
    await expect(cancelled.getByText(fullControl, { exact: true })).toBeVisible();
    await driver.saveProofScreenshot('backoffice-access-control-s16-full-control.png');
    await driver.cancelDialog(cancelled);
    await driver.settle();
    traffic.stop();
    expect(
      traffic.events.filter((event) => event.kind === 'request' && event.method !== 'GET'),
    ).toEqual([]);
    expect((await scenario.inspectRole('Admins'))?.userIds).toEqual([]);

    const confirmed = await driver.openAssignDialog('Admins');
    await driver.pickPerson(confirmed, '7001', 'Anna Treasurer');
    await expect(confirmed.getByText(fullControl, { exact: true })).toBeVisible();
    const assigned = await driver.submitDialog(confirmed, 'Assign', 'POST', assignPath);
    expect(assigned.status()).toBe(204);
    await expect(driver.personRow('Anna Treasurer')).toHaveCount(1);
    expect((await scenario.inspectRole('Admins'))?.userIds).toEqual([anna.user.id]);
  });
});
