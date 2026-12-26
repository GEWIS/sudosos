import { describe, expect, it } from 'vitest';
import { orderDetailActions } from './detail-actions.pure';

describe('orderDetailActions', () => {
  it('goes from safe to destructive and keeps the given order within a tone', () => {
    const ordered = orderDetailActions([
      { id: 'delete', tone: 'destructive' },
      { id: 'rename', tone: 'other' },
      { id: 'approve', tone: 'primary' },
      { id: 'edit', tone: 'other' },
      { id: 'pdf', tone: 'safe' },
    ]);
    expect(ordered.map(({ id }) => id)).toEqual(['pdf', 'approve', 'rename', 'edit', 'delete']);
  });
});
