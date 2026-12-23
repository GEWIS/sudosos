import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  createSellerPayoutMutation,
  deleteSellerPayoutMutation,
  getAllBalanceOptions,
  getAllSellerPayoutsOptions,
  getSellerPayoutReportOptions,
  getSellerPayoutReportPdfsOptions,
  getSingleSellerPayoutOptions,
  previewSellerPayoutOptions,
  updateSellerPayoutMutation,
} from '../generated/@tanstack/react-query.gen';
import {
  downloadSellerPayoutReportPdf,
  downloadSellerPayoutReportPdfVersion,
} from '../generated/sdk.gen';
import type {
  BalanceResponse,
  LinkedSalesResponse,
  PdfVersionResponse,
  ReportResponse,
  SalesDayResponse,
  SellerPayoutErrorResponse,
  SellerPayoutPreviewResponse,
  SellerPayoutReportResponse,
  SellerPayoutResponse,
} from '../generated/types.gen';
import { ApiError } from '../http';

export type SellerPayoutErrorCode = SellerPayoutErrorResponse['code'];

export const SELLER_PAYOUTS_PAGE_SIZE = 20;

export interface SellerPayoutsListParams {
  page: number;
  pageSize?: number;
  requestedById?: number;
  fromDate?: string;
  tillDate?: string;
  reference?: string;
  reversed?: boolean;
}

export interface SellerPayoutPreviewParams {
  requestedById: number;
  startDate: string;
  endDate: string;
}

export interface DownloadSellerPayoutPdfVersionVariables {
  id: number;
  pdfId: number;
}

export interface DownloadedSellerPayoutPdf {
  blob: Blob;
  filename: string;
}

const SELLER_PAYOUT_AFFECTED_QUERY_IDS = [
  'getAllSellerPayouts',
  'getSingleSellerPayout',
  'getSellerPayoutReport',
  'getSellerPayoutReportPdfs',
  'previewSellerPayout',
  'getBalanceId',
  'getBalances',
  'getAllBalance',
  'calculateTotalBalances',
  'getUsersFinancialMutations',
  'getAllTransfers',
  'getSingleTransfer',
  'getUsersTransfers',
  'getTransferSummary',
  'getTransferAggregate',
] as const;

const SELLER_PAYOUT_CONFLICT_REFRESH_QUERY_IDS = [
  'getAllSellerPayouts',
  'getSingleSellerPayout',
  'getSellerPayoutReport',
  'getSellerPayoutReportPdfs',
  'previewSellerPayout',
  'getBalanceId',
  'getAllBalance',
] as const;

function invalidateIds(client: QueryClient, ids: readonly string[]) {
  return Promise.all(ids.map((id) => client.invalidateQueries({ queryKey: [{ _id: id }] })));
}

function isConflictRefreshError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

