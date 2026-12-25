import { describe, expect, it } from 'vitest';
import { filterTills, groupTillsByOwner, type TillSummary } from './till-groups';

const till = (id: number, name: string, ownerId: number, firstName: string): TillSummary => ({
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
