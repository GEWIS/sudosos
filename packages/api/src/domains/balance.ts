import { useQuery } from '@tanstack/react-query';
import { getBalancesOptions } from '../generated/@tanstack/react-query.gen';

export function useBalance() {
  return useQuery({ ...getBalancesOptions(), staleTime: 0, retry: false });
}
