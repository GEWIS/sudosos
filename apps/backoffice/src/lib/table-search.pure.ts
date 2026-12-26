export const TABLE_PAGE_SIZES = [20, 50, 100] as const;
const ACCEPTED_PAGE_SIZES = [5, 10, ...TABLE_PAGE_SIZES] as const;
export type TablePageSize = (typeof ACCEPTED_PAGE_SIZES)[number];
export const DEFAULT_TABLE_PAGE_SIZE = 20 satisfies TablePageSize;

export function parseTablePageSize(value: unknown): TablePageSize {
  return ACCEPTED_PAGE_SIZES.find((size) => size === Number(value)) ?? DEFAULT_TABLE_PAGE_SIZE;
}

export function offeredPageSizes(current: number): number[] {
  return [...new Set([...TABLE_PAGE_SIZES, current])].sort((left, right) => left - right);
}
