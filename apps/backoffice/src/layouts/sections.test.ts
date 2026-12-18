import { Banknote, Users } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import type { BackofficeSection, SectionSession } from '../sections';
import { backofficeAccess, groupByDomain, sectionAt, visibleSections } from './sections.pure';

const overview: BackofficeSection = {
  id: 'financial-overview',
  domain: 'ledger',
  to: '/financial-overview',
  labelKey: 'x.overview',
  icon: Banknote,
  isVisible: ({ can }) => can('get', 'all', 'Balance', '*'),
};
const users: BackofficeSection = {
  id: 'users',
  domain: 'people',
  to: '/users',
  labelKey: 'x.users',
  icon: Users,
  isVisible: ({ can }) => can('get', 'all', 'User', '*'),
};

function sessionWith(grants: string[]): SectionSession {
  return {
    user: { id: 1, type: 'MEMBER' },
    can: (action, relation, resource) => grants.includes(`${action}:${String(relation)}:${resource}`),
  };
}

describe('visibleSections and groupByDomain', () => {
  it('keeps only sections whose own check passes, grouped in domain order', () => {
    const treasurer = sessionWith(['get:all:Balance', 'get:all:User']);
    expect(groupByDomain(visibleSections([overview, users], treasurer)).map((g) => g.domain)).toEqual([
      'people',
      'ledger',
    ]);

    const committee = sessionWith(['get:all:User']);
    expect(visibleSections([overview, users], committee)).toEqual([users]);

    expect(visibleSections([overview, users], sessionWith([]))).toEqual([]);
    expect(groupByDomain([])).toEqual([]);
  });
});

describe('sectionAt', () => {
  it('matches a section path and its children only', () => {
    expect(sectionAt('/users', [overview, users])).toBe(users);
    expect(sectionAt('/users/12', [overview, users])).toBe(users);
    expect(sectionAt('/usersx', [overview, users])).toBeUndefined();
    expect(sectionAt('/', [overview, users])).toBeUndefined();
  });
});

describe('backofficeAccess', () => {
  const ready = {
    backofficeSession: true,
    maintenanceBlocks: false,
    maintenancePending: false,
    hydrated: true,
    hydrationFailed: false,
    registered: 2,
    visible: 1,
  };

  it('grants access when at least one section is visible', () => {
    expect(backofficeAccess(ready)).toBe('granted');
  });

  it('says no access only once the session is hydrated and no section is visible', () => {
    expect(backofficeAccess({ ...ready, visible: 0 })).toBe('no-access');
    expect(backofficeAccess({ ...ready, visible: 0, hydrated: false })).toBe('checking');
  });

  it('shows the access-unknown state after failed hydration, but not while maintenance is still being checked', () => {
    const failed = { ...ready, hydrated: false, hydrationFailed: true, visible: 0 };
    expect(backofficeAccess(failed)).toBe('unknown');
    expect(backofficeAccess({ ...failed, maintenancePending: true })).toBe('checking');
  });

  it('puts maintenance before access, and refuses tills before anything else', () => {
    expect(backofficeAccess({ ...ready, maintenanceBlocks: true, hydrated: false })).toBe('maintenance');
    expect(backofficeAccess({ ...ready, backofficeSession: false, maintenanceBlocks: true })).toBe('refused');
  });

  it('shows "no sections yet" to every hydrated session while none is registered', () => {
    expect(backofficeAccess({ ...ready, registered: 0, visible: 0 })).toBe('no-sections-yet');
  });
});
