import { queryOptions, useQuery } from '@tanstack/react-query';
import {
  getSingleTransactionOptions,
  getSingleTransferOptions,
  getUsersFinancialMutationsOptions,
} from '../generated/@tanstack/react-query.gen';
import type { TransactionResponse, TransferResponse } from '../generated/types.gen';
import { ApiError } from '../http';

export interface LedgerPageParams {
  page: number;
  fromDate?: string;
  tillDate?: string;
}

export const LEDGER_PAGE_SIZE = 20;
export const RECENT_ACTIVITY_SIZE = 5;

export function useRecentActivity(id: number, enabled = true) {
  return useQuery({
    ...getUsersFinancialMutationsOptions({ path: { id }, query: { take: RECENT_ACTIVITY_SIZE, skip: 0 } }),
    enabled,
    staleTime: 0,
    retry: false,
  });
}

export function ledgerPageOptions(id: number, { page, fromDate, tillDate }: LedgerPageParams) {
  return {
    ...getUsersFinancialMutationsOptions({
      path: { id },
      query: { take: LEDGER_PAGE_SIZE, skip: (page - 1) * LEDGER_PAGE_SIZE, fromDate, tillDate },
    }),
    staleTime: 0,
    retry: false,
  };
}

export function useLedgerPage(id: number, params: LedgerPageParams, enabled = true) {
  return useQuery({ ...ledgerPageOptions(id, params), enabled });
}

type Detail<T> = T | 'notFound';

async function orNotFound<T>(load: () => Promise<T>): Promise<Detail<T>> {
  try {
    return await load();
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
      return 'notFound';
    }
    throw error;
  }
}

export function transferDetailOptions(id: number | undefined, accountId: number) {
  const generated = getSingleTransferOptions({ path: { id: id ?? 0 } });
  return queryOptions<TransferResponse | 'notFound', Error, TransferResponse | 'notFound', typeof generated.queryKey>({
    queryKey: generated.queryKey,
    queryFn: (context) =>
      orNotFound(async () => (await generated.queryFn!(context)) as TransferResponse),
    select: (data) => (data !== 'notFound' && data.from?.id !== accountId && data.to?.id !== accountId ? 'notFound' : data),
    enabled: id !== undefined,
    staleTime: 0,
    retry: false,
  });
}

function involvesAccount(transaction: TransactionResponse, accountId: number): boolean {
  return (
    transaction.from?.id === accountId ||
    transaction.subTransactions?.some((sub) => sub.to?.id === accountId) === true
  );
}

export function transactionDetailOptions(id: number | undefined, accountId: number) {
  const generated = getSingleTransactionOptions({ path: { id: id ?? 0 } });
  return queryOptions<TransactionResponse | 'notFound', Error, TransactionResponse | 'notFound', typeof generated.queryKey>({
    queryKey: generated.queryKey,
    queryFn: (context) =>
      orNotFound(async () => (await generated.queryFn!(context)) as TransactionResponse),
    select: (data) => (data !== 'notFound' && !involvesAccount(data, accountId) ? 'notFound' : data),
    enabled: id !== undefined,
    staleTime: 0,
    retry: false,
  });
}

export function useTransferDetail(id: number | undefined, accountId: number) {
  return useQuery(transferDetailOptions(id, accountId));
}

export function useTransactionDetail(id: number | undefined, accountId: number) {
  return useQuery(transactionDetailOptions(id, accountId));
}