export function sellerPayoutsListOptions(params: SellerPayoutsListParams) {
  const pageSize = params.pageSize ?? SELLER_PAYOUTS_PAGE_SIZE;
  return {
    ...getAllSellerPayoutsOptions({
      query: {
        take: pageSize,
        skip: (params.page - 1) * pageSize,
        requestedById: params.requestedById,
        fromDate: params.fromDate,
        tillDate: params.tillDate,
        reference: params.reference,
        reversed: params.reversed,
      },
    }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  };
}

export function useSellerPayoutsList(params: SellerPayoutsListParams, enabled = true) {
  return useQuery({ ...sellerPayoutsListOptions(params), enabled });
}

export function sellerPayoutDetailOptions(id: number) {
  return {
    ...getSingleSellerPayoutOptions({ path: { id } }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  };
}

export function useSellerPayout(id: number, enabled = true) {
  return useQuery({ ...sellerPayoutDetailOptions(id), enabled });
}

export function sellerPayoutReportOptions(id: number) {
  return {
    ...getSellerPayoutReportOptions({ path: { id } }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  };
}

export function useSellerPayoutReport(id: number, enabled = true) {
  return useQuery({ ...sellerPayoutReportOptions(id), enabled });
}

export function sellerPayoutPdfVersionsOptions(id: number) {
  return {
    ...getSellerPayoutReportPdfsOptions({ path: { id } }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  };
}

export function useSellerPayoutPdfVersions(id: number, enabled = true) {
  return useQuery({ ...sellerPayoutPdfVersionsOptions(id), enabled });
}

export function sellerPayoutPreviewOptions(params: SellerPayoutPreviewParams) {
  return {
    ...previewSellerPayoutOptions({
      query: {
        requestedById: params.requestedById,
        startDate: params.startDate,
        endDate: params.endDate,
      },
    }),
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  };
}

export function useSellerPayoutPreview(params: SellerPayoutPreviewParams, enabled = true) {
  return useQuery({ ...sellerPayoutPreviewOptions(params), enabled });
}

export function organBalancesToSettleOptions() {
  return {
    ...getAllBalanceOptions({
      query: {
        userTypes: ['ORGAN'],
        minBalance: 1,
        includeDeleted: false,
        orderBy: 'amount',
        orderDirection: 'DESC',
        take: 100,
        skip: 0,
      },
    }),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  };
}

export function useOrganBalancesToSettle(enabled = true) {
  return useQuery({ ...organBalancesToSettleOptions(), enabled });
}

export const createSellerPayoutOptions = (client: QueryClient) => ({
  ...createSellerPayoutMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateIds(client, SELLER_PAYOUT_AFFECTED_QUERY_IDS),
});

export function useCreateSellerPayout() {
  return useMutation(createSellerPayoutOptions(useQueryClient()));
}

export const updateSellerPayoutOptions = (client: QueryClient, id: number) => ({
  ...updateSellerPayoutMutation({ path: { id } }),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateIds(client, SELLER_PAYOUT_AFFECTED_QUERY_IDS),
  onError: (error: unknown) => {
    if (isConflictRefreshError(error)) {
      return invalidateIds(client, SELLER_PAYOUT_CONFLICT_REFRESH_QUERY_IDS);
    }
    return undefined;
  },
});

export function useUpdateSellerPayout(id: number) {
  return useMutation(updateSellerPayoutOptions(useQueryClient(), id));
}

export const deleteSellerPayoutOptions = (client: QueryClient, id: number) => ({
  ...deleteSellerPayoutMutation({ path: { id } }),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateIds(client, SELLER_PAYOUT_AFFECTED_QUERY_IDS),
  onError: (error: unknown) => {
    if (isConflictRefreshError(error)) {
      return invalidateIds(client, SELLER_PAYOUT_CONFLICT_REFRESH_QUERY_IDS);
    }
    return undefined;
  },
});

export function useDeleteSellerPayout(id: number) {
  return useMutation(deleteSellerPayoutOptions(useQueryClient(), id));
}

export const downloadSellerPayoutPdfVersionOptions = () => ({
  mutationFn: async ({
    id,
    pdfId,
  }: DownloadSellerPayoutPdfVersionVariables): Promise<DownloadedSellerPayoutPdf> => {
    const { data } = await downloadSellerPayoutReportPdfVersion({
      path: { id, pdfId },
      parseAs: 'blob',
      throwOnError: true,
    });
    return {
      blob: data as unknown as Blob,
      filename: `seller-payout-${id}-${pdfId}.pdf`,
    };
  },
  retry: false,
  networkMode: 'always' as const,
});

export function useDownloadSellerPayoutPdfVersion() {
  return useMutation(downloadSellerPayoutPdfVersionOptions());
}

export const downloadCurrentSellerPayoutPdfOptions = (client: QueryClient) => ({
  mutationFn: async (id: number): Promise<DownloadedSellerPayoutPdf> => {
    const { data } = await downloadSellerPayoutReportPdf({
      path: { id },
      parseAs: 'blob',
      throwOnError: true,
    });
    return {
      blob: data as unknown as Blob,
      filename: `seller-payout-${id}.pdf`,
    };
  },
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => invalidateIds(client, ['getSellerPayoutReportPdfs']),
});

export function useDownloadCurrentSellerPayoutPdf() {
  return useMutation(downloadCurrentSellerPayoutPdfOptions(useQueryClient()));
}

export type {
  BalanceResponse,
  LinkedSalesResponse,
  PdfVersionResponse,
  ReportResponse,
  SalesDayResponse,
  SellerPayoutPreviewResponse,
  SellerPayoutReportResponse,
  SellerPayoutResponse,
};
