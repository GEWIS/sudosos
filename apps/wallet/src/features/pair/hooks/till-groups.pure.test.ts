import { describe, expect, it } from 'vitest';
import { preselectedTillId, type PairableTill } from './till-groups.pure';

const till = (id: number, name: string, ownerId: number, firstName: string): PairableTill => ({
  id,
  name,
  useAuthentication: true,
  owner: { id: ownerId, firstName },
});

describe('preselectedTillId', () => {
  it('chooses a till only when there is exactly one', () => {
    expect(preselectedTillId([])).toBe('');
    expect(preselectedTillId([till(7, 'A', 1, 'BAC')])).toBe('7');
    expect(preselectedTillId([till(7, 'A', 1, 'BAC'), till(8, 'B', 1, 'BAC')])).toBe('');
  });
});
