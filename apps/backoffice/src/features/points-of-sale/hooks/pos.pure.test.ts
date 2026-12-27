import {
  ApiError,
  type CanCheck,
  type PointOfSaleWithContainersResponse,
  type UserResponse,
} from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  attachableTo,
  automaticTheme,
  canListOrgans,
  canListRoles,
  createPosSchema,
  formatPosDateTime,
  hasActivePosFilters,
  isPosDraftDirty,
  isUnavailable,
  organFilterOptions,
  parsePosDetailSearch,
  parsePositiveInt,
  parsePosSearch,
  personName,
  posErrorKey,
  posNameSchema,
  posOwnerOptions,
  revenuePerSeller,
  posRelation,
  toggleContainer,
  toggleId,
  toListState,
  toPosDetailSearchParams,
  toPosDraft,
  toPosListParams,
  toPosSearchParams,
  toPosUpdate,
} from './pos.pure';

const BAC = { id: 10, firstName: 'BAC', lastName: '' };
const CIE = { id: 11, firstName: 'Cie', lastName: '' };

const POS: PointOfSaleWithContainersResponse = {
  id: 7,
  name: 'Borrel Bar',
  revision: 3,
  owner: BAC,
  user: { id: 70, firstName: 'Point of Sale', lastName: '' },
  useAuthentication: false,
  theme: null,
  themeOverride: null,
  openingCategories: { beforeAlcoholTimeId: null, fromAlcoholTimeId: null },
  containerCount: 1,
  cashierRoles: [{ id: 5, name: 'Bartender', systemDefault: false }],
  containers: [{ id: 1, name: 'Drinks', revision: 1, public: false, owner: BAC, products: [] }],
};

function organ(id: number, firstName: string, patch: Partial<UserResponse> = {}): UserResponse {
  return {
    id,
    firstName,
    lastName: '',
    type: 'ORGAN',
    active: true,
    deleted: false,
    canGoIntoDebt: false,
    ...patch,
  };
}

function grants(...allowed: string[]): CanCheck {
  return (action, relation, entity, attribute) =>
    allowed.includes(`${action}:${String(relation)}:${entity}:${attribute}`);
}

function apiError(status: number): ApiError {
  return Object.assign(Object.create(ApiError.prototype) as ApiError, { status });
}

describe('directory search', () => {
  it('reads valid filters and falls back on nonsense', () => {
    expect(
      parsePosSearch({ q: 7, owner: '10', mode: 'self-service', page: '2', pageSize: 50 }),
    ).toEqual({ q: '7', owner: 10, mode: 'self-service', page: 2, pageSize: 50 });
    expect(
      parsePosSearch({ q: null, owner: '-1', mode: 'x', page: '0', pageSize: 33 }),
    ).toEqual({ q: '', owner: undefined, mode: 'all', page: 1, pageSize: 20 });
  });

  it('keeps default values out of the URL and round-trips the rest', () => {
    expect(toPosSearchParams(parsePosSearch({}))).toEqual({});
    const params = { q: 'bar', owner: '10', mode: 'cashier', page: '3', pageSize: '100' };
    expect(toPosSearchParams(parsePosSearch(params))).toEqual(params);
  });

  it('turns filters into server parameters', () => {
    expect(toPosListParams(parsePosSearch({ q: ' bar ', mode: 'cashier' }))).toEqual({
      page: 1,
      pageSize: 20,
      name: 'bar',
      ownerId: undefined,
      useAuthentication: false,
    });
    expect(toPosListParams(parsePosSearch({ mode: 'self-service' })).useAuthentication).toBe(true);
    expect(toPosListParams(parsePosSearch({})).useAuthentication).toBeUndefined();
  });

  it('only counts real filters as active', () => {
    expect(hasActivePosFilters(parsePosSearch({ q: '  ', page: 2, pageSize: 50 }))).toBe(false);
    for (const raw of [{ q: 'a' }, { owner: 1 }, { mode: 'cashier' }]) {
      expect(hasActivePosFilters(parsePosSearch(raw))).toBe(true);
    }
  });

  it('rejects ids that are not positive whole numbers', () => {
    for (const value of ['1.5', '1e3', '', 'abc', 0, null, '99999999999999999999']) {
      expect(parsePositiveInt(value)).toBeUndefined();
    }
  });
});

