import {
  ApiError,
  type ProductCategoryResponse,
  type UserResponse,
  type VatGroupResponse,
} from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { productImageUrl } from '../../../lib/product-image.pure';
import {
  availableCatalogTabs,
  buildCategoryTree,
  catalogErrorMessage,
  catalogItemRelation,
  categoryDeleteErrorKey,
  categoryFormSchema,
  computePriceExclVatCents,
  createContainerSchema,
  createProductSchema,
  filterCategoryTree,
  formatCatalogDate,
  formatCentsForInput,
  hasActiveContainerFilters,
  hasActiveProductFilters,
  isLockedMemberOrgan,
  MAX_PRODUCT_IMAGE_BYTES,
  organDisplayName,
  parseAlcoholInput,
  parseCatalogSearch,
  parseEuroToCents,
  resolveCatalogTab,
  resolveMemberOrgans,
  resolveWritableOrgans,
  sameNumberSet,
  selectableParentCategories,
  selectableVatGroups,
  suggestVatGroupId,
  toCatalogSearchParams,
  toContainersListParams,
  toProductsListParams,
  validateProductImageDimensions,
  validateProductImageFile,
} from './catalog.pure';

describe('catalog search params and tab resolution', () => {
  it('parses and round-trips catalog search params cleanly', () => {
    const parsed = parseCatalogSearch({
      tab: 'products',
      q: 'Pils',
      owner: '4',
      category: '2',
      vat: '1',
      flag: 'alcohol',
      page: '3',
      pageSize: '50',
    });
    expect(parsed).toEqual({
      tab: 'products',
      q: 'Pils',
      owner: 4,
      category: 2,
      vat: 1,
      flag: 'alcohol',
      visibility: 'all',
      page: 3,
      pageSize: 50,
    });
    expect(toCatalogSearchParams(parsed)).toEqual({
      tab: 'products',
      q: 'Pils',
      owner: '4',
      category: '2',
      vat: '1',
      flag: 'alcohol',
      page: '3',
      pageSize: '50',
    });
  });

  it('defaults invalid values safely and maps to API filter params', () => {
    const defaults = parseCatalogSearch({
      tab: 'invalid',
      owner: '-1',
      flag: 'unknown',
      visibility: 'weird',
      page: '0',
      pageSize: '15',
    });
    expect(defaults).toEqual({
      tab: undefined,
      q: '',
      owner: undefined,
      category: undefined,
      vat: undefined,
      flag: 'all',
      visibility: 'all',
      page: 1,
      pageSize: 20,
    });
    expect(toCatalogSearchParams(defaults)).toEqual({});
    expect(hasActiveProductFilters(defaults)).toBe(false);
    expect(hasActiveContainerFilters(defaults)).toBe(false);

    const productParams = toProductsListParams({
      ...defaults,
      q: ' Cola ',
      owner: 7,
      category: 3,
      vat: 2,
      flag: 'featured',
      page: 2,
    });
    expect(productParams).toEqual({
      page: 2,
      pageSize: 20,
      productName: 'Cola',
      ownerId: 7,
      categoryId: 3,
      vatGroupId: 2,
      featured: true,
      preferred: undefined,
      priceList: undefined,
      alcoholic: undefined,
    });

    const containerParams = toContainersListParams({
      ...defaults,
      q: 'Bar',
      owner: 5,
      visibility: 'private',
    });
    expect(containerParams).toEqual({
      page: 1,
      pageSize: 20,
      containerName: 'Bar',
      ownerId: 5,
      isPublic: false,
    });
  });

  it('resolves permitted tabs in canonical order with containers first', () => {
    expect(availableCatalogTabs(() => true)).toEqual(['containers', 'products', 'categories']);
    expect(resolveCatalogTab(undefined, ['containers', 'products', 'categories'])).toBe(
      'containers',
    );
    const tabs = availableCatalogTabs((action, relation, resource) => {
      return action === 'get' && relation === 'all' && resource === 'ProductCategory';
    });
    expect(tabs).toEqual(['categories']);
    expect(resolveCatalogTab('products', tabs)).toBe('categories');
    expect(resolveCatalogTab('categories', tabs)).toBe('categories');
    expect(resolveCatalogTab(undefined, [])).toBeNull();
  });
});

