import { can, type PermissionEntry } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { availableDebtTabs, canStartFineRound } from './access.pure';
import { parseDebtSearch, resolveDebtSearch, toDebtSearchParams } from './search.pure';

function checker(...grants: string[]) {
  const permissions: PermissionEntry[] = grants.map((grant) => {
    const [action, resource] = grant.split(':') as [PermissionEntry['action'], string];
    return { action, relation: 'all', resource, attributes: ['*'] };
  });
  return (...args: Parameters<typeof can> extends [unknown, ...infer Rest] ? Rest : never) =>
    can(permissions, ...args);
}

describe('debt search params', () => {
  it('survives a round trip for every tab', () => {
    for (const params of [
      {
        tab: 'debtors',
        type: 'MEMBER',
        hasFine: 'true',
        hideSmall: 'true',
        name: 'anna',
        sort: 'name',
        page: '2',
        pageSize: '5',
      },
      { tab: 'rounds', sort: 'total', page: '3' },
      { tab: 'reports', sort: '-total', page: '2' },
      { tab: 'inactive', sort: 'name', page: '2' },
      { tab: 'history', name: 'anna', from: '2026-01-01', till: '2026-02-01' },
      { tab: 'handed-out', name: 'anna', sort: '-amount' },
    ]) {
      expect(toDebtSearchParams(parseDebtSearch(params))).toEqual(params);
    }
  });

  it('drops filters of another tab, defaults and invalid values', () => {
    expect(
      toDebtSearchParams(
        parseDebtSearch({
          tab: 'rounds',
          from: '2026-01-01',
          name: 'anna',
          page: '1',
        }),
      ),
    ).toEqual({ tab: 'rounds' });
    expect(
      toDebtSearchParams(
        parseDebtSearch({
          tab: 'x',
          type: 'ORGAN',
          pageSize: '7',
          page: '-1',
          from: '2026-02-30',
          sort: '--x',
        }),
      ),
    ).toEqual({});
  });

  it('keeps filters of a link without a tab', () => {
    expect(toDebtSearchParams(parseDebtSearch({ hasFine: 'true' }))).toEqual({ hasFine: 'true' });
  });

  it('falls back to the first tab the user may read', () => {
    const tabs = availableDebtTabs('debt-and-fines', checker('get:Fine'));
    expect(resolveDebtSearch({ tab: 'debtors' }, tabs).tab).toBe('rounds');
    expect(resolveDebtSearch({ tab: 'inactive' }, tabs).tab).toBe('rounds');
    expect(resolveDebtSearch({}, []).tab).toBeUndefined();
  });
});

describe('debt access', () => {
  it('opens each tab on its own read grant', () => {
    const balances = checker('get:Balance');
    expect(availableDebtTabs('debt-and-fines', balances)).toEqual(['debtors']);
    expect(availableDebtTabs('write-offs', balances)).toEqual([]);
    expect(availableDebtTabs('write-offs', checker('get:WriteOff'))).toEqual(['history']);
    expect(availableDebtTabs('write-offs', checker('get:WriteOff', 'get:Balance'))).toEqual([
      'inactive',
      'history',
    ]);
    expect(
      availableDebtTabs('debt-and-fines', checker('create:Fine', 'notify:Fine')),
    ).toEqual([]);
  });

  it('needs both create and notify to start a round', () => {
    expect(canStartFineRound(checker('get:Fine', 'notify:Fine'))).toBe(false);
    expect(canStartFineRound(checker('get:Fine', 'create:Fine', 'notify:Fine'))).toBe(true);
  });
});