describe('detail search', () => {
  it('only keeps the page on the transactions tab', () => {
    expect(parsePosDetailSearch({ tab: 'nope' })).toEqual({ tab: 'overview', tpage: 1, open: [] });
    expect(toPosDetailSearchParams({ tab: 'overview', tpage: 4, open: [] })).toEqual({});
    expect(toPosDetailSearchParams({ tab: 'transactions', tpage: 4, open: [1] })).toEqual({
      tab: 'transactions',
      tpage: '4',
    });
  });

  it('only keeps an open transaction on the transactions tab', () => {
    const search = parsePosDetailSearch({ tab: 'transactions', transaction: '90' });
    expect(search.transaction).toBe(90);
    expect(toPosDetailSearchParams(search)).toEqual({ tab: 'transactions', transaction: '90' });
    expect(toPosDetailSearchParams({ ...search, tab: 'overview' })).toEqual({});
  });

  it('remembers which containers are expanded on the overview', () => {
    expect(parsePosDetailSearch({ open: '2,1,2,x,-3' }).open).toEqual([2, 1]);
    expect(parsePosDetailSearch({ open: 4 }).open).toEqual([4]);
    expect(toPosDetailSearchParams({ tab: 'overview', tpage: 1, open: [2, 1] })).toEqual({
      open: '2,1',
    });
  });
});

describe('revenue per seller', () => {
  it('adds up the parts of a sale that go to the same owner', () => {
    const part = (sellerId: number, amount: number) => ({
      id: amount,
      to: { id: sellerId, firstName: `Organ ${sellerId}`, lastName: '' },
      container: { id: 1, name: 'Drinks', revision: 1, public: false },
      subTransactionRows: [],
      totalPriceInclVat: { amount, currency: 'EUR', precision: 2 },
    });
    const revenue = revenuePerSeller({
      id: 1,
      version: 1,
      from: { id: 2, firstName: 'Bo', lastName: 'Buyer' },
      pointOfSale: { id: 7, name: 'Bar', revision: 1, useAuthentication: false },
      subTransactions: [part(10, 190), part(11, 60), part(10, 95)],
      totalPriceInclVat: { amount: 345, currency: 'EUR', precision: 2 },
      paidByTerminal: false,
    });
    expect(revenue.map(({ seller, cents }) => [seller.id, cents])).toEqual([
      [10, 285],
      [11, 60],
    ]);
  });
});

describe('permissions', () => {
  it('needs every name field to list organs', () => {
    expect(canListOrgans(grants('get:all:User:id', 'get:all:User:firstName'))).toBe(false);
    expect(
      canListOrgans(
        grants('get:all:User:id', 'get:all:User:firstName', 'get:all:User:lastName'),
      ),
    ).toBe(true);
  });

  it('accepts either role grant', () => {
    expect(canListRoles(grants())).toBe(false);
    expect(canListRoles(grants('get:all:Role:*'))).toBe(true);
    expect(canListRoles(grants('get:all:Roles:*'))).toBe(true);
  });

  it('resolves the relation from the owner like the backend does', () => {
    const organs = [organ(10, 'BAC'), organ(12, 'Old', { deleted: true })];
    expect(posRelation(3, 3, organs)).toBe('own');
    expect(posRelation(10, 3, organs)).toBe('organ');
    expect(posRelation(12, 3, organs)).toBe('all');
    expect(posRelation(11, undefined, organs)).toBe('all');
  });

  it('offers only owners the user may create a till for', () => {
    const organs = [organ(11, 'Cie'), organ(10, 'BAC'), organ(12, 'Idle', { active: false })];
    const members = [organ(10, 'BAC'), organ(12, 'Idle')];
    const all = grants('create:all:PointOfSale:*');
    const own = grants('create:organ:PointOfSale:*');
    expect(posOwnerOptions(all, organs, []).map((entry) => entry.name)).toEqual(['BAC', 'Cie']);
    expect(posOwnerOptions(own, organs, members).map((entry) => entry.name)).toEqual(['BAC']);
    expect(posOwnerOptions(own, undefined, members).map((entry) => entry.id)).toEqual([10, 12]);
    expect(posOwnerOptions(grants(), organs, members)).toEqual([]);
  });

  it('lets the filter find tills of inactive organs but not deleted ones', () => {
    const options = organFilterOptions([
      organ(12, 'Idle', { active: false }),
      organ(13, 'Gone', { deleted: true }),
    ]);
    expect(options).toEqual([{ id: 12, name: 'Idle' }]);
  });
});

