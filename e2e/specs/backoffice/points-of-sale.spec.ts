import { expect, test } from '@playwright/test';
import {
  BackofficePointsOfSaleDriver,
  type PosApiCall,
} from '../../drivers/backoffice-points-of-sale-driver';
import { ProfileDriver } from '../../drivers/profile-driver';
import { TillDriver } from '../../drivers/till-pairing-drivers';
import {
  loginMockViaApi,
  mintPosLesserToken,
  requestKeyLogin,
  requestWithToken,
  scenario,
} from '../../fixtures/scenario';

const DIRECTORY = '/backoffice/points-of-sale';

async function arrangeAdmin(prefix: string): Promise<number> {
  const { user } = await scenario.arrangeUser({
    email: `pos-${prefix.toLowerCase()}-admin@sudosos.test`,
    firstName: prefix,
    lastName: 'Admin',
    type: 'LOCAL_ADMIN',
  });
  return user.id;
}

async function arrangeMenu(prefix: string, organName: string) {
  const vat = await scenario.arrangeVatGroup({ name: `${prefix} VAT`, percentage: 21 });
  const category = await scenario.arrangeProductCategory({ name: `${prefix} Drinks` });
  const { product } = await scenario.arrangeProduct({
    name: `${prefix} Pilsner`,
    organName,
    priceCents: 250,
    vatName: vat.vatGroup.name,
    categoryName: category.category.name,
  });
  return product;
}

function expectNoForbidden(calls: readonly PosApiCall[]): void {
  expect(calls.filter((call) => call.status === 403)).toEqual([]);
}

