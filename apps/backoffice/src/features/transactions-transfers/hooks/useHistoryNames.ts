import { useProductRevisions, useSession, useUsersById, type AuditLogEntryResponse } from '@sudosos/api';
import { userFullName } from '../../../lib/format.pure';
import { historyReferences, productKey, type HistoryNames } from './history.pure';

export function useHistoryNames(
  entries: readonly AuditLogEntryResponse[],
  known: HistoryNames,
): { names: HistoryNames; isLoading: boolean } {
  const { can } = useSession();
  const references = historyReferences(entries);
  const users = useUsersById(
    references.userIds.filter((id) => !known.users.has(id)),
    ['id', 'firstName', 'lastName'].every((attribute) => can('get', 'all', 'User', attribute)),
  );
  const products = useProductRevisions(
    references.products.filter((product) => !known.products.has(productKey(product))),
    can('get', 'all', 'Product', '*'),
  );
  return {
    names: {
      users: new Map([...known.users, ...users.records.map((user) => [user.id, userFullName(user)] as const)]),
      products: new Map([
        ...known.products,
        ...products.records.map((product) => [productKey(product), product.name] as const),
      ]),
      pointsOfSale: known.pointsOfSale,
    },
    isLoading: users.isLoading || products.isLoading,
  };
}
