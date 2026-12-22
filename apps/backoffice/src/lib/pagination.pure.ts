export type PaginationItem = number | 'ellipsis';

export function buildPaginationItems(
  currentPage: number,
  totalPages: number,
): readonly PaginationItem[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const safeCurrent = Math.min(Math.max(1, currentPage), totalPages);
  const items: PaginationItem[] = [1];
  const left = Math.max(2, safeCurrent - 1);
  const right = Math.min(totalPages - 1, safeCurrent + 1);

  if (left > 2) items.push('ellipsis');
  for (let page = left; page <= right; page += 1) {
    items.push(page);
  }
  if (right < totalPages - 1) items.push('ellipsis');
  items.push(totalPages);
  return items;
}
