import type { AuditLogEntryResponse } from '@sudosos/api';

export interface ProductRevisionRef {
  id: number;
  revision: number;
}

export interface HistoryNames {
  users: ReadonlyMap<number, string>;
  products: ReadonlyMap<string, string>;
  pointsOfSale: ReadonlyMap<number, string>;
}

export interface FieldLine {
  kind: 'field';
  field: string;
  before?: unknown;
  after: unknown;
  changed: boolean;
}

export interface ProductLine {
  kind: 'product';
  product: ProductRevisionRef;
  sellerId: number;
  showSeller: boolean;
  before: number;
  after: number;
  changed: boolean;
}

export type HistoryLine = FieldLine | ProductLine;

interface AuditedRow {
  toId: number;
  productId: number;
  revision: number;
  amount: number;
}

export function isUserField(field: string): boolean {
  return field === 'fromId' || field === 'toId' || field === 'createdById';
}

export function productKey({ id, revision }: ProductRevisionRef): string {
  return `${id}:${revision}`;
}

export function moneyCents(value: unknown): number | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  if (!('amount' in value) || !('currency' in value)) return undefined;
  return typeof value.amount === 'number' ? value.amount : undefined;
}

function isFieldChange(value: unknown): value is { before: unknown; after: unknown } {
  return typeof value === 'object' && value !== null && 'before' in value && 'after' in value;
}

function rowsOf(value: unknown): readonly AuditedRow[] {
  return Array.isArray(value) ? (value as AuditedRow[]) : [];
}

function productLines(before: unknown, after: unknown, changed: boolean): ProductLine[] {
  const lines = new Map<string, ProductLine>();
  const add = (row: AuditedRow, side: 'before' | 'after') => {
    const product = { id: row.productId, revision: row.revision };
    const key = `${row.toId}:${productKey(product)}`;
    const line = lines.get(key) ?? {
      kind: 'product',
      product,
      sellerId: row.toId,
      showSeller: false,
      before: 0,
      after: 0,
      changed,
    };
    line[side] += row.amount;
    lines.set(key, line);
  };
  rowsOf(before).forEach((row) => add(row, 'before'));
  rowsOf(after).forEach((row) => add(row, 'after'));

  const visible = [...lines.values()].filter((line) => line.before !== line.after);
  return visible.map((line) => ({
    ...line,
    showSeller: visible.some(
      (other) => other.sellerId !== line.sellerId && productKey(other.product) === productKey(line.product),
    ),
  }));
}

export function historyLines(changes: AuditLogEntryResponse['changes']): HistoryLine[] {
  return Object.entries(changes ?? {}).flatMap(([field, value]): HistoryLine[] => {
    const changed = isFieldChange(value);
    const before = changed ? value.before : undefined;
    const after = changed ? value.after : value;
    if (field === 'rows') return productLines(before, after, changed);
    if (!changed && (after === null || after === '')) return [];
    return [{ kind: 'field', field, before, after, changed }];
  });
}

export function historyReferences(entries: readonly AuditLogEntryResponse[]): {
  userIds: number[];
  products: ProductRevisionRef[];
} {
  const userIds = new Set<number>();
  const products = new Map<string, ProductRevisionRef>();
  for (const line of entries.flatMap((entry) => historyLines(entry.changes))) {
    if (line.kind === 'product') {
      products.set(productKey(line.product), line.product);
      if (line.showSeller) userIds.add(line.sellerId);
    } else if (isUserField(line.field)) {
      for (const id of [line.before, line.after]) {
        if (typeof id === 'number') userIds.add(id);
      }
    }
  }
  return { userIds: [...userIds], products: [...products.values()] };
}