describe('organ self-service and relation helpers', () => {
  const sessionOrgans = [
    { id: 10, firstName: 'BAC', lastName: '', deleted: false, productSelfService: false },
    { id: 11, firstName: 'Old', lastName: '', deleted: true, productSelfService: true },
    { id: 12, firstName: 'Cie', lastName: '', deleted: false, productSelfService: false },
  ];
  const liveOrgans: UserResponse[] = [
    {
      id: 10,
      firstName: 'BAC',
      lastName: '',
      type: 'ORGAN',
      active: true,
      deleted: false,
      canGoIntoDebt: false,
      productSelfService: true,
    },
    {
      id: 12,
      firstName: 'Cie',
      lastName: '',
      type: 'ORGAN',
      active: true,
      deleted: false,
      canGoIntoDebt: false,
      productSelfService: false,
    },
    {
      id: 13,
      firstName: 'Other',
      lastName: '',
      type: 'ORGAN',
      active: true,
      deleted: false,
      canGoIntoDebt: false,
      productSelfService: false,
    },
  ];

  it('prefers live productSelfService over stale JWT session organs and excludes deleted organs', () => {
    const resolved = resolveMemberOrgans(sessionOrgans, liveOrgans);
    expect(resolved).toEqual([
      { id: 10, name: 'BAC', productSelfService: true },
      { id: 12, name: 'Cie', productSelfService: false },
    ]);
    expect(catalogItemRelation(10, 1, resolved)).toBe('organ');
    expect(catalogItemRelation(12, 1, resolved)).toBe('all');
    expect(catalogItemRelation(1, 1, resolved)).toBe('own');
    expect(isLockedMemberOrgan(12, resolved)).toBe(true);
    expect(isLockedMemberOrgan(10, resolved)).toBe(false);
    expect(isLockedMemberOrgan(13, resolved)).toBe(false);

    expect(resolveWritableOrgans(false, true, liveOrgans, resolved)).toEqual([
      { id: 10, name: 'BAC', productSelfService: true },
    ]);
    expect(resolveWritableOrgans(true, false, liveOrgans, resolved).map((o) => o.id)).toEqual([
      10, 12, 13,
    ]);
    expect(organDisplayName({ id: 5, firstName: '', lastName: '' })).toBe('#5');
  });
});

