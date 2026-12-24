import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { fetchAllPages } from '../fetch-all-pages';
import {
  getActiveQueryKey,
  getAllBannersQueryKey,
  getAllOpenBannersQueryKey,
  getBannerQueryKey,
} from '../generated/@tanstack/react-query.gen';
import {
  create,
  delete_,
  getAllBanners,
  getAllOpenBanners,
  getBanner,
  update,
  updateImage,
} from '../generated/sdk.gen';
import type {
  BannerRequest,
  BannerResponse,
  GetAllBannersData,
  GetAllBannersResponse,
  PaginatedBannerResponse,
} from '../generated/types.gen';
import { ApiError, unwrap } from '../http';

export type BannerOrder = 'ASC' | 'DESC';

export interface BannerListParams {
  take?: number;
  skip?: number;
  active?: boolean;
  expired?: boolean;
  order?: BannerOrder;
}

export interface BannerFormBody {
  name: string;
  duration: number;
  active: boolean;
  startDate: string;
  endDate: string;
}

export function bannerImageUrl(image: string | null | undefined): string | null {
  return image && image.length > 0 ? `/static/banners/${encodeURIComponent(image)}` : null;
}

function compactListParams(params: BannerListParams): NonNullable<GetAllBannersData['query']> {
  const query: NonNullable<GetAllBannersData['query']> = {};
  if (params.take !== undefined) query.take = params.take;
  if (params.skip !== undefined) query.skip = params.skip;
  if (params.active !== undefined) query.active = params.active;
  if (params.expired !== undefined) query.expired = params.expired;
  if (params.order !== undefined) query.orderDirection = params.order;
  return query;
}

function listRequestData(params: BannerListParams): GetAllBannersData {
  const query = compactListParams(params);
  return Object.keys(query).length > 0 ? { url: '/banners', query } : { url: '/banners' };
}

export function bannersListOptions(params: BannerListParams = {}) {
  const request = listRequestData(params);
  return queryOptions<GetAllBannersResponse, ApiError>({
    queryKey: getAllBannersQueryKey(request),
    queryFn: ({ signal }) => unwrap(getAllBanners({ ...request, signal })),
  });
}

export function bannerDetailOptions(id: number | undefined) {
  const request = { path: { id: id ?? 0 } };
  return queryOptions<BannerResponse, ApiError>({
    queryKey: getBannerQueryKey(request),
    queryFn: ({ signal }) => {
      if (id === undefined) return Promise.reject(new ApiError(0, 'Missing banner id'));
      return unwrap(getBanner({ path: { id }, signal }));
    },
    enabled: id !== undefined,
  });
}

export function publicBannersOptions() {
  return queryOptions<BannerResponse[], ApiError>({
    queryKey: getAllOpenBannersQueryKey(),
    queryFn: ({ signal }) =>
      fetchAllPages((take, skip) => unwrap(getAllOpenBanners({ query: { take, skip }, signal }))),
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

export function usePublicBanners(enabled = true) {
  return useQuery({ ...publicBannersOptions(), enabled });
}

export function useBanners(params: BannerListParams = {}) {
  return useQuery(bannersListOptions(params));
}

export function useBanner(id: number | undefined) {
  return useQuery(bannerDetailOptions(id));
}

export function bannerInvalidationKeys(id?: number) {
  const keys: unknown[][] = [
    getAllBannersQueryKey(),
    getActiveQueryKey(),
    getAllOpenBannersQueryKey(),
  ];
  if (id !== undefined) keys.push(getBannerQueryKey({ path: { id } }));
  return keys;
}

export async function invalidateBannerQueries(client: QueryClient, id?: number): Promise<void> {
  await Promise.all(
    bannerInvalidationKeys(id).map((queryKey) =>
      client.invalidateQueries({ queryKey: queryKey as readonly unknown[] }),
    ),
  );
}

export async function createBanner(body: BannerRequest): Promise<BannerResponse> {
  return unwrap(create({ body }));
}

export async function updateBanner(id: number, body: BannerRequest): Promise<BannerResponse> {
  return unwrap(update({ path: { id }, body }));
}

export async function deleteBanner(id: number): Promise<void> {
  await unwrap(delete_({ path: { id } }));
}

export async function uploadBannerImage(id: number, file: Blob | File): Promise<void> {
  await unwrap(updateImage({ path: { id }, body: { file } }));
}

export function useCreateBanner() {
  const client = useQueryClient();
  return useMutation<BannerResponse, ApiError, BannerRequest>({
    mutationFn: createBanner,
    onSuccess: () => invalidateBannerQueries(client),
  });
}

export function useUpdateBanner() {
  const client = useQueryClient();
  return useMutation<BannerResponse, ApiError, { id: number; body: BannerRequest }>({
    mutationFn: ({ id, body }) => updateBanner(id, body),
    onSuccess: (_, { id }) => invalidateBannerQueries(client, id),
  });
}

export function useDeleteBanner() {
  const client = useQueryClient();
  return useMutation<void, ApiError, number>({
    mutationFn: deleteBanner,
    onSuccess: (_, id) => invalidateBannerQueries(client, id),
  });
}

export function useUploadBannerImage() {
  const client = useQueryClient();
  return useMutation<void, ApiError, { id: number; file: Blob | File }>({
    mutationFn: ({ id, file }) => uploadBannerImage(id, file),
    onSuccess: (_, { id }) => invalidateBannerQueries(client, id),
  });
}

export type { BannerRequest, BannerResponse, PaginatedBannerResponse };
