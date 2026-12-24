import type { PointOfSaleResponse } from '@sudosos/api';

export type PairableTill = Pick<PointOfSaleResponse, 'id' | 'name' | 'useAuthentication'> & {
  owner: Pick<PointOfSaleResponse['owner'], 'id' | 'firstName'>;
};

export interface TillGroup {
  ownerId: number;
  ownerName: string;
  tills: PairableTill[];
}

export const TILL_SEARCH_THRESHOLD = 6;

const byName = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

export function filterTills(tills: readonly PairableTill[], query: string): PairableTill[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [...tills];
  return tills.filter(
    (till) =>
      till.name.toLocaleLowerCase().includes(needle) ||
      till.owner.firstName.toLocaleLowerCase().includes(needle),
  );
}

export function groupTillsByOwner(tills: readonly PairableTill[]): TillGroup[] {
  const groups = new Map<number, TillGroup>();
  for (const till of tills) {
    const group = groups.get(till.owner.id);
    if (group) group.tills.push(till);
    else groups.set(till.owner.id, { ownerId: till.owner.id, ownerName: till.owner.firstName, tills: [till] });
  }
  return [...groups.values()]
    .map((group) => ({ ...group, tills: group.tills.sort((a, b) => byName(a.name, b.name)) }))
    .sort((a, b) => byName(a.ownerName, b.ownerName));
}

export function preselectedTillId(tills: readonly PairableTill[]): string {
  const [only, ...others] = tills;
  return only && others.length === 0 ? String(only.id) : '';
}
