import type { DataTableSort } from '@sudosos/ui';

export type SortValue = string | number | null | undefined;

export interface SortableColumn<TRow> {
  id: string;
  sortValue?: (row: TRow) => SortValue;
  firstSort?: DataTableSort['direction'];
}

export function resolveSort<TRow>(
  param: string | undefined,
  columns: readonly SortableColumn<TRow>[],
  fallback: string,
): DataTableSort {
  const wanted = param?.replace(/^-/, '');
  const known = columns.some(({ id, sortValue }) => sortValue !== undefined && id === wanted);
  const chosen = known ? param! : fallback;
  return chosen.startsWith('-')
    ? { id: chosen.slice(1), direction: 'desc' }
    : { id: chosen, direction: 'asc' };
}

export function nextSortParam<TRow>(
  current: DataTableSort,
  columnId: string,
  columns: readonly SortableColumn<TRow>[],
): string {
  const direction =
    current.id === columnId
      ? current.direction === 'asc'
        ? 'desc'
        : 'asc'
      : (columns.find(({ id }) => id === columnId)?.firstSort ?? 'asc');
  return direction === 'desc' ? `-${columnId}` : columnId;
}

export function sortRows<TRow>(
  rows: readonly TRow[],
  columns: readonly SortableColumn<TRow>[],
  sort: DataTableSort,
  language: string,
): TRow[] {
  const sortValue = columns.find(({ id }) => id === sort.id)?.sortValue;
  if (!sortValue) return [...rows];
  const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' });
  const sign = sort.direction === 'asc' ? 1 : -1;
  return rows
    .map((row) => ({ row, value: sortValue(row) ?? null }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) {
        return Number(a.value === null) - Number(b.value === null);
      }
      if (typeof a.value === 'number' && typeof b.value === 'number') {
        return sign * (a.value - b.value);
      }
      return sign * collator.compare(String(a.value), String(b.value));
    })
    .map(({ row }) => row);
}

export function pageRows<TRow>(
  rows: readonly TRow[],
  page: number,
  pageSize: number,
): { rows: readonly TRow[]; page: number; totalPages: number } {
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const shown = Math.min(page, totalPages);
  return { rows: rows.slice((shown - 1) * pageSize, shown * pageSize), page: shown, totalPages };
}

function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export function matchesName(name: string, typed: string): boolean {
  const folded = foldText(name);
  return foldText(typed)
    .split(/\s+/)
    .every((term) => folded.includes(term));
}
