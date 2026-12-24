import { describe, expect, it } from 'vitest';
import { filterTills, groupTillsByOwner, preselectedTillId, type PairableTill } from './till-groups.pure';

const till = (id: number, name: string, ownerId: number, firstName: string): PairableTill => ({
  id,
  name,
  useAuthentication: true,
  owner: { id: ownerId, firstName },
});

describe('groupTillsByOwner', () => {
  it('sorts owners and their tills by name, ignoring case and counting numbers', () => {
    const groups = groupTillsByOwner([
      till(1, 'Bar 10', 20, 'gepwnage'),
      till(2, 'Terrace', 10, 'BAC'),
      till(3, 'bar 2', 20, 'gepwnage'),
      till(4, 'Borrel', 10, 'BAC'),
    ]);
    expect(groups.map(({ ownerName, tills }) => [ownerName, tills.map(({ name }) => name)])).toEqual([
      ['BAC', ['Borrel', 'Terrace']],
      ['gepwnage', ['bar 2', 'Bar 10']],
    ]);
  });

  it('keeps two owners with the same name apart', () => {
    expect(groupTillsByOwner([till(1, 'A', 10, 'Bar'), till(2, 'B', 11, 'Bar')])).toHaveLength(2);
  });
});

describe('preselectedTillId', () => {
  it('chooses a till only when there is exactly one', () => {
    expect(preselectedTillId([])).toBe('');
    expect(preselectedTillId([till(7, 'A', 1, 'BAC')])).toBe('7');
    expect(preselectedTillId([till(7, 'A', 1, 'BAC'), till(8, 'B', 1, 'BAC')])).toBe('');
  });
});

describe('filterTills', () => {
  const tills = [
    till(1, 'Borrel', 10, 'Borrelcommissie'),
    till(2, 'GEWIS Kiosk', 11, 'GEWIS'),
    till(3, 'Terrace', 12, 'Activiteitencommissie'),
  ];

  it('returns all tills for a blank query', () => {
    expect(filterTills(tills, '   ')).toEqual(tills);
  });

  it('matches till names and owner names without case sensitivity', () => {
    expect(filterTills(tills, 'kiosk').map(({ id }) => id)).toEqual([2]);
    expect(filterTills(tills, 'ACTIVITEITEN').map(({ id }) => id)).toEqual([3]);
    expect(filterTills(tills, 'borrel').map(({ id }) => id)).toEqual([1]);
    expect(filterTills(tills, 'nope')).toEqual([]);
  });
});
