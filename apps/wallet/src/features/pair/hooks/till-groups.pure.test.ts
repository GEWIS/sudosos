import { describe, expect, it } from 'vitest';
import { groupTillsByOwner, preselectedTillId, type PairableTill } from './till-groups.pure';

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
