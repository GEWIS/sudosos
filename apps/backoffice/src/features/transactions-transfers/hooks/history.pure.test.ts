import { describe, expect, it } from 'vitest';
import { historyLines, historyReferences } from './history.pure';

const row = (productId: number, amount: number, toId = 10, revision = 1) => ({ toId, productId, revision, amount });

function quantities(before: unknown[], after: unknown[]) {
  return historyLines({ rows: { before, after } }).map((line) =>
    line.kind === 'product' ? [line.sellerId, line.product.id, line.product.revision, line.before, line.after] : line,
  );
}

describe('historyLines', () => {
  it('lists changed, removed and added products and skips unchanged ones', () => {
    expect(quantities([row(1, 5), row(2, 4), row(3, 1)], [row(1, 2), row(2, 4), row(4, 6)])).toEqual([
      [10, 1, 1, 5, 2],
      [10, 3, 1, 1, 0],
      [10, 4, 1, 0, 6],
    ]);
  });

  it('adds up a product that is on several rows', () => {
    expect(quantities([row(1, 1), row(1, 2)], [row(1, 3)])).toEqual([]);
    expect(quantities([row(1, 1), row(1, 2)], [row(1, 4)])).toEqual([[10, 1, 1, 3, 4]]);
  });

  it('keeps revisions of a product apart', () => {
    expect(quantities([row(1, 1, 10, 1)], [row(1, 1, 10, 2)])).toEqual([
      [10, 1, 1, 1, 0],
      [10, 1, 2, 0, 1],
    ]);
  });

  it('names the seller only when two sellers have the same product', () => {
    const lines = historyLines({ rows: { before: [row(1, 2, 10), row(2, 1, 10)], after: [row(1, 2, 11)] } });
    expect(lines.map((line) => line.kind === 'product' && [line.sellerId, line.product.id, line.showSeller])).toEqual([
      [10, 1, true],
      [10, 2, false],
      [11, 1, true],
    ]);
  });

  it('keeps a cleared field in a change but drops empty fields of a snapshot', () => {
    expect(historyLines({ description: { before: 'Refund', after: null } })).toHaveLength(1);
    expect(historyLines({ description: '', vatId: null, fromId: 1 })).toEqual([
      { kind: 'field', field: 'fromId', before: undefined, after: 1, changed: false },
    ]);
    expect(historyLines(undefined)).toEqual([]);
  });
});

describe('historyReferences', () => {
  it('collects each shown user and product once', () => {
    const entry = {
      id: 1,
      actorName: 'Treasurer',
      action: 'transaction.update' as const,
      entityType: 'Transaction' as const,
      changes: {
        fromId: { before: 1, after: 2 },
        rows: { before: [row(1, 5), row(2, 4)], after: [row(1, 2), row(2, 4)] },
      },
    };
    expect(historyReferences([entry, { ...entry, id: 2 }])).toEqual({
      userIds: [1, 2],
      products: [{ id: 1, revision: 1 }],
    });
  });
});
