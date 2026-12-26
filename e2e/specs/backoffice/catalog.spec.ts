import * as zlib from 'node:zlib';
import { expect, test } from '@playwright/test';
import { BackofficeCatalogDriver } from '../../drivers/backoffice-catalog-driver';
import { loginLocalViaApi, loginMockViaApi, scenario } from '../../fixtures/scenario';

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crcBuffer]);
}

function makeSolidPng(
  width: number,
  height: number,
  rgb: readonly [number, number, number],
): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowSize = 1 + width * 3;
  const raw = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * rowSize;
    raw[rowOffset] = 0;
    for (let x = 0; x < width; x += 1) {
      const pixelOffset = rowOffset + 1 + x * 3;
      raw[pixelOffset] = rgb[0];
      raw[pixelOffset + 1] = rgb[1];
      raw[pixelOffset + 2] = rgb[2];
    }
  }

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function arrangeCatalogFixture(
  prefix: string,
  options: { organASelfService?: boolean; organBSelfService?: boolean } = {},
) {
  const { organ: organA } = await scenario.arrangeCatalogOrgan({
    name: `${prefix} BAC`,
    selfService: options.organASelfService ?? true,
  });
  const { organ: organB } = await scenario.arrangeCatalogOrgan({
    name: `${prefix} Cie`,
    selfService: options.organBSelfService ?? false,
  });
  const { vatGroup: lowVat } = await scenario.arrangeVatGroup({
    name: `${prefix} Low`,
    percentage: 9,
  });
  const { vatGroup: highVat } = await scenario.arrangeVatGroup({
    name: `${prefix} High`,
    percentage: 21,
  });
  const { vatGroup: hiddenVat } = await scenario.arrangeVatGroup({
    name: `${prefix} Legacy`,
    percentage: 6,
    hidden: true,
  });
  const { category: rootAlcohol } = await scenario.arrangeProductCategory({
    name: `${prefix} Alcohol`,
  });
  const { category: beer } = await scenario.arrangeProductCategory({
    name: `${prefix} Beer`,
    parentName: rootAlcohol.name,
  });
  const { category: darkBeer } = await scenario.arrangeProductCategory({
    name: `${prefix} Dark beers`,
    parentName: beer.name,
  });
  const { category: softDrinks } = await scenario.arrangeProductCategory({
    name: `${prefix} Soft drinks`,
  });
  const { product: pilsner } = await scenario.arrangeProduct({
    name: `${prefix} Craft Pilsner`,
    organName: organA.firstName,
    priceCents: 250,
    vatName: highVat.name,
    categoryName: beer.name,
    alcohol: 5.2,
    featured: true,
    priceList: true,
  });
  const { product: cola } = await scenario.arrangeProduct({
    name: `${prefix} Cola`,
    organName: organB.firstName,
    priceCents: 120,
    vatName: lowVat.name,
    categoryName: softDrinks.name,
    alcohol: 0,
    preferred: true,
  });
  const { product: legacyVatProduct } = await scenario.arrangeProduct({
    name: `${prefix} Old Snack`,
    organName: organA.firstName,
    priceCents: 150,
    vatName: hiddenVat.name,
    categoryName: softDrinks.name,
    alcohol: 0,
  });
  const { container: publicContainer } = await scenario.arrangeContainer({
    name: `${prefix} Bar Drinks`,
    organName: organA.firstName,
    isPublic: true,
    productIds: [pilsner.id, cola.id],
  });

  return {
    organA,
    organB,
    vatGroups: { low: lowVat, high: highVat, hidden: hiddenVat },
    categories: { rootAlcohol, beer, darkBeer, softDrinks },
    products: { pilsner, cola, legacyVatProduct },
    containers: { publicContainer },
  };
}