describe('editing', () => {
  const saved = toPosDraft(POS);
  const snacks = { id: 2, name: 'Snacks', public: true, owner: CIE };

  it('is clean until something really differs', () => {
    expect(isPosDraftDirty({ ...saved, name: ' Borrel Bar ' }, saved)).toBe(false);
    expect(isPosDraftDirty({ ...saved, name: 'Other' }, saved)).toBe(true);
    expect(isPosDraftDirty({ ...saved, useAuthentication: true }, saved)).toBe(true);
    expect(isPosDraftDirty({ ...saved, containers: [] }, saved)).toBe(true);
    expect(isPosDraftDirty({ ...saved, cashierRoleIds: [] }, saved)).toBe(true);
    expect(isPosDraftDirty({ ...saved, themeOverride: 'ivv-navy' }, saved)).toBe(true);
  });

  it('leaves cashier roles out of the update unless they changed in cashier mode', () => {
    expect(toPosUpdate({ ...saved, name: ' New ' }, saved)).toEqual({
      revision: saved.revision,
      name: 'New',
      useAuthentication: false,
      containers: [1],
    });
    expect(toPosUpdate({ ...saved, cashierRoleIds: [] }, saved).cashierRoleIds).toEqual([]);
    expect(
      toPosUpdate({ ...saved, cashierRoleIds: [], useAuthentication: true }, saved),
    ).not.toHaveProperty('cashierRoleIds');
  });

  it('only sends the theme when it changed, and null to make it automatic again', () => {
    expect(toPosUpdate({ ...saved, name: 'New' }, saved)).not.toHaveProperty('themeOverride');
    const picked = { ...saved, themeOverride: 'ivv-navy' };
    expect(toPosUpdate(picked, saved).themeOverride).toBe('ivv-navy');
    expect(toPosUpdate(saved, picked).themeOverride).toBeNull();
  });

  it('only knows the theme of the owner while the till shows it', () => {
    const green = { ...POS, theme: 'grolsch-green' };
    expect(automaticTheme(green)).toBe('grolsch-green');
    expect(automaticTheme(POS)).toBe('sudosos-red');
    expect(automaticTheme({ ...green, themeOverride: 'grolsch-green' })).toBeUndefined();
    expect(automaticTheme({ ...POS, useAuthentication: true })).toBeUndefined();
  });

  it('toggles roles and containers', () => {
    expect(toggleId([1, 2], 1)).toEqual([2]);
    expect(toggleId([2], 1)).toEqual([2, 1]);
    const both = toggleContainer(saved.containers, snacks);
    expect(both.map((entry) => entry.id)).toEqual([1, 2]);
    expect(toggleContainer(both, snacks).map((entry) => entry.id)).toEqual([1]);
  });

  it('drops private containers of the previous owner when the owner changes', () => {
    const both = toggleContainer(saved.containers, snacks);
    expect(attachableTo(both, CIE.id).map((entry) => entry.id)).toEqual([2]);
    expect(attachableTo(both, BAC.id)).toHaveLength(2);
  });

  it('checks the name the way the server does', () => {
    expect(posNameSchema.safeParse('  ').error?.issues[0]?.message).toBe('nameRequired');
    expect(posNameSchema.safeParse('x'.repeat(65)).error?.issues[0]?.message).toBe('nameTooLong');
    expect(
      createPosSchema.safeParse({ ownerId: '', name: 'Bar', useAuthentication: false }).error
        ?.issues[0]?.message,
    ).toBe('ownerRequired');
  });
});

describe('display', () => {
  it('maps failures to a message by status', () => {
    expect([400, 403, 404, 409, 500].map((status) => posErrorKey(apiError(status)))).toEqual([
      'rejected',
      'forbidden',
      'gone',
      'outdated',
      'failed',
    ]);
    expect(posErrorKey(new Error('offline'))).toBe('failed');
    expect(isUnavailable(apiError(404))).toBe(true);
    expect(isUnavailable(apiError(500))).toBe(false);
    expect(isUnavailable(null)).toBe(false);
  });

  it('derives the list state', () => {
    expect(toListState({ isError: true, isSuccess: false })).toBe('error');
    expect(toListState({ isError: false, isSuccess: true })).toBe('loaded');
    expect(toListState({ isError: false, isSuccess: false })).toBe('loading');
  });

  it('names people with their nickname and falls back to the id', () => {
    expect(personName({ id: 1, firstName: 'Bo', nickname: 'Beer', lastName: 'Buyer' })).toBe(
      'Bo "Beer" Buyer',
    );
    expect(personName({ id: 9 })).toBe('#9');
  });

  it('formats dates in the chosen language', () => {
    expect(formatPosDateTime('2026-12-21T12:00:00.000Z', 'nl')).toContain('dec');
  });
});
