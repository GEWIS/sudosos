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
        tab: 'fines',
        type: 'MEMBER',
        hasFine: 'true',
        hideSmall: 'true',
        roundsPage: '3',
        roundsSort: 'total',
        reportsPage: '2',
        page: '2',
        pageSize: '5',
      },
      {
        tab: 'write-offs',
        name: 'anna',
        from: '2026-01-01',
        till: '2026-02-01',
        inactivePage: '2',
      },
      { tab: 'administrative-costs', name: 'anna', sort: '-amount', reportsSort: '-total' },
    ]) {
      expect(toDebtSearchParams(parseDebtSearch(params))).toEqual(params);
    }
  });

  it('drops filters of another tab, defaults and invalid values', () => {
    expect(
      toDebtSearchParams(
        parseDebtSearch({
          tab: 'fines',
          from: '2026-01-01',
          inactivePage: '2',
          page: '1',
        }),
      ),
    ).toEqual({ tab: 'fines' });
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
    const check = checker('get:InactiveAdministrativeCost');
    const search = resolveDebtSearch({ tab: 'fines' }, availableDebtTabs(check));
    expect(search.tab).toBe('administrative-costs');
    expect(resolveDebtSearch({}, []).tab).toBeUndefined();
  });
});

describe('debt access', () => {
  it('opens each tab on its own read grant', () => {
    expect(availableDebtTabs(checker('get:Balance'))).toEqual(['fines']);
    expect(availableDebtTabs(checker('get:WriteOff'))).toEqual(['write-offs']);
    expect(availableDebtTabs(checker('get:Fine'))).toEqual(['fines']);
    expect(availableDebtTabs(checker('create:Fine', 'notify:Fine'))).toEqual([]);
  });

  it('needs both create and notify to start a round', () => {
    expect(canStartFineRound(checker('get:Fine', 'notify:Fine'))).toBe(false);
    expect(canStartFineRound(checker('get:Fine', 'create:Fine', 'notify:Fine'))).toBe(true);
  });
});