test.describe('backoffice/catalog', () => {
  test.beforeEach(async () => {
    await scenario.reset();
  });

  test('S1: Admin searches and filters Products with URL-synced server-side filters and responsive layout', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'cat-s1-admin@sudosos.test',
      firstName: 'CatS1',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const seed = await arrangeCatalogFixture('S1', {
      organASelfService: true,
      organBSelfService: false,
    });
    const auth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);

    const driver = new BackofficeCatalogDriver(page);
    await driver.open('/backoffice/login');
    await driver.storeToken(auth.token);

    const traffic = driver.recordCatalogApiTraffic();
    await driver.openCatalog('?tab=products');

    await expect(driver.heading('Catalog', { level: 1 })).toBeVisible();
    await expect(
      driver.sidebarNav().getByRole('link', { name: 'Catalog', exact: true }),
    ).toHaveAttribute('aria-current', 'page');

    await expect(driver.itemLink(seed.products.pilsner.name)).toBeVisible();
    await expect(driver.itemLink(seed.products.cola.name)).toBeVisible();

    await driver.saveProofScreenshot('backoffice-catalog-s1-light.png');
    await driver.setColorMode('dark');
    await driver.saveProofScreenshot('backoffice-catalog-s1-dark.png');
    await driver.setColorMode('light');

    await page.setViewportSize({ width: 768, height: 900 });
    await expect(driver.heading('Catalog', { level: 1 })).toBeVisible();
    expect(await driver.hasHorizontalOverflow()).toBe(false);
    await driver.saveProofScreenshot('backoffice-catalog-s1-tablet.png');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(driver.heading('Catalog', { level: 1 })).toBeVisible();
    expect(await driver.hasHorizontalOverflow()).toBe(false);
    await driver.saveProofScreenshot('backoffice-catalog-s1-phone.png');

    await page.setViewportSize({ width: 1280, height: 800 });

    const filteredRes = driver.waitForApiResponse(
      'GET',
      '/products',
      (params) => params.get('alcoholic') === 'true',
    );
    await driver.selectOption(driver.combobox('Flags'), 'Alcoholic (18+)');
    expect((await filteredRes).status()).toBe(200);

    await expect(driver.itemLink(seed.products.pilsner.name)).toBeVisible();
    await expect(driver.itemLink(seed.products.cola.name)).toHaveCount(0);
    expect(driver.searchParam('flag')).toBe('alcohol');

    await driver.reload();
    await expect(driver.itemLink(seed.products.pilsner.name)).toBeVisible();
    await expect(driver.itemLink(seed.products.cola.name)).toHaveCount(0);

    await driver.button('Clear filters').click();
    await expect(driver.itemLink(seed.products.cola.name)).toBeVisible();

    expect(traffic.responses.filter((res) => res.status === 403)).toEqual([]);
  });

  test('S2 & S6: Admin creates, edits (with container revision cascade), and soft-deletes a product', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'cat-s2-admin@sudosos.test',
      firstName: 'CatS2',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const seed = await arrangeCatalogFixture('S2', { organASelfService: true });
    const auth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);

    const driver = new BackofficeCatalogDriver(page);
    await driver.open('/backoffice/login');
    await driver.storeToken(auth.token);

    const traffic = driver.recordCatalogApiTraffic();
    await driver.openCatalog('?tab=products');

    await driver.button('New product').click();
    const dialog = driver.dialog();
    await expect(dialog).toBeVisible();

    const vatOptions = await driver.openSelectOptions(driver.combobox('VAT group', dialog));
    expect(vatOptions.some((option) => option.includes(seed.vatGroups.hidden.name))).toBe(false);

    await driver.selectOption(driver.combobox('Owner', dialog), seed.organA.firstName);
    await dialog.getByLabel('Name').fill('S2 Tripel');
    await dialog.getByLabel('Price incl. VAT (EUR)').fill('3.50');
    await driver.selectOption(
      driver.combobox('VAT group', dialog),
      `${seed.vatGroups.high.name} (${seed.vatGroups.high.percentage}%)`,
    );
    await expect(dialog.getByText(/Excl\. VAT preview:/)).toBeVisible();
    await driver.selectOption(
      driver.combobox('Category', dialog),
      seed.categories.beer.name,
    );
    await dialog.getByLabel('Alcohol percentage (%)').fill('8.5');
    const createProductRes = driver.waitForApiResponse('POST', '/products');
    await dialog.getByRole('button', { name: 'Create' }).click();
    expect((await createProductRes).status()).toBe(201);

    await expect(driver.heading('S2 Tripel', { level: 1 })).toBeVisible();
    await driver.saveProofScreenshot('backoffice-catalog-s2-product-detail.png');

    await driver.openProduct(seed.products.pilsner.id);
    const beforeCascade = await scenario.inspectCatalog({
      productId: seed.products.pilsner.id,
      containerId: seed.containers.publicContainer.id,
    });
    expect(beforeCascade.product?.currentRevision).toBe(1);
    expect(beforeCascade.container?.currentRevision).toBe(1);

    await page.getByLabel('Price incl. VAT (EUR)').fill('2.75');
    await driver.button('Save changes').click();
    await expect(page.getByText('Product saved.')).toBeVisible();

    const afterCascade = await scenario.inspectCatalog({
      productId: seed.products.pilsner.id,
      containerId: seed.containers.publicContainer.id,
    });
    expect(afterCascade.product?.currentRevision).toBe(2);
    expect(afterCascade.container?.currentRevision).toBe(2);

    await driver.button('Delete product').click();
    await driver.dialog().getByRole('button', { name: 'Delete product' }).click();
    await expect(driver.heading('Catalog', { level: 1 })).toBeVisible();

    const afterDelete = await scenario.inspectCatalog({
      productId: seed.products.pilsner.id,
    });
    expect(afterDelete.product?.deletedAt).not.toBeNull();
    expect(traffic.responses.filter((res) => res.status === 403)).toEqual([]);
  });

  test('S3: Admin uploads, replaces, and removes a product image with validation feedback', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'cat-s3-admin@sudosos.test',
      firstName: 'CatS3',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const seed = await arrangeCatalogFixture('S3', { organASelfService: true });
    const auth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);

    const driver = new BackofficeCatalogDriver(page);
    await driver.open('/backoffice/login');
    await driver.storeToken(auth.token);

    const traffic = driver.recordCatalogApiTraffic();
    await driver.openProduct(seed.products.pilsner.id);

    const imageInput = page.locator('input[type="file"]');
    const invalidPng = makeSolidPng(40, 100, [200, 40, 40]);
    await imageInput.setInputFiles({
      name: 'bad-ratio.png',
      mimeType: 'image/png',
      buffer: invalidPng,
    });
    await expect(page.getByRole('alert')).toBeVisible();

    const validPngA = makeSolidPng(80, 80, [30, 140, 90]);
    const uploadRes = driver.waitForApiResponse(
      'POST',
      `/products/${seed.products.pilsner.id}/image`,
    );
    await imageInput.setInputFiles({
      name: 'pilsner-a.png',
      mimeType: 'image/png',
      buffer: validPngA,
    });
    expect((await uploadRes).status()).toBe(204);

    const preview = page.getByRole('img', { name: `Image of ${seed.products.pilsner.name}` });
    await expect(preview).toBeVisible();
    await expect
      .poll(async () => preview.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);

    const afterUpload = await scenario.inspectCatalog({ productId: seed.products.pilsner.id });
    expect(afterUpload.product?.image).not.toBeNull();
    const firstImage = afterUpload.product?.image;

    const validPngB = makeSolidPng(96, 96, [40, 90, 200]);
    const replaceRes = driver.waitForApiResponse(
      'POST',
      `/products/${seed.products.pilsner.id}/image`,
    );
    await imageInput.setInputFiles({
      name: 'pilsner-b.png',
      mimeType: 'image/png',
      buffer: validPngB,
    });
    expect((await replaceRes).status()).toBe(204);

    const afterReplace = await scenario.inspectCatalog({ productId: seed.products.pilsner.id });
    expect(afterReplace.product?.image).not.toBeNull();
    expect(afterReplace.product?.image).not.toBe(firstImage);
    await driver.saveProofScreenshot('backoffice-catalog-s3-product-image.png');

    const deleteRes = driver.waitForApiResponse(
      'DELETE',
      `/products/${seed.products.pilsner.id}/image`,
    );
    await driver.button('Remove image').click();
    await driver.dialog().getByRole('button', { name: 'Remove image' }).click();
    expect((await deleteRes).status()).toBe(204);

    await expect(preview).toHaveCount(0);
    const afterRemove = await scenario.inspectCatalog({ productId: seed.products.pilsner.id });
    expect(afterRemove.product?.image).toBeNull();
    expect(traffic.responses.filter((res) => res.status === 403)).toEqual([]);
  });

  test('S4: Admin creates, edits (with multi-owner revenue notice), and deletes a container', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'cat-s4-admin@sudosos.test',
      firstName: 'CatS4',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const seed = await arrangeCatalogFixture('S4', { organASelfService: true });
    const auth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);

    const driver = new BackofficeCatalogDriver(page);
    await driver.open('/backoffice/login');
    await driver.storeToken(auth.token);

    const traffic = driver.recordCatalogApiTraffic();
    await driver.openCatalog('?tab=containers');

    await expect(driver.itemLink(seed.containers.publicContainer.name)).toBeVisible();
    await driver.button('New container').click();
    const dialog = driver.dialog();
    await expect(dialog).toBeVisible();

    await driver.selectOption(driver.combobox('Owner / seller', dialog), seed.organA.firstName);
    await dialog.getByLabel('Name').fill('S4 Joint Menu');
    await dialog.getByRole('button', { name: 'Add' }).first().click();
    const createContainerRes = driver.waitForApiResponse('POST', '/containers');
    await dialog.getByRole('button', { name: 'Create' }).click();
    const createdContainerResponse = await createContainerRes;
    expect(createdContainerResponse.status()).toBe(201);
    const createdContainer = (await createdContainerResponse.json()) as { id: number };

    await expect(driver.heading('S4 Joint Menu', { level: 1 })).toBeVisible();
    await expect(page.getByText(new RegExp(`credited to ${seed.organA.firstName}`))).toBeVisible();
    await driver.saveProofScreenshot('backoffice-catalog-s4-container-detail.png');

    await driver.button('Add product').click();
    const addDialog = driver.dialog();
    await expect(addDialog).toBeVisible();
    await addDialog.getByRole('searchbox').fill(seed.products.cola.name);
    await addDialog
      .getByRole('button', { name: `Add ${seed.products.cola.name}`, exact: true })
      .click();
    await expect(addDialog.getByText(`${seed.products.cola.name} added.`)).toBeVisible();
    await addDialog.getByRole('searchbox').fill('S4 Inline Bitter');
    await addDialog.getByRole('button', { name: 'New product', exact: true }).click();
    await expect(addDialog.getByRole('heading', { name: 'New product' })).toBeVisible();
    await addDialog.getByLabel('Price incl. VAT (EUR)').fill('3.20');
    await expect(driver.combobox('VAT group', addDialog)).toContainText('(9%)');
    await addDialog.getByLabel('Alcohol percentage (%)').fill('5');
    await expect(driver.combobox('VAT group', addDialog)).toContainText('(21%)');
    await driver.selectOption(
      driver.combobox('Category', addDialog),
      seed.categories.beer.name,
    );
    await addDialog.getByRole('button', { name: 'Create and add', exact: true }).click();
    await expect(addDialog.getByText('S4 Inline Bitter created and added.')).toBeVisible();
    await addDialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByTestId('container-products-grid')).toBeVisible();
    await expect(driver.itemLink(seed.products.cola.name)).toBeVisible();
    await expect(driver.itemLink('S4 Inline Bitter')).toBeVisible();

    await page.getByRole('button', { name: 'List view', exact: true }).click();
    await expect(page.getByTestId('container-products-list')).toBeVisible();
    await page.getByRole('button', { name: 'Grid view', exact: true }).click();
    await expect(page.getByTestId('container-products-grid')).toBeVisible();

    await driver.button('Remove S4 Inline Bitter').click();
    await expect(page.getByText('S4 Inline Bitter removed.')).toBeVisible();
    await expect(driver.itemLink('S4 Inline Bitter')).toHaveCount(0);
    await driver.button('Undo').click();
    await expect(driver.itemLink('S4 Inline Bitter')).toBeVisible();

    await page.getByLabel('Name').fill('S4 Joint Menu Updated');
    await driver.itemLink(seed.products.cola.name).click();
    const unsavedDialog = page.getByRole('dialog', { name: 'Leave without saving?' });
    await expect(unsavedDialog).toBeVisible();
    await unsavedDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(unsavedDialog).toBeHidden();

    await driver.button('Save changes').click();
    await expect(page.getByText('Container saved.')).toBeVisible();
    await expect(driver.heading('S4 Joint Menu Updated', { level: 1 })).toBeVisible();

    await driver.itemLink(seed.products.cola.name).click();
    await expect(driver.heading(seed.products.cola.name, { level: 1 })).toBeVisible();
    const productBreadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(productBreadcrumb.getByRole('link', { name: 'Catalog', exact: true })).toBeVisible();
    await expect(
      productBreadcrumb.getByRole('link', { name: 'S4 Joint Menu Updated', exact: true }),
    ).toBeVisible();

    await page.getByRole('link', { name: seed.organB.firstName, exact: true }).click();
    await expect(driver.heading(seed.organB.firstName, { level: 1 })).toBeVisible();
    const ownerBreadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(
      ownerBreadcrumb.getByRole('link', { name: 'S4 Joint Menu Updated', exact: true }),
    ).toBeVisible();
    await expect(
      ownerBreadcrumb.getByRole('link', { name: seed.products.cola.name, exact: true }),
    ).toBeVisible();
    await ownerBreadcrumb.getByRole('link', { name: 'S4 Joint Menu Updated', exact: true }).click();
    await expect(driver.heading('S4 Joint Menu Updated', { level: 1 })).toBeVisible();

    await driver.button('Delete container').click();
    await driver.dialog().getByRole('button', { name: 'Delete container' }).click();
    await expect(driver.heading('Catalog', { level: 1 })).toBeVisible();
    const inspectedContainer = await scenario.inspectCatalog({ containerId: createdContainer.id });
    expect(inspectedContainer.container?.deletedAt).not.toBeNull();
    expect(inspectedContainer.container?.auditActions).toEqual([
      'container.create',
      'container.update',
      'container.update',
      'container.update',
      'container.update',
      'container.update',
      'container.delete',
    ]);
    expect(traffic.responses.filter((res) => res.status === 403)).toEqual([]);
  });

  test('S10: Admin restocks a container from a phone in a few taps', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });

    const admin = await scenario.arrangeUser({
      email: 'cat-s10-admin@sudosos.test',
      firstName: 'CatS10',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const seed = await arrangeCatalogFixture('S10', { organASelfService: true });
    const containerId = seed.containers.publicContainer.id;
    const containerName = seed.containers.publicContainer.name;
    const driver = new BackofficeCatalogDriver(page);
    await driver.signInAs(admin.credentials.email, admin.credentials.password);

    await driver.button(`Add product to ${containerName}`).click();
    const dialog = driver.dialog();
    await dialog.getByRole('searchbox').fill(seed.products.legacyVatProduct.name);
    await dialog
      .getByRole('button', { name: `Add ${seed.products.legacyVatProduct.name}`, exact: true })
      .click();
    await expect(dialog.getByText(`${seed.products.legacyVatProduct.name} added.`)).toBeVisible();

    await dialog.getByRole('searchbox').fill('S10 New Tripel');
    await dialog.getByRole('button', { name: 'New product', exact: true }).click();
    await expect(driver.combobox('Category', dialog)).not.toContainText('Select a category');
    await dialog.getByLabel('Price incl. VAT (EUR)').fill('2.40');
    await dialog.getByLabel('Alcohol percentage (%)').fill('8.4');
    await driver.saveProofScreenshot('backoffice-catalog-s10-new-product-phone.png');
    await dialog.getByRole('button', { name: 'Create and add', exact: true }).click();
    await expect(dialog.getByText('S10 New Tripel created and added.')).toBeVisible();
    await driver.saveProofScreenshot('backoffice-catalog-s10-added-phone.png');

    await driver.openContainer(containerId);
    await expect(driver.itemLink(seed.products.legacyVatProduct.name)).toBeVisible();
    await expect(driver.itemLink('S10 New Tripel')).toBeVisible();
  });

  test('S5: Admin manages nested categories and cannot create cycles', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'cat-s5-admin@sudosos.test',
      firstName: 'CatS5',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const seed = await arrangeCatalogFixture('S5', { organASelfService: true });
    const auth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);

    const driver = new BackofficeCatalogDriver(page);
    await driver.open('/backoffice/login');
    await driver.storeToken(auth.token);

    const traffic = driver.recordCatalogApiTraffic();
    await driver.openCatalog('?tab=categories');

    await expect(driver.tableRow(seed.categories.darkBeer.name)).toContainText(
      seed.categories.beer.name,
    );

    await driver.button('New category').click();
    const createDialog = driver.dialog();
    await createDialog.getByLabel('Name').fill('S5 Stout');
    await driver.selectOption(
      driver.combobox('Parent category', createDialog),
      seed.categories.darkBeer.name,
    );
    const createCategoryRes = driver.waitForApiResponse('POST', '/product-categories');
    await createDialog.getByRole('button', { name: 'Create' }).click();
    const createdCategoryResponse = await createCategoryRes;
    expect(createdCategoryResponse.status()).toBe(201);
    const createdCategory = (await createdCategoryResponse.json()) as { id: number };

    await expect(driver.tableRow('S5 Stout')).toContainText(seed.categories.darkBeer.name);
    await driver.saveProofScreenshot('backoffice-catalog-s5-categories.png');

    await driver
      .tableRow(seed.categories.beer.name)
      .first()
      .getByRole('button', { name: 'Edit' })
      .click();
    const editDialog = driver.dialog();
    const parentChoices = await driver.openSelectOptions(
      driver.combobox('Parent category', editDialog),
    );
    expect(parentChoices.some((option) => option.includes(seed.categories.beer.name))).toBe(false);
    expect(parentChoices.some((option) => option.includes(seed.categories.darkBeer.name))).toBe(
      false,
    );
    expect(parentChoices.some((option) => option.includes('S5 Stout'))).toBe(false);

    await editDialog.getByLabel('Name').fill('S5 Craft Beer');
    await editDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(
      page.getByRole('row', { name: new RegExp(`${seed.categories.darkBeer.name}.*S5 Craft Beer`) }),
    ).toBeVisible();

    await page
      .getByRole('row', { name: new RegExp(`${seed.categories.darkBeer.name}.*S5 Craft Beer`) })
      .getByRole('button', { name: 'Edit' })
      .click();
    const parentDeleteDialog = driver.dialog();
    await parentDeleteDialog.getByRole('button', { name: 'Delete category' }).click();
    const parentDeleteConfirm = driver.confirmDialog();
    const conflictDeleteRes = driver.waitForApiResponse(
      'DELETE',
      `/product-categories/${seed.categories.darkBeer.id}`,
    );
    await parentDeleteConfirm.getByRole('button', { name: 'Delete', exact: true }).click();
    expect((await conflictDeleteRes).status()).toBe(409);
    await expect(
      parentDeleteDialog.getByText('Remove or move subcategories before deleting this category.'),
    ).toBeVisible();
    await parentDeleteDialog.getByRole('button', { name: 'Cancel' }).click();

    await driver.tableRow('S5 Stout').getByRole('button', { name: 'Edit' }).click();
    const leafDeleteDialog = driver.dialog();
    await leafDeleteDialog.getByRole('button', { name: 'Delete category' }).click();
    const leafDeleteConfirm = driver.confirmDialog();
    const leafDeleteRes = driver.waitForApiResponse(
      'DELETE',
      `/product-categories/${createdCategory.id}`,
    );
    await leafDeleteConfirm.getByRole('button', { name: 'Delete', exact: true }).click();
    expect((await leafDeleteRes).status()).toBe(204);
    await expect(driver.tableRow('S5 Stout')).toHaveCount(0);
    expect(traffic.responses.filter((res) => res.status === 403)).toEqual([]);
  });

  test('S7: Committee Seller live productSelfService unlocks creation without re-login', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const seed = await arrangeCatalogFixture('S7', {
      organASelfService: false,
      organBSelfService: false,
    });
    const seller = await scenario.arrangeUser({
      email: 'cat-s7-seller@sudosos.test',
      firstName: 'CatS7',
      lastName: 'Seller',
      type: 'MEMBER',
    });
    await scenario.arrangeOrganMember({
      email: seller.user.email,
      organName: seed.organA.firstName,
    });
    await scenario.arrangeCustomRole({
      email: seller.user.email,
      roleName: 'S7SellerRole',
      permissions: [
        'get:all:Product:*',
        'create:organ:Product:*',
        'update:organ:Product:*',
        'delete:organ:Product:*',
        'get:all:Container:*',
        'create:organ:Container:*',
        'update:organ:Container:*',
        'delete:organ:Container:*',
        'get:all:ProductCategory:*',
        'get:all:User:*',
      ],
    });

    const sellerAuth = await loginMockViaApi(seller.user.id);
    const driver = new BackofficeCatalogDriver(page);
    await driver.open('/backoffice/login');
    await driver.storeToken(sellerAuth.token);

    const traffic = driver.recordCatalogApiTraffic();
    await driver.openCatalog('?tab=products');

    await expect(
      page.getByText('Catalog self-service is not enabled for your organ'),
    ).toBeVisible();
    await expect(driver.button('New product')).toHaveCount(0);

    await scenario.arrangeCatalogOrgan({
      name: seed.organA.firstName,
      selfService: true,
    });

    await driver.reload();
    await expect(driver.button('New product')).toBeVisible();
    await expect(
      page.getByText('Catalog self-service is not enabled for your organ'),
    ).toHaveCount(0);

    await driver.openProduct(seed.products.cola.id);
    await expect(driver.button('Save changes')).toHaveCount(0);

    await driver.openProduct(seed.products.pilsner.id);
    await expect(driver.button('Save changes')).toBeVisible();
    expect(traffic.responses.filter((res) => res.status === 403)).toEqual([]);
  });

  test('S8: Narrow custom RBAC roles render only granted tabs and fire zero 403 requests', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const seed = await arrangeCatalogFixture('S8', { organASelfService: true });

    const categoryOnly = await scenario.arrangeUser({
      email: 'cat-s8-catonly@sudosos.test',
      firstName: 'CatS8',
      lastName: 'CatOnly',
      type: 'MEMBER',
    });
    await scenario.arrangeCustomRole({
      email: categoryOnly.user.email,
      roleName: 'S8CategoryManager',
      permissions: ['get:all:ProductCategory:*', 'create:all:ProductCategory:*'],
    });
    const catAuth = await loginMockViaApi(categoryOnly.user.id);

    const driver = new BackofficeCatalogDriver(page);
    await driver.open('/backoffice/login');
    await driver.storeToken(catAuth.token);

    const catTraffic = driver.recordCatalogApiTraffic();
    await driver.openCatalog();
    await expect(driver.heading('Catalog', { level: 1 })).toBeVisible();
    await expect(driver.tab('Categories')).toBeVisible();
    await expect(driver.tab('Products')).toHaveCount(0);
    await expect(driver.tab('Containers')).toHaveCount(0);
    await expect(driver.button('New category')).toBeVisible();
    expect(catTraffic.responses.filter((res) => res.status === 403)).toEqual([]);

    const productEditor = await scenario.arrangeUser({
      email: 'cat-s8-prodedit@sudosos.test',
      firstName: 'CatS8',
      lastName: 'ProdEditor',
      type: 'MEMBER',
    });
    await scenario.arrangeCustomRole({
      email: productEditor.user.email,
      roleName: 'S8ProductEditor',
      permissions: ['get:all:Product:*', 'update:all:Product:*'],
    });
    const prodAuth = await loginMockViaApi(productEditor.user.id);

    await driver.storeToken(prodAuth.token);
    const prodTraffic = driver.recordCatalogApiTraffic();
    await driver.openProduct(seed.products.pilsner.id);
    await expect(driver.heading(seed.products.pilsner.name, { level: 1 })).toBeVisible();
    await expect(driver.button('Save changes')).toBeVisible();
    await expect(page.getByText('Upload image', { exact: true })).toBeVisible();
    await expect(driver.button('Delete product')).toHaveCount(0);
    expect(prodTraffic.responses.filter((res) => res.status === 403)).toEqual([]);
  });

  test('S9: Dutch locale and hidden-VAT-group preservation on edit', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    const admin = await scenario.arrangeUser({
      email: 'cat-s9-admin@sudosos.test',
      firstName: 'CatS9',
      lastName: 'Admin',
      type: 'LOCAL_ADMIN',
    });
    const seed = await arrangeCatalogFixture('S9', { organASelfService: true });
    const auth = await loginLocalViaApi(admin.credentials.email, admin.credentials.password);

    const driver = new BackofficeCatalogDriver(page);
    await driver.open('/backoffice/login');
    await driver.storeToken(auth.token);

    await driver.openProduct(seed.products.legacyVatProduct.id);
    await expect(driver.combobox('VAT group')).toContainText(
      `${seed.vatGroups.hidden.name} (${seed.vatGroups.hidden.percentage}%) - Hidden`,
    );

    await driver.switchLanguage('Nederlands');
    await driver.openCatalog('?tab=products');
    await expect(driver.heading('Catalogus', { level: 1 })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Producten', exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Containers', exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Categorieen', exact: true })).toBeVisible();
  });
});
