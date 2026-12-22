export const FETCH_ALL_PAGE_SIZE = 500;

interface PaginatedPage<TRecord> {
  records: readonly TRecord[];
  _pagination: { count: number };
}

export async function fetchAllPages<TRecord>(
  fetchPage: (take: number, skip: number) => Promise<PaginatedPage<TRecord>>,
): Promise<TRecord[]> {
  const records: TRecord[] = [];
  let skip = 0;
  let total = Infinity;
  while (skip < total) {
    const page = await fetchPage(FETCH_ALL_PAGE_SIZE, skip);
    records.push(...page.records);
    total = page._pagination.count;
    if (page.records.length === 0) break;
    skip += page.records.length;
  }
  return records;
}
