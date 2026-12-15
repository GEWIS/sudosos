import { useQuery } from '@tanstack/react-query';
import { getUsersFinancialMutationsOptions } from '../generated/@tanstack/react-query.gen';

export function useRecentActivity(id: number, enabled = true) {
  return useQuery({
    ...getUsersFinancialMutationsOptions({ path: { id }, query: { take: 5, skip: 0 } }),
    enabled,
    staleTime: 0,
    retry: false,
  });
}