test.describe('backoffice/points-of-sale', () => {
  test.beforeEach(async ({ page }) => {
    await scenario.reset();
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  test('S1: Admin searches and filters points of sale on the server and in the URL', async ({
    page,
  }) => {
    const admin = await arrangeAdmin('S1');
    const { organ: bac } = await scenario.arrangeCatalogOrgan({ name: 'S1 BAC' });
    const { organ: cie } = await scenario.arrangeCatalogOrgan({ name: 'S1 Cie' });
    await scenario.arrangePos({ name: 'S1 Borrel Bar', organName: bac.firstName });
    await scenario.arrangePos({
      name: 'S1 Kiosk',
      organName: bac.firstName,
      useAuthentication: true,
    });
    await scenario.arrangePos({ name: 'S1 Terrace', organName: cie.firstName });

    const driver = new BackofficePointsOfSaleDriver(page);
    const calls = driver.recordCalls();
    const lastListQuery = () => calls.filter((call) => call.path === '/points-of-sale').at(-1)?.query;
    await driver.signIn(admin);

    await expect(driver.title('Points of sale')).toBeVisible();
    await expect(
      driver.sidebarNav().getByRole('link', { name: 'Points of sale', exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(driver.row('S1 Kiosk')).toContainText('Self-service');
    await expect(driver.row('S1 Borrel Bar')).toContainText('Cashier mode');
    await expect(driver.row('S1 Terrace')).toContainText('S1 Cie');

    await driver.saveProofScreenshot('backoffice-points-of-sale-s1-light.png');
    await driver.setColorMode('dark');
    await driver.saveProofScreenshot('backoffice-points-of-sale-s1-dark.png');
    await driver.setColorMode('light');
    for (const [name, width, height] of [
      ['tablet', 768, 900],
      ['phone', 390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(driver.title('Points of sale')).toBeVisible();
      expect(await driver.hasHorizontalOverflow()).toBe(false);
      await driver.saveProofScreenshot(`backoffice-points-of-sale-s1-${name}.png`);
    }
    await page.setViewportSize({ width: 1280, height: 800 });

    await driver.field('Search').fill('Borrel');
    await expect(driver.link('S1 Kiosk')).toHaveCount(0);
    await expect(driver.link('S1 Borrel Bar')).toBeVisible();
    expect(lastListQuery()).toMatchObject({ name: 'Borrel' });

    await driver.field('Search').fill('');
    await driver.choose('Owner', 'S1 BAC');
    await expect(driver.link('S1 Terrace')).toHaveCount(0);
    await driver.choose('Mode', 'Self-service');
    await expect(driver.link('S1 Borrel Bar')).toHaveCount(0);
    await expect(driver.link('S1 Kiosk')).toBeVisible();
    expect(lastListQuery()).toMatchObject({ ownerId: String(bac.id), useAuthentication: 'true' });

    const filteredSearch = driver.search();
    expect(Object.fromEntries(new URLSearchParams(filteredSearch))).toMatchObject({
      mode: 'self-service',
    });
    await page.reload();
    await expect(driver.link('S1 Kiosk')).toBeVisible();
    await expect(driver.link('S1 Borrel Bar')).toHaveCount(0);
    expect(driver.search()).toBe(filteredSearch);

    await driver.link('S1 Kiosk').click();
    await expect(driver.title('S1 Kiosk')).toBeVisible();
    await driver.breadcrumb().getByRole('link', { name: 'Points of sale' }).click();
    await expect(driver.title('Points of sale')).toBeVisible();
    expect(driver.search()).toBe(filteredSearch);

    await driver.button('Clear filters').click();
    await expect(driver.link('S1 Terrace')).toBeVisible();
    await expect(driver.link('S1 Borrel Bar')).toBeVisible();
    expect(driver.search()).toBe('');
    expectNoForbidden(calls);
  });

  test('S2: Admin creates a point of sale with containers and cashier roles', async ({ page }) => {
    const admin = await arrangeAdmin('S2');
    await scenario.arrangeCatalogOrgan({ name: 'S2 BAC' });
    await scenario.arrangeCatalogOrgan({ name: 'S2 Cie' });
    const own = await scenario.arrangeContainer({ name: 'S2 Own', organName: 'S2 BAC' });
    await scenario.arrangeContainer({ name: 'S2 Secret', organName: 'S2 Cie' });
    const shared = await scenario.arrangeContainer({
      name: 'S2 Shared',
      organName: 'S2 Cie',
      isPublic: true,
    });
    const { user: bartender } = await scenario.arrangeUser({
      email: 'pos-s2-bartender@sudosos.test',
      firstName: 'Bram',
      lastName: 'Bartender',
    });
    await scenario.arrangeCustomRole({ email: bartender.email, roleName: 'S2 Bartender' });

    const driver = new BackofficePointsOfSaleDriver(page);
    const calls = driver.recordCalls();
    await driver.signIn(admin);
    await driver.button('New point of sale').click();
    await driver.button('Create').click();
    await expect(driver.dialog().getByText('Enter a name.')).toBeVisible();
    await expect(driver.dialog().getByText('Select an owner.')).toBeVisible();

    await driver.choose('Owner', 'S2 BAC');
    await driver.field('Name').fill('  S2 Main Bar  ');
    await driver.field('Search containers').fill('S2');
    await expect(driver.checkbox('S2 Secret')).toHaveCount(0);
    await driver.checkbox('S2 Own').click();
    await driver.checkbox('S2 Shared').click();
    await driver.checkbox('S2 Bartender').click();
    await expect(driver.dialog().getByText('2 selected')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-points-of-sale-s2-create.png');
    await driver.button('Create').click();

    await expect(driver.title('S2 Main Bar')).toBeVisible();
    await expect(driver.main().getByText('Cashier mode', { exact: true })).toBeVisible();
    await expect(driver.containers().getByRole('link', { name: 'S2 Own' })).toBeVisible();
    await expect(driver.containers().getByRole('link', { name: 'S2 Shared' })).toBeVisible();
    await expect(driver.checkbox('S2 Bartender')).toBeChecked();

    const create = calls.find((call) => call.method === 'POST' && call.path === '/points-of-sale');
    expect(create?.status).toBe(201);
    const { pos } = await scenario.inspectPos(Number(driver.pathname().split('/').at(-1)));
    expect(pos).toMatchObject({
      name: 'S2 Main Bar',
      useAuthentication: false,
      currentRevision: 1,
      containerIds: [own.container.id, shared.container.id].sort((a, b) => a - b),
      cashierRoles: ['S2 Bartender'],
      user: { type: 'POINT_OF_SALE', active: true, deleted: false },
      auditActions: ['point_of_sale.create'],
    });
    expectNoForbidden(calls);
  });

  test('S3: Admin edits a point of sale and is warned before losing changes', async ({ page }) => {
    const admin = await arrangeAdmin('S3');
    await scenario.arrangeCatalogOrgan({ name: 'S3 BAC' });
    const pilsner = await arrangeMenu('S3', 'S3 BAC');
    const drinks = await scenario.arrangeContainer({
      name: 'S3 Drinks',
      organName: 'S3 BAC',
      productIds: [pilsner.id],
    });
    const snacks = await scenario.arrangeContainer({ name: 'S3 Snacks', organName: 'S3 BAC' });
    const { user: volunteer } = await scenario.arrangeUser({
      email: 'pos-s3-volunteer@sudosos.test',
      firstName: 'Vera',
      lastName: 'Volunteer',
    });
    await scenario.arrangeCustomRole({ email: volunteer.email, roleName: 'S3 Volunteer' });
    const { pos } = await scenario.arrangePos({
      name: 'S3 Bar',
      organName: 'S3 BAC',
      containerIds: [drinks.container.id],
      cashierRoleNames: ['S3 Volunteer'],
    });

    const driver = new BackofficePointsOfSaleDriver(page);
    const calls = driver.recordCalls();
    await driver.signIn(admin, `${DIRECTORY}/${pos.id}`);
    await expect(driver.containers().getByText('1 product')).toBeVisible();
    await expect(driver.checkbox('S3 Volunteer')).toBeChecked();
    await expect(driver.button('Save changes')).toBeDisabled();
    await driver.saveProofScreenshot('backoffice-points-of-sale-s3-light.png');
    await driver.setColorMode('dark');
    await driver.saveProofScreenshot('backoffice-points-of-sale-s3-dark.png');
    await driver.setColorMode('light');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await driver.hasHorizontalOverflow()).toBe(false);
    await driver.saveProofScreenshot('backoffice-points-of-sale-s3-phone.png');
    await page.setViewportSize({ width: 1280, height: 800 });

    await driver.button('Add container').click();
    await driver.checkbox('S3 Snacks').click();
    await driver.saveProofScreenshot('backoffice-points-of-sale-s3-picker.png');
    await driver.button('Done').last().click();
    await expect(driver.containers().getByRole('link', { name: 'S3 Snacks' })).toBeVisible();

    await driver.containers().getByRole('link', { name: 'S3 Drinks' }).click();
    await expect(driver.dialog('Leave without saving?')).toBeVisible();
    await driver
      .dialog('Leave without saving?')
      .getByRole('button', { name: 'Cancel', exact: true })
      .click();
    await driver.tab('Associates').click();
    await expect(driver.dialog('Leave without saving?')).toBeVisible();
    await driver
      .dialog('Leave without saving?')
      .getByRole('button', { name: 'Cancel', exact: true })
      .click();
    await expect(driver.title('S3 Bar')).toBeVisible();

    await driver.field('Name').fill('S3 Bar Updated');
    await driver.checkbox('Require buyer sign-in (self-service)').click();
    await expect(driver.settings().getByText('S3 Volunteer', { exact: true })).toBeVisible();
    await expect(driver.checkbox('S3 Volunteer')).toHaveCount(0);
    await driver.button('Save changes').click();
    await expect(driver.settings().getByText('Point of sale saved.')).toBeVisible();
    await expect(driver.title('S3 Bar Updated')).toBeVisible();
    await expect(driver.main().getByText('Self-service', { exact: true })).toBeVisible();

    const patch = calls.find((call) => call.method === 'PATCH');
    expect(patch?.body).toEqual({
      revision: 1,
      name: 'S3 Bar Updated',
      useAuthentication: true,
      containers: [drinks.container.id, snacks.container.id],
    });
    expect((await scenario.inspectPos(pos.id)).pos).toMatchObject({
      name: 'S3 Bar Updated',
      useAuthentication: true,
      currentRevision: 2,
      containerIds: [drinks.container.id, snacks.container.id],
      cashierRoles: ['S3 Volunteer'],
      auditActions: ['point_of_sale.create', 'point_of_sale.update'],
    });

    await driver.containers().getByRole('link', { name: 'S3 Drinks' }).click();
    await expect(driver.title('S3 Drinks')).toBeVisible();
    await expect(driver.breadcrumb().getByRole('link')).toHaveText([
      'Points of sale',
      'S3 Bar Updated',
    ]);
    await expect(driver.breadcrumb().locator('[aria-current="page"]')).toHaveText('S3 Drinks');
    await driver.breadcrumb().getByRole('link', { name: 'S3 Bar Updated' }).click();
    await expect(driver.title('S3 Bar Updated')).toBeVisible();
    expectNoForbidden(calls);
  });

  test('S4: Admin deletes a point of sale and its account stops working', async ({ page }) => {
    const admin = await arrangeAdmin('S4');
    await scenario.arrangeCatalogOrgan({ name: 'S4 BAC' });
    const { pos } = await scenario.arrangePos({ name: 'S4 Temp Till', organName: 'S4 BAC' });

    const driver = new BackofficePointsOfSaleDriver(page);
    const calls = driver.recordCalls();
    await driver.signIn(admin, `${DIRECTORY}/${pos.id}`);
    await driver.field('Name').fill('S4 Unsaved');
    await driver.button('Delete point of sale').click();
    const dialog = driver.dialog('Delete S4 Temp Till?');
    await expect(dialog).toBeVisible();
    await driver.saveProofScreenshot('backoffice-points-of-sale-s4-delete.png');
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();

    await expect(driver.title('Points of sale')).toBeVisible();
    expect(driver.pathname()).toBe(DIRECTORY);
    await expect(driver.dialog()).toHaveCount(0);
    await expect(driver.link('S4 Temp Till')).toHaveCount(0);
    expect(calls.filter((call) => call.status >= 400)).toEqual([]);

    const { pos: deleted } = await scenario.inspectPos(pos.id);
    expect(deleted.deletedAt).not.toBeNull();
    expect(deleted.user).toMatchObject({ active: false, deleted: true });
    expect(deleted.auditActions.at(-1)).toBe('point_of_sale.delete');

    await driver.openPos(pos.id);
    await expect(driver.main().getByText('Point of sale not found')).toBeVisible();
  });

  test('S5: Admin sees who can ring up sales and opens their account', async ({ page }) => {
    const admin = await arrangeAdmin('S5');
    await scenario.arrangeCatalogOrgan({ name: 'S5 BAC' });
    for (const [firstName, email] of [
      ['Mila', 'pos-s5-member@sudosos.test'],
      ['Gone', 'pos-s5-gone@sudosos.test'],
    ] as const) {
      await scenario.arrangeUser({ email, firstName, lastName: 'Member' });
      await scenario.arrangeOrganMember({ email, organName: 'S5 BAC' });
    }
    await scenario.deleteUser('pos-s5-gone@sudosos.test');
    const { user: cashier } = await scenario.arrangeUser({
      email: 'pos-s5-cashier@sudosos.test',
      firstName: 'Casper',
      lastName: 'Cashier',
    });
    await scenario.arrangeCustomRole({ email: cashier.email, roleName: 'S5 CashierRole' });
    const { pos } = await scenario.arrangePos({
      name: 'S5 Bar',
      organName: 'S5 BAC',
      cashierRoleNames: ['S5 CashierRole'],
    });
    const { pos: withoutRoles } = await scenario.arrangePos({
      name: 'S5 Roleless',
      organName: 'S5 BAC',
    });

    const driver = new BackofficePointsOfSaleDriver(page);
    const calls = driver.recordCalls();
    await driver.signIn(admin, `${DIRECTORY}/${pos.id}`);
    await driver.tab('Associates').click();
    await expect(driver.owner().getByRole('link')).toHaveText(['S5 BAC', 'Mila Member']);
    await expect(driver.owner()).toContainText('pos-s5-member@sudosos.test');
    await expect(driver.cashiers().getByRole('link')).toHaveText(['Casper Cashier']);
    await driver.saveProofScreenshot('backoffice-points-of-sale-s5-associates.png');

    await driver.link('Casper Cashier').click();
    await expect(driver.title('Casper Cashier')).toBeVisible();
    expect(driver.pathname()).toBe(`/backoffice/users/${cashier.id}`);
    await expect(driver.breadcrumb().getByRole('link')).toHaveText(['Points of sale', 'S5 Bar']);
    await driver.breadcrumb().getByRole('link', { name: 'S5 Bar' }).click();
    await expect(driver.tab('Associates')).toHaveAttribute('aria-selected', 'true');

    await driver.open(`${DIRECTORY}/${withoutRoles.id}?tab=associates`);
    await expect(driver.owner().getByRole('link', { name: 'Mila Member' })).toBeVisible();
    await expect(driver.cashiers().getByRole('link')).toHaveCount(0);
    expectNoForbidden(calls);
  });

  test('S6: Admin sees purchases and card terminal payments on a point of sale', async ({
    page,
  }) => {
    const admin = await arrangeAdmin('S6');
    await scenario.arrangeCatalogOrgan({ name: 'S6 BAC' });
    const pilsner = await arrangeMenu('S6', 'S6 BAC');
    const { container } = await scenario.arrangeContainer({
      name: 'S6 Drinks',
      organName: 'S6 BAC',
      productIds: [pilsner.id],
    });
    const { pos } = await scenario.arrangePos({
      name: 'S6 Bar',
      organName: 'S6 BAC',
      containerIds: [container.id],
    });
    const { user: buyer } = await scenario.arrangeUser({
      email: 'pos-s6-buyer@sudosos.test',
      firstName: 'Bo',
      lastName: 'Buyer',
      balanceCents: 1000,
    });
    await scenario.arrangePosPurchase({ posId: pos.id, buyerEmail: buyer.email });
    await scenario.arrangePosPurchase({ posId: pos.id, card: true });

    const driver = new BackofficePointsOfSaleDriver(page);
    const calls = driver.recordCalls();
    await driver.signIn(admin, `${DIRECTORY}/${pos.id}`);
    await driver.tab('Transactions').click();
    await expect(driver.row('Bo Buyer')).toContainText('2.50');
    await expect(driver.row('Card terminal')).toContainText('2.50');
    await expect(driver.row('Card terminal').getByRole('link')).toHaveCount(0);
    await driver.saveProofScreenshot('backoffice-points-of-sale-s6-transactions.png');
    await driver.row('Bo Buyer').getByRole('button', { name: /^Open transaction/ }).click();
    const receipt = driver.receipt();
    await expect(receipt).toContainText('S6 Pilsner');
    await expect(receipt.getByRole('link', { name: 'S6 BAC' })).toBeVisible();
    await driver.saveProofScreenshot('backoffice-points-of-sale-s6-receipt.png');
    await receipt.getByRole('link', { name: 'Bo Buyer' }).click();
    await expect(driver.title('Bo Buyer')).toBeVisible();
    await driver.goBack();
    await expect(receipt).toContainText('S6 Pilsner');
    await receipt.getByRole('button', { name: 'Close' }).click();
    await expect(receipt).toHaveCount(0);
    await driver.row('Bo Buyer').getByRole('link').click();
    await expect(driver.title('Bo Buyer')).toBeVisible();
    expectNoForbidden(calls);
  });

  test('S7: Committee seller reads points of sale without write controls or refusals', async ({
    page,
  }) => {
    await scenario.arrangeCatalogOrgan({ name: 'S7 BAC' });
    await scenario.arrangeCatalogOrgan({ name: 'S7 Cie' });
    const { user: seller } = await scenario.arrangeUser({
      email: 'pos-s7-seller@sudosos.test',
      firstName: 'Sem',
      lastName: 'Seller',
    });
    await scenario.arrangeCustomRole({ email: seller.email, roleName: 'Seller' });
    await scenario.arrangeOrganMember({ email: seller.email, organName: 'S7 BAC' });
    const { container } = await scenario.arrangeContainer({
      name: 'S7 Drinks',
      organName: 'S7 BAC',
    });
    const own = await scenario.arrangePos({
      name: 'S7 Bar',
      organName: 'S7 BAC',
      containerIds: [container.id],
    });
    const other = await scenario.arrangePos({ name: 'S7 Other', organName: 'S7 Cie' });

    const driver = new BackofficePointsOfSaleDriver(page);
    const calls = driver.recordCalls();
    await driver.signIn(seller.id);
    await expect(driver.link('S7 Other')).toBeVisible();
    await expect(driver.button('New point of sale')).toHaveCount(0);
    await driver.link('S7 Bar').click();
    await expect(driver.containers().getByRole('link', { name: 'Edit S7 Drinks' })).toBeVisible();
    for (const name of [
      'Add container',
      'Save changes',
      'Unpair all devices',
      'Delete point of sale',
    ]) {
      await expect(driver.button(name)).toHaveCount(0);
    }
    await expect(driver.field('Name')).toBeDisabled();
    await driver.saveProofScreenshot('backoffice-points-of-sale-s7-seller.png');
    await driver.tab('Associates').click();
    await expect(driver.owner()).toContainText('Sem Seller');
    await driver.tab('Transactions').click();
    await expect(driver.transactions().getByText('No transactions yet')).toBeVisible();

    await driver.openPos(other.pos.id);
    await expect(driver.title('S7 Other')).toBeVisible();
    await expect(driver.tab('Associates')).toBeVisible();
    await expect(driver.tab('Transactions')).toHaveCount(0);
    await driver.open(`${DIRECTORY}/${other.pos.id}?tab=transactions`);
    await expect(driver.tab('Overview')).toHaveAttribute('aria-selected', 'true');
    expect(own.pos.id).not.toBe(other.pos.id);
    expectNoForbidden(calls);
  });

  test('S8: Narrow role renames a point of sale and leaves its cashier roles alone', async ({
    page,
  }) => {
    await scenario.arrangeCatalogOrgan({ name: 'S8 BAC' });
    const { user: editor } = await scenario.arrangeUser({
      email: 'pos-s8-editor@sudosos.test',
      firstName: 'Evi',
      lastName: 'Editor',
    });
    await scenario.arrangeCustomRole({
      email: editor.email,
      roleName: 'S8 Till Editor',
      permissions: ['get:all:PointOfSale:*', 'update:all:PointOfSale:*'],
    });
    await scenario.arrangeCustomRole({ email: editor.email, roleName: 'S8 CashierRole' });
    const { container } = await scenario.arrangeContainer({
      name: 'S8 Drinks',
      organName: 'S8 BAC',
    });
    const { pos } = await scenario.arrangePos({
      name: 'S8 Bar',
      organName: 'S8 BAC',
      containerIds: [container.id],
      cashierRoleNames: ['S8 CashierRole'],
    });

    const driver = new BackofficePointsOfSaleDriver(page);
    const calls = driver.recordCalls();
    await driver.signIn(editor.id, `${DIRECTORY}/${pos.id}`);
    await expect(driver.settings().getByText('S8 CashierRole', { exact: true })).toBeVisible();
    await expect(driver.settings().getByRole('checkbox')).toHaveCount(1);
    await expect(driver.tab('Transactions')).toHaveCount(0);
    await expect(driver.button('Add container')).toHaveCount(0);
    await expect(driver.button('Unpair all devices')).toBeVisible();
    await driver.field('Name').fill('S8 Bar Renamed');
    await driver.button('Save changes').click();
    await expect(driver.settings().getByText('Point of sale saved.')).toBeVisible();
    await expect(driver.title('S8 Bar Renamed')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-points-of-sale-s8-narrow.png');

    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      revision: 1,
      name: 'S8 Bar Renamed',
      useAuthentication: false,
      containers: [container.id],
    });
    expect((await scenario.inspectPos(pos.id)).pos.cashierRoles).toEqual(['S8 CashierRole']);
    const lookups = ['/rbac/roles', '/containers', `/points-of-sale/${pos.id}/transactions`];
    expect(calls.filter((call) => lookups.includes(call.path))).toEqual([]);
    expectNoForbidden(calls);
  });

  test('S9: Dutch admin reads every point of sale screen in Dutch', async ({ page }) => {
    const admin = await arrangeAdmin('S9');
    await scenario.arrangeCatalogOrgan({ name: 'S9 BAC' });
    const { pos } = await scenario.arrangePos({ name: 'S9 Bar', organName: 'S9 BAC' });

    const driver = new BackofficePointsOfSaleDriver(page);
    await driver.signIn(admin);
    await expect(driver.title('Points of sale')).toBeVisible();
    await driver.switchLanguage('Nederlands');
    await expect(driver.title("POS'en")).toBeVisible();
    await expect(driver.sidebarNav().getByRole('link', { name: "POS'en" })).toBeVisible();
    await expect(driver.row('S9 Bar')).toContainText('Kassiermodus');

    await driver.button('Nieuwe POS').click();
    await driver.button('Aanmaken').click();
    await expect(driver.dialog().getByText('Vul een naam in.')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-points-of-sale-s9-create-nl.png');
    await driver.button('Annuleren').last().click();
    await expect(driver.dialog()).toHaveCount(0);

    await driver.openPos(pos.id);
    await expect(driver.title('S9 Bar')).toBeVisible();
    await expect(driver.heading('Instellingen')).toBeVisible();
    await expect(driver.settings().getByText('Kassiersrollen', { exact: true })).toBeVisible();
    await driver.saveProofScreenshot('backoffice-points-of-sale-s9-detail-nl.png');
    for (const tab of ['Overzicht', 'Betrokkenen', 'Transacties']) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      await expect(driver.main()).not.toContainText('points-of-sale.');
    }
  });

  test('S10: Admin follows a point of sale to a container, product and owner and returns to the same place', async ({
    page,
  }) => {
    const admin = await arrangeAdmin('S10');
    const { organ } = await scenario.arrangeCatalogOrgan({ name: 'S10 BAC' });
    const pilsner = await arrangeMenu('S10', 'S10 BAC');
    const containers = [];
    for (const name of ['S10 Drinks', 'S10 Snacks', 'S10 Specials']) {
      const { container } = await scenario.arrangeContainer({
        name,
        organName: 'S10 BAC',
        productIds: [pilsner.id],
      });
      containers.push(container);
    }
    const { pos } = await scenario.arrangePos({
      name: 'S10 Bar',
      organName: 'S10 BAC',
      containerIds: containers.map((container) => container.id),
    });
    const specials = containers[2]!;

    await page.setViewportSize({ width: 1280, height: 420 });
    const driver = new BackofficePointsOfSaleDriver(page);
    const calls = driver.recordCalls();
    await driver.signIn(admin, `${DIRECTORY}/${pos.id}`);
    await driver.containerToggle('S10 Specials').click();
    const product = driver.containers().getByRole('link', { name: 'S10 Pilsner' });
    await expect(product).toBeVisible();
    await driver.saveProofScreenshot('backoffice-points-of-sale-s10-expanded.png');

    const leftAt = await driver.scrollToLink(product);
    expect(leftAt).toBeGreaterThan(0);
    await driver.hoverUntilLoaded(product, `/products/${pilsner.id}`);
    await product.click();
    await expect(driver.title('S10 Pilsner')).toBeVisible();
    await expect.poll(() => driver.scrollTop()).toBe(0);
    await expect(driver.breadcrumb().getByRole('link')).toHaveText(['Points of sale', 'S10 Bar']);

    await driver.goBack();
    await expect(driver.title('S10 Bar')).toBeVisible();
    await expect(product).toBeVisible();
    await expect.poll(() => driver.scrollTop()).toBe(leftAt);

    await driver.containers().getByRole('link', { name: 'S10 Specials' }).click();
    await expect(driver.title('S10 Specials')).toBeVisible();
    expect(driver.pathname()).toBe(`/backoffice/catalog/containers/${specials.id}`);
    await driver.main().getByRole('link', { name: 'S10 Pilsner' }).click();
    await expect(driver.title('S10 Pilsner')).toBeVisible();
    await driver.main().getByRole('link', { name: 'S10 BAC' }).click();
    await expect(driver.title('S10 BAC')).toBeVisible();
    expect(driver.pathname()).toBe(`/backoffice/users/${organ.id}`);
    await expect(driver.breadcrumb().getByRole('link')).toHaveText([
      'Points of sale',
      'S10 Bar',
      'S10 Specials',
      'S10 Pilsner',
    ]);
    await driver.saveProofScreenshot('backoffice-points-of-sale-s10-trail.png');
    await driver.breadcrumb().getByRole('link', { name: 'S10 Bar' }).click();
    await expect(driver.title('S10 Bar')).toBeVisible();
    await expect(product).toBeVisible();
    expect(calls.filter((call) => call.status >= 400)).toEqual([]);
  });

  test('S11: Admin unpairs all devices, and a stolen till stops working', async ({ page }) => {
    const admin = await arrangeAdmin('S11');
    await scenario.arrangeCatalogOrgan({ name: 'S11 BAC' });
    const { pos } = await scenario.arrangePos({
      name: 'S11 Bar',
      organName: 'S11 BAC',
      useAuthentication: true,
    });
    const { user: member } = await scenario.arrangeUser({
      email: 'pos-s11-member@sudosos.test',
      firstName: 'Mees',
      lastName: 'Member',
    });
    const till = await scenario.arrangePosLesserToken({ email: member.email, posName: 'S11 Bar' });
    expect(till.posId).toBe(pos.id);
    const tillLogin = await requestKeyLogin(till);
    expect(tillLogin.status).toBe(200);
    const { token: tillToken } = (await tillLogin.json()) as { token: string };
    const { token: memberToken } = await mintPosLesserToken(till);
    const renew = (token: string) => requestWithToken('/authentication/refresh-token', token);

    const driver = new BackofficePointsOfSaleDriver(page);
    const calls = driver.recordCalls();
    await driver.signIn(admin, `${DIRECTORY}/${pos.id}`);
    await driver.field('Name').fill('S11 Unsaved');
    await driver.button('Unpair all devices').click();
    const dialog = driver.dialog('Unpair all devices from S11 Bar?');
    await expect(dialog).toContainText('The point of sale itself stays.');
    await driver.saveProofScreenshot('backoffice-points-of-sale-s11-confirm.png');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).last().click();
    await expect(driver.dialog()).toHaveCount(0);
    for (const token of [tillToken, memberToken]) {
      expect((await renew(token)).status).toBe(200);
    }

    await driver.button('Unpair all devices').click();
    await dialog.getByRole('button', { name: 'Unpair all', exact: true }).click();
    await expect(driver.status('All devices are unpaired.')).toBeVisible();
    await expect(driver.dialog()).toHaveCount(0);
    await expect(driver.title('S11 Bar')).toBeVisible();
    await expect(driver.field('Name')).toHaveValue('S11 Unsaved');
    await driver.saveProofScreenshot('backoffice-points-of-sale-s11-unpaired.png');

    for (const token of [tillToken, memberToken]) {
      const refused = await renew(token);
      expect(refused.status).toBe(401);
      expect(await refused.json()).toMatchObject({ code: 'INVALID_TOKEN' });
    }
    const keyLogin = await requestKeyLogin(till);
    expect(keyLogin.status).toBe(401);
    expect(await keyLogin.json()).toMatchObject({ code: 'INVALID_CREDENTIALS' });

    const { pos: kept } = await scenario.inspectPos(pos.id);
    expect(kept).toMatchObject({
      name: 'S11 Bar',
      deletedAt: null,
      user: { active: true, deleted: false },
    });
    expect(kept.auditActions.filter((action) => action === 'point_of_sale.unpair')).toHaveLength(1);

    const { token: adminToken } = await loginMockViaApi(admin);
    const pairing = await requestWithToken(`/authentication/points-of-sale/${pos.id}`, adminToken);
    expect(pairing.status).toBe(200);
    const { token: newTillToken } = (await pairing.json()) as { token: string };
    expect((await renew(newTillToken)).status).toBe(200);
    expect(calls.filter((call) => call.status >= 400)).toEqual([]);
  });

  test('S12: Admin gives one point of sale its own theme, and only that till changes colour', async ({
    page,
    browser,
  }) => {
    const admin = await arrangeAdmin('S12');
    await scenario.arrangeCatalogOrgan({ name: 'S12 BAC' });
    await new ProfileDriver(page).setOrganTheme('S12 BAC', 'grolsch-green');
    const { pos } = await scenario.arrangePos({ name: 'S12 Bar', organName: 'S12 BAC' });
    const { pos: other } = await scenario.arrangePos({ name: 'S12 Terrace', organName: 'S12 BAC' });

    const tills = await browser.newContext();
    const expectTillTheme = async (till: { id: number; name: string }, theme: string) => {
      const device = await tills.newPage();
      const tillDriver = new TillDriver(device);
      const { token } = await scenario.arrangeTillToken({ posId: till.id });
      await tillDriver.holdToken(token);
      await tillDriver.open();
      await expect(tillDriver.text(till.name).first()).toBeVisible();
      await expect(device.locator('html')).toHaveAttribute('data-theme', theme);
      await device.close();
    };
    await expectTillTheme(pos, 'grolsch-green');

    const driver = new BackofficePointsOfSaleDriver(page);
    const calls = driver.recordCalls();
    const save = async () => {
      await driver.button('Save changes').click();
      await expect(driver.settings().getByText('Point of sale saved.')).toBeVisible();
    };
    await driver.signIn(admin, `${DIRECTORY}/${pos.id}`);
    await expect(driver.settings().getByText('Follows the owner, now Grolsch green.')).toBeVisible();
    await driver.choose('Theme', 'IVV navy');
    await expect(driver.settings().getByText('Only applies to this point of sale.')).toBeVisible();
    await save();
    await driver.saveProofScreenshot('backoffice-points-of-sale-s12-theme.png');
    expect((await scenario.inspectPos(pos.id)).pos.themeOverride).toBe('ivv-navy');
    expect((await scenario.inspectPos(other.id)).pos.themeOverride).toBeNull();
    await expectTillTheme(pos, 'ivv-navy');
    await expectTillTheme(other, 'grolsch-green');

    await driver.checkbox('Require buyer sign-in (self-service)').click();
    await save();
    await expectTillTheme(pos, 'ivv-navy');

    await driver.choose('Theme', 'Automatic');
    await expect(driver.settings().getByText('Self-service tills show SudoSOS red.')).toBeVisible();
    await save();
    expect((await scenario.inspectPos(pos.id)).pos.themeOverride).toBeNull();
    await expectTillTheme(pos, 'sudosos-red');

    await tills.close();
    expectNoForbidden(calls);
  });
});
