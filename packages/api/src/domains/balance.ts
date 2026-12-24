import { useQuery } from '@tanstack/react-query';
import { getBalanceIdOptions, getBalancesOptions } from '../generated/@tanstack/react-query.gen';

export function useBalance({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ ...getBalancesOptions(), staleTime: 0, retry: false, enabled });
}

export function userBalanceOptions(id: number) {
  return {
    ...getBalanceIdOptions({ path: { id } }),
    staleTime: 0,
    retry: false,
  };
}

export function useUserBalance(id: number, enabled = true) {
  return useQuery({ ...userBalanceOptions(id), enabled });
}