describe('VAT, money, category tree, and image helpers', () => {
  it('computes VAT-exclusive cents matching backend rounding and filters VAT groups', () => {
    expect(computePriceExclVatCents(250, 21)).toBe(207);
    expect(computePriceExclVatCents(100, 0)).toBe(100);
    expect(parseEuroToCents('2.50')).toBe(250);
    expect(parseEuroToCents('2,5')).toBe(250);
    expect(parseEuroToCents('0')).toBe(0);
    expect(parseEuroToCents('-1')).toBeNull();
    expect(parseEuroToCents('1.234')).toBeNull();
    expect(formatCentsForInput(250)).toBe('2.50');

    const groups: VatGroupResponse[] = [
      { id: 1, name: 'Zero', percentage: 0, hidden: false, deleted: false },
      { id: 2, name: 'Legacy', percentage: 19, hidden: true, deleted: false },
      { id: 3, name: 'High', percentage: 21, hidden: false, deleted: false },
      { id: 4, name: 'Removed', percentage: 6, hidden: false, deleted: true },
    ];
    expect(selectableVatGroups(groups).map((entry) => entry.group.id)).toEqual([1, 3]);
    expect(selectableVatGroups(groups, 2)).toEqual([
      { group: groups[0], isHiddenCurrent: false },
      { group: groups[1], isHiddenCurrent: true },
      { group: groups[2], isHiddenCurrent: false },
    ]);
  });

  it('builds deep category trees, excludes cycles on edit, and filters by path', () => {
    const alcohol: ProductCategoryResponse = { id: 1, name: 'Alcohol' };
    const beer: ProductCategoryResponse = { id: 2, name: 'Beer', parent: { id: 1, name: 'Alcohol' } };
    const dark: ProductCategoryResponse = { id: 3, name: 'Dark beers', parent: { id: 2, name: 'Beer' } };
    const snacks: ProductCategoryResponse = { id: 4, name: 'Snacks' };

    const tree = buildCategoryTree([dark, snacks, beer, alcohol]);
    expect(tree.map((node) => `${node.depth}:${node.path}:${node.isLeaf}`)).toEqual([
      '0:Alcohol:false',
      '1:Alcohol / Beer:false',
      '2:Alcohol / Beer / Dark beers:true',
      '0:Snacks:true',
    ]);

    expect(selectableParentCategories(tree, 1).map((n) => n.category.id)).toEqual([4]);
    expect(selectableParentCategories(tree, 2).map((n) => n.category.id)).toEqual([1, 4]);
    expect(filterCategoryTree(tree, 'beer').map((n) => n.category.id)).toEqual([2, 3]);
  });

  it('validates product image metadata, dimensions, and form schemas', () => {
    expect(validateProductImageFile({ size: 1024, type: 'image/png' })).toBeNull();
    expect(validateProductImageFile({ size: 1024, type: 'application/pdf' })).toBe('unsupportedType');
    expect(validateProductImageFile({ size: MAX_PRODUCT_IMAGE_BYTES + 1, type: 'image/png' })).toBe(
      'tooLarge',
    );
    expect(validateProductImageDimensions(128, 128)).toBeNull();
    expect(validateProductImageDimensions(63, 64)).toBe('tooSmall');
    expect(validateProductImageDimensions(200, 80)).toBe('badAspectRatio');
    expect(productImageUrl('abc.png')).toBe('/static/products/abc.png');
    expect(productImageUrl(null)).toBeNull();

    expect(
      createProductSchema.safeParse({
        ownerId: '10',
        name: '  Craft Pilsner ',
        priceEuros: '2.50',
        vatId: '1',
        categoryId: '2',
        alcoholPercentage: '5.2',
        featured: true,
        preferred: false,
        priceList: true,
      }).success,
    ).toBe(true);

    expect(
      createProductSchema.safeParse({
        ownerId: '10',
        name: '   ',
        priceEuros: '2.50',
        vatId: '1',
        categoryId: '2',
        alcoholPercentage: '105',
        featured: false,
        preferred: false,
        priceList: false,
      }).success,
    ).toBe(false);

    expect(createContainerSchema.safeParse({ ownerId: '10', name: 'Bar', isPublic: true }).success).toBe(
      true,
    );
    expect(categoryFormSchema.safeParse({ name: 'Drinks', parentCategoryId: '' }).success).toBe(true);
    expect(parseAlcoholInput('5,2')).toBe(5.2);
    expect(sameNumberSet([1, 2], [2, 1])).toBe(true);
    expect(sameNumberSet([1, 2], [1, 3])).toBe(false);

    const vatFixtures: VatGroupResponse[] = [
      { id: 1, name: 'Zero', percentage: 0, hidden: false, deleted: false },
      { id: 2, name: 'Low', percentage: 9, hidden: false, deleted: false },
      { id: 3, name: 'High', percentage: 21, hidden: false, deleted: false },
      { id: 4, name: 'Legacy', percentage: 6, hidden: true, deleted: false },
    ];
    expect(suggestVatGroupId(vatFixtures, 0)).toBe('2');
    expect(suggestVatGroupId(vatFixtures, 5)).toBe('3');
    expect(suggestVatGroupId([], 0)).toBe('');
    expect(suggestVatGroupId([vatFixtures[0]!], 0)).toBe('1');
    expect(suggestVatGroupId([vatFixtures[0]!, { ...vatFixtures[1]!, percentage: 12 }], 0)).toBe(
      '2',
    );
    expect(suggestVatGroupId([vatFixtures[0]!, { ...vatFixtures[1]!, percentage: 12 }], 8)).toBe(
      '2',
    );
  });

  it('covers remaining search, filter, image, category, and organ edge branches', () => {
    expect(
      toProductsListParams({
        ...parseCatalogSearch({}),
        flag: 'preferred',
      }),
    ).toMatchObject({ preferred: true, featured: undefined, priceList: undefined, alcoholic: undefined });
    expect(
      toProductsListParams({
        ...parseCatalogSearch({}),
        flag: 'priceList',
      }),
    ).toMatchObject({ priceList: true });
    expect(
      toProductsListParams({
        ...parseCatalogSearch({}),
        flag: 'alcohol',
      }),
    ).toMatchObject({ alcoholic: true });
    expect(
      toContainersListParams({
        ...parseCatalogSearch({}),
        visibility: 'public',
      }),
    ).toMatchObject({ isPublic: true });
    expect(
      toCatalogSearchParams({
        ...parseCatalogSearch({}),
        visibility: 'private',
      }),
    ).toEqual({ visibility: 'private' });
    expect(hasActiveProductFilters({ ...parseCatalogSearch({}), owner: 1 })).toBe(true);
    expect(hasActiveProductFilters({ ...parseCatalogSearch({}), category: 2 })).toBe(true);
    expect(hasActiveProductFilters({ ...parseCatalogSearch({}), vat: 3 })).toBe(true);
    expect(hasActiveProductFilters({ ...parseCatalogSearch({}), flag: 'featured' })).toBe(true);
    expect(hasActiveContainerFilters({ ...parseCatalogSearch({}), q: 'x' })).toBe(true);
    expect(hasActiveContainerFilters({ ...parseCatalogSearch({}), owner: 1 })).toBe(true);
    expect(hasActiveContainerFilters({ ...parseCatalogSearch({}), visibility: 'public' })).toBe(true);

    expect(parseCatalogSearch({ tab: 'containers', visibility: 'public', flag: 'priceList' })).toMatchObject({
      tab: 'containers',
      visibility: 'public',
      flag: 'priceList',
    });
    expect(parseCatalogSearch({ tab: 'categories', flag: 'preferred' })).toMatchObject({
      tab: 'categories',
      flag: 'preferred',
    });
    expect(parseCatalogSearch({ pageSize: '100', owner: 5, page: 2 })).toMatchObject({
      pageSize: 100,
      owner: 5,
      page: 2,
    });
    expect(parseCatalogSearch({ owner: 'abc', page: Number.NaN })).toMatchObject({
      owner: undefined,
      page: 1,
    });

    expect(resolveCatalogTab('containers', ['products', 'categories'])).toBe('products');
    expect(resolveCatalogTab(undefined, [])).toBeNull();
    expect(parseEuroToCents('')).toBeNull();
    expect(parseEuroToCents('-1')).toBeNull();
    expect(parseEuroToCents('1,5')).toBe(150);
    expect(parseEuroToCents('1.234')).toBeNull();
    expect(parseAlcoholInput('')).toBe(0);
    expect(computePriceExclVatCents(100, 0)).toBe(100);
    expect(productImageUrl(null)).toBeNull();
    expect(productImageUrl('')).toBeNull();
    expect(productImageUrl('foo.png')).toBe('/static/products/foo.png');
    expect(sameNumberSet([1, 2], [1])).toBe(false);
    expect(organDisplayName({ id: 9, firstName: '', lastName: '' })).toBe('#9');
    expect(organDisplayName({ id: 9, firstName: 'Ada', lastName: 'Lovelace' })).toBe('Ada Lovelace');

    expect(validateProductImageFile({ type: 'image/png', size: MAX_PRODUCT_IMAGE_BYTES })).toBeNull();
    expect(validateProductImageFile({ type: 'image/png', size: MAX_PRODUCT_IMAGE_BYTES + 1 })).toBe('tooLarge');
    expect(validateProductImageFile({ type: 'text/plain', size: 10 })).toBe('unsupportedType');
    expect(validateProductImageDimensions(64, 64)).toBeNull();
    expect(validateProductImageDimensions(63, 100)).toBe('tooSmall');
    expect(validateProductImageDimensions(100, 63)).toBe('tooSmall');
    expect(validateProductImageDimensions(200, 100)).toBe('badAspectRatio');
    expect(validateProductImageDimensions(100, 200)).toBe('badAspectRatio');

    expect(catalogItemRelation(10, 10, [{ id: 10, name: 'BAC', productSelfService: true }])).toBe('own');
    expect(catalogItemRelation(10, 5, [{ id: 10, name: 'BAC', productSelfService: true }])).toBe('organ');
    expect(catalogItemRelation(10, 5, [{ id: 10, name: 'BAC', productSelfService: false }])).toBe('all');
    expect(isLockedMemberOrgan(10, [{ id: 10, name: 'BAC', productSelfService: false }])).toBe(true);
    expect(isLockedMemberOrgan(10, [{ id: 10, name: 'BAC', productSelfService: true }])).toBe(false);
    expect(resolveWritableOrgans(false, false, [], [])).toEqual([]);
    expect(
      resolveMemberOrgans(
        [{ id: 10, firstName: 'BAC', deleted: false, productSelfService: true }],
        undefined,
      ),
    ).toEqual([{ id: 10, name: 'BAC', productSelfService: true }]);
    expect(
      selectableVatGroups(
        [
          { id: 1, name: 'Del', percentage: 0, hidden: false, deleted: true },
          { id: 2, name: 'Old', percentage: 6, hidden: true, deleted: false },
          { id: 3, name: 'High', percentage: 21, hidden: false, deleted: false },
        ],
        2,
      ).map((x) => x.group.id),
    ).toEqual([2, 3]);

    const cycleCats: ProductCategoryResponse[] = [
      { id: 1, name: 'A', parent: { id: 2, name: 'B' } },
      { id: 2, name: 'B', parent: { id: 1, name: 'A' } },
    ];
    expect(buildCategoryTree(cycleCats).length).toBeGreaterThanOrEqual(0);
    expect(filterCategoryTree(buildCategoryTree([{ id: 1, name: 'Drinks' }]), '   ')).toHaveLength(1);
    expect(selectableParentCategories(buildCategoryTree([{ id: 1, name: 'Drinks' }]), undefined)).toHaveLength(1);
    expect(createContainerSchema.safeParse({ ownerId: '', name: '', isPublic: false }).success).toBe(false);
    expect(categoryFormSchema.safeParse({ name: '', parentCategoryId: 'root' }).success).toBe(false);
    expect(catalogErrorMessage(new Error('Oops'), 'Fallback')).toBe('Oops');
    expect(catalogErrorMessage(new Error('   '), 'Fallback')).toBe('Fallback');
    expect(catalogErrorMessage('nope', 'Fallback')).toBe('Fallback');
    expect(formatCatalogDate(undefined, 'en')).toBe('-');
    expect(formatCatalogDate('not-a-date', 'en')).toBe('-');
    expect(formatCatalogDate('2026-12-20T12:00:00.000Z', 'en')).not.toBe('-');
    expect(formatCatalogDate('2026-12-20T12:00:00.000Z', 'en', true)).not.toBe('-');
    expect(parseCatalogSearch({ pageSize: '20' }).pageSize).toBe(20);
    expect(parseCatalogSearch({ q: 123 as unknown as string }).q).toBe('');
    expect(parseEuroToCents('12')).toBe(1200);
    expect(parseEuroToCents('12.5')).toBe(1250);
    expect(parseEuroToCents('12.50')).toBe(1250);
    expect(parseAlcoholInput('not-a-number')).toBe(0);
    expect(organDisplayName({ id: 4, firstName: 'BAC' })).toBe('BAC');
    expect(
      resolveMemberOrgans(
        [{ id: 10, firstName: 'BAC', deleted: true, productSelfService: true }],
        undefined,
      ),
    ).toEqual([]);
    expect(
      resolveMemberOrgans(
        [{ id: 10, firstName: 'BAC', deleted: false, productSelfService: false }],
        [
          {
            id: 10,
            firstName: 'BAC',
            lastName: '',
            type: 'ORGAN',
            active: true,
            deleted: false,
            canGoIntoDebt: false,
            productSelfService: true,
          },
        ],
      ),
    ).toEqual([{ id: 10, name: 'BAC', productSelfService: true }]);
    expect(
      resolveWritableOrgans(
        true,
        false,
        [
          {
            id: 10,
            firstName: 'BAC',
            lastName: '',
            type: 'ORGAN',
            active: true,
            deleted: false,
            canGoIntoDebt: false,
            productSelfService: false,
          },
          {
            id: 11,
            firstName: 'Old',
            lastName: '',
            type: 'ORGAN',
            active: false,
            deleted: true,
            canGoIntoDebt: false,
            productSelfService: false,
          },
        ],
        [],
      ),
    ).toHaveLength(1);
    expect(
      resolveWritableOrgans(false, true, undefined, [
        { id: 10, name: 'BAC', productSelfService: true },
        { id: 11, name: 'Cie', productSelfService: false },
      ]),
    ).toEqual([{ id: 10, name: 'BAC', productSelfService: true }]);
    expect(
      buildCategoryTree([
        { id: 1, name: 'Zed', parent: { id: 99, name: 'Missing' } },
        { id: 2, name: 'Alpha' },
        { id: 3, name: 'Alpha' },
      ]).map((n) => n.category.id),
    ).toEqual([2, 3, 1]);
    expect(computePriceExclVatCents(-5, 21)).toBe(0);
    expect(computePriceExclVatCents(Number.NaN, 21)).toBe(0);
    expect(computePriceExclVatCents(100, Number.NaN)).toBe(100);
    expect(
      selectableVatGroups([
        { id: 5, name: 'A', percentage: 9, hidden: false, deleted: false },
        { id: 2, name: 'B', percentage: 9, hidden: false, deleted: false },
        { id: 9, name: 'H', percentage: 6, hidden: true, deleted: false },
      ]).map((x) => x.group.id),
    ).toEqual([2, 5]);
    expect(parseCatalogSearch({ pageSize: '50' }).pageSize).toBe(50);
    expect(
      availableCatalogTabs(() => false),
    ).toEqual([]);
    expect(validateProductImageDimensions(0, 100)).toBe('unreadable');
    expect(validateProductImageDimensions(100, 0)).toBe('unreadable');
    expect(validateProductImageDimensions(Number.NaN, 100)).toBe('unreadable');
    expect(
      createProductSchema.safeParse({
        ownerId: '1',
        name: 'Zero Alc',
        priceEuros: '1.00',
        vatId: '1',
        categoryId: '1',
        alcoholPercentage: '',
        featured: false,
        preferred: false,
        priceList: false,
      }).success,
    ).toBe(true);
    expect(
      createProductSchema.safeParse({
        ownerId: '1',
        name: 'Bad Alc',
        priceEuros: '1.00',
        vatId: '1',
        categoryId: '1',
        alcoholPercentage: 'nope',
        featured: false,
        preferred: false,
        priceList: false,
      }).success,
    ).toBe(false);
    expect(
      parseCatalogSearch({ q: 'abc', owner: '10', category: '2', vat: '3', flag: 'featured', visibility: 'private' }),
    ).toMatchObject({ q: 'abc', owner: 10, category: 2, vat: 3, flag: 'featured', visibility: 'private' });
    expect(
      categoryDeleteErrorKey(
        new ApiError(409, 'Has children', { code: 'PRODUCT_CATEGORY_HAS_CHILDREN' }),
      ),
    ).toBe('hasChildren');
    expect(
      categoryDeleteErrorKey(new ApiError(409, 'In use', { code: 'PRODUCT_CATEGORY_IN_USE' })),
    ).toBe('inUse');
    expect(
      categoryDeleteErrorKey(
        new ApiError(404, 'Missing', { code: 'PRODUCT_CATEGORY_NOT_FOUND' }),
      ),
    ).toBe('notFound');
    expect(
      categoryDeleteErrorKey(new ApiError(500, 'Boom', { code: 'INTERNAL_SERVER_ERROR' })),
    ).toBe('failed');
    expect(categoryDeleteErrorKey(new Error('network'))).toBe('failed');
  });
});
