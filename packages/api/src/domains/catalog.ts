import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  createContainerMutation,
  createProductCategoryMutation,
  createProductMutation,
  deleteContainerMutation,
  deleteProductCategoryMutation,
  deleteProductImageMutation,
  deleteProductMutation,
  getAllContainersOptions,
  getAllProductsOptions,
  getSingleContainerOptions,
  getSingleContainerQueryKey,
  getSingleProductCategoryQueryKey,
  getSingleProductOptions,
  getSingleProductQueryKey,
  updateProductCategoryMutation,
  updateProductImageMutation,
  updateProductMutation,
} from '../generated/@tanstack/react-query.gen';
import {
  getAllProductCategories,
  getAllUsers,
  getAllVatGroups,
  getSingleContainer,
  updateContainer,
} from '../generated/sdk.gen';
import type {
  ContainerWithProductsResponse,
  ProductCategoryResponse,
  UserResponse,
  VatGroupResponse,
} from '../generated/types.gen';

export const CATALOG_PAGE_SIZE = 20;
export const CATALOG_LOOKUP_PAGE_SIZE = 500;

export interface ProductsListParams {
  page: number;
  pageSize?: number;
  productName?: string;
  ownerId?: number;
  categoryId?: number;
  vatGroupId?: number;
  featured?: boolean;
  preferred?: boolean;
  priceList?: boolean;
  alcoholic?: boolean;
}

export interface ContainersListParams {
  page: number;
  pageSize?: number;
  containerName?: string;
  ownerId?: number;
  isPublic?: boolean;
}

const ALL_PRODUCTS_PREFIX = [{ _id: 'getAllProducts' }] as const;
const SINGLE_PRODUCT_PREFIX = [{ _id: 'getSingleProduct' }] as const;
const ALL_CONTAINERS_PREFIX = [{ _id: 'getAllContainers' }] as const;
const PUBLIC_CONTAINERS_PREFIX = [{ _id: 'getPublicContainers' }] as const;
const SINGLE_CONTAINER_PREFIX = [{ _id: 'getSingleContainer' }] as const;
const CONTAINER_PRODUCTS_PREFIX = [{ _id: 'getProductsContainer' }] as const;
const ALL_POINTS_OF_SALE_PREFIX = [{ _id: 'getAllPointsOfSale' }] as const;
const SINGLE_POINT_OF_SALE_PREFIX = [{ _id: 'getSinglePointOfSale' }] as const;
const ALL_CATEGORIES_PREFIX = [{ _id: 'getAllProductCategories' }] as const;
const ALL_VAT_GROUPS_PREFIX = [{ _id: 'getAllVatGroups' }] as const;
const CATALOG_ORGANS_KEY = [{ _id: 'getAllUsers', catalogOrgans: true }] as const;
const ALL_CATEGORIES_KEY = [{ _id: 'getAllProductCategories', allPages: true }] as const;
const ALL_VAT_GROUPS_KEY = [{ _id: 'getAllVatGroups', allPages: true }] as const;

interface PaginatedPage<TRecord> {
  records: readonly TRecord[];
  _pagination: { count: number };
}

async function fetchAllPages<TRecord>(
  fetchPage: (take: number, skip: number) => Promise<PaginatedPage<TRecord>>,
): Promise<TRecord[]> {
  const records: TRecord[] = [];
  let skip = 0;
  let total = Infinity;
  while (skip < total) {
    const page = await fetchPage(CATALOG_LOOKUP_PAGE_SIZE, skip);
    records.push(...page.records);
    total = page._pagination.count;
    if (page.records.length === 0) break;
    skip += page.records.length;
  }
  return records;
}

export function productsListOptions(params: ProductsListParams) {
  const pageSize = params.pageSize ?? CATALOG_PAGE_SIZE;
  return {
    ...getAllProductsOptions({
      query: {
        take: pageSize,
        skip: (params.page - 1) * pageSize,
        productName: params.productName || undefined,
        ownerId: params.ownerId,
        categoryId: params.categoryId,
        vatGroupId: params.vatGroupId,
        featured: params.featured,
        preferred: params.preferred,
        priceList: params.priceList,
        alcoholic: params.alcoholic,
      },
    }),
    staleTime: 0,
    retry: false,
  };
}

export function useProductsList(params: ProductsListParams, enabled = true) {
  return useQuery({ ...productsListOptions(params), enabled });
}

export const PRODUCT_SEARCH_PAGE_SIZE = 50;

export function useProductSearch(productName: string, enabled = true) {
  return useQuery({
    ...productsListOptions({
      page: 1,
      pageSize: PRODUCT_SEARCH_PAGE_SIZE,
      productName: productName.trim(),
    }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function productDetailOptions(id: number) {
  return {
    ...getSingleProductOptions({ path: { id } }),
    staleTime: 0,
    retry: false,
  };
}

export function useProduct(id: number, enabled = true) {
  return useQuery({ ...productDetailOptions(id), enabled });
}

export function containersListOptions(params: ContainersListParams) {
  const pageSize = params.pageSize ?? CATALOG_PAGE_SIZE;
  return {
    ...getAllContainersOptions({
      query: {
        take: pageSize,
        skip: (params.page - 1) * pageSize,
        containerName: params.containerName || undefined,
        ownerId: params.ownerId,
        public: params.isPublic,
      },
    }),
    staleTime: 0,
    retry: false,
  };
}

export function useContainersList(params: ContainersListParams, enabled = true) {
  return useQuery({ ...containersListOptions(params), enabled });
}

export function containerDetailOptions(id: number) {
  return {
    ...getSingleContainerOptions({ path: { id } }),
    staleTime: 0,
    retry: false,
  };
}

export function useContainer(id: number, enabled = true) {
  return useQuery({ ...containerDetailOptions(id), enabled });
}

export function allProductCategoriesOptions() {
  return {
    queryKey: ALL_CATEGORIES_KEY,
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<ProductCategoryResponse[]> =>
      fetchAllPages(async (take, skip) => {
        const { data } = await getAllProductCategories({
          query: { take, skip },
          signal,
          throwOnError: true,
        });
        return data;
      }),
    staleTime: 0,
    retry: false,
  };
}

export function useProductCategories(enabled = true) {
  return useQuery({ ...allProductCategoriesOptions(), enabled });
}

export function allVatGroupsOptions() {
  return {
    queryKey: ALL_VAT_GROUPS_KEY,
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<VatGroupResponse[]> =>
      fetchAllPages(async (take, skip) => {
        const { data } = await getAllVatGroups({
          query: { take, skip },
          signal,
          throwOnError: true,
        });
        return data;
      }),
    staleTime: 0,
    retry: false,
  };
}

export function useVatGroups(enabled = true) {
  return useQuery({ ...allVatGroupsOptions(), enabled });
}

export function catalogOrgansOptions() {
  return {
    queryKey: CATALOG_ORGANS_KEY,
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<UserResponse[]> =>
      fetchAllPages(async (take, skip) => {
        const { data } = await getAllUsers({
          query: { type: 'ORGAN', deleted: false, take, skip },
          signal,
          throwOnError: true,
        });
        return data;
      }),
    staleTime: 0,
    retry: false,
  };
}

export function useCatalogOrgans(enabled = true) {
  return useQuery({ ...catalogOrgansOptions(), enabled });
}

export const createProductOptions = (client: QueryClient) => ({
  ...createProductMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => client.invalidateQueries({ queryKey: ALL_PRODUCTS_PREFIX }),
});

export function useCreateProduct() {
  return useMutation(createProductOptions(useQueryClient()));
}

export const updateProductOptions = (client: QueryClient, id: number) => ({
  ...updateProductMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: getSingleProductQueryKey({ path: { id } }) }),
      client.invalidateQueries({ queryKey: ALL_PRODUCTS_PREFIX }),
      client.invalidateQueries({ queryKey: ALL_CONTAINERS_PREFIX }),
      client.invalidateQueries({ queryKey: PUBLIC_CONTAINERS_PREFIX }),
      client.invalidateQueries({ queryKey: SINGLE_CONTAINER_PREFIX }),
      client.invalidateQueries({ queryKey: CONTAINER_PRODUCTS_PREFIX }),
      client.invalidateQueries({ queryKey: ALL_POINTS_OF_SALE_PREFIX }),
      client.invalidateQueries({ queryKey: SINGLE_POINT_OF_SALE_PREFIX }),
    ]),
});

export function useUpdateProduct(id: number) {
  return useMutation(updateProductOptions(useQueryClient(), id));
}

export const deleteProductOptions = (client: QueryClient) => ({
  ...deleteProductMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ALL_PRODUCTS_PREFIX }),
      client.invalidateQueries({ queryKey: SINGLE_PRODUCT_PREFIX }),
      client.invalidateQueries({ queryKey: ALL_CONTAINERS_PREFIX }),
      client.invalidateQueries({ queryKey: PUBLIC_CONTAINERS_PREFIX }),
      client.invalidateQueries({ queryKey: SINGLE_CONTAINER_PREFIX }),
      client.invalidateQueries({ queryKey: CONTAINER_PRODUCTS_PREFIX }),
      client.invalidateQueries({ queryKey: ALL_POINTS_OF_SALE_PREFIX }),
      client.invalidateQueries({ queryKey: SINGLE_POINT_OF_SALE_PREFIX }),
    ]),
});

export function useDeleteProduct() {
  return useMutation(deleteProductOptions(useQueryClient()));
}

export const uploadProductImageOptions = (client: QueryClient, id: number) => ({
  ...updateProductImageMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: getSingleProductQueryKey({ path: { id } }) }),
      client.invalidateQueries({ queryKey: ALL_PRODUCTS_PREFIX }),
      client.invalidateQueries({ queryKey: SINGLE_CONTAINER_PREFIX }),
      client.invalidateQueries({ queryKey: CONTAINER_PRODUCTS_PREFIX }),
    ]),
});

export function useUploadProductImage(id: number) {
  return useMutation(uploadProductImageOptions(useQueryClient(), id));
}

export const deleteProductImageOptions = (client: QueryClient, id: number) => ({
  ...deleteProductImageMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: getSingleProductQueryKey({ path: { id } }) }),
      client.invalidateQueries({ queryKey: ALL_PRODUCTS_PREFIX }),
      client.invalidateQueries({ queryKey: SINGLE_CONTAINER_PREFIX }),
      client.invalidateQueries({ queryKey: CONTAINER_PRODUCTS_PREFIX }),
    ]),
});

export function useDeleteProductImage(id: number) {
  return useMutation(deleteProductImageOptions(useQueryClient(), id));
}

export const createContainerOptions = (client: QueryClient) => ({
  ...createContainerMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ALL_CONTAINERS_PREFIX }),
      client.invalidateQueries({ queryKey: PUBLIC_CONTAINERS_PREFIX }),
    ]),
});

export function useCreateContainer() {
  return useMutation(createContainerOptions(useQueryClient()));
}

export interface ContainerChange {
  name?: string;
  isPublic?: boolean;
  addProductId?: number;
  removeProductId?: number;
}

async function applyContainerChange(
  id: number,
  change: ContainerChange,
): Promise<ContainerWithProductsResponse> {
  const { data: current } = await getSingleContainer({ path: { id }, throwOnError: true });
  const products = current.products
    .map((product) => product.id)
    .filter(
      (productId) => productId !== change.addProductId && productId !== change.removeProductId,
    );
  if (change.addProductId !== undefined) products.push(change.addProductId);
  const { data: updated } = await updateContainer({
    path: { id },
    body: {
      name: change.name ?? current.name,
      public: change.isPublic ?? current.public,
      products,
    },
    throwOnError: true,
  });
  return updated;
}

export const updateContainerOptions = (client: QueryClient, id: number) => ({
  mutationFn: (change: ContainerChange) => applyContainerChange(id, change),
  scope: { id: `container-${id}` },
  retry: false,
  networkMode: 'always' as const,
  onSuccess: (updated: ContainerWithProductsResponse) => {
    const containerKey = getSingleContainerQueryKey({ path: { id } });
    client.setQueryData(containerKey, updated);
    for (const queryKey of [
      containerKey,
      ALL_CONTAINERS_PREFIX,
      PUBLIC_CONTAINERS_PREFIX,
      CONTAINER_PRODUCTS_PREFIX,
      ALL_POINTS_OF_SALE_PREFIX,
      SINGLE_POINT_OF_SALE_PREFIX,
    ]) {
      void client.invalidateQueries({ queryKey });
    }
  },
});

export function useUpdateContainer(id: number) {
  return useMutation(updateContainerOptions(useQueryClient(), id));
}

export const deleteContainerOptions = (client: QueryClient) => ({
  ...deleteContainerMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ALL_CONTAINERS_PREFIX }),
      client.invalidateQueries({ queryKey: PUBLIC_CONTAINERS_PREFIX }),
      client.invalidateQueries({ queryKey: SINGLE_CONTAINER_PREFIX }),
      client.invalidateQueries({ queryKey: CONTAINER_PRODUCTS_PREFIX }),
      client.invalidateQueries({ queryKey: ALL_POINTS_OF_SALE_PREFIX }),
      client.invalidateQueries({ queryKey: SINGLE_POINT_OF_SALE_PREFIX }),
    ]),
});

export function useDeleteContainer() {
  return useMutation(deleteContainerOptions(useQueryClient()));
}

export const createProductCategoryOptions = (client: QueryClient) => ({
  ...createProductCategoryMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => client.invalidateQueries({ queryKey: ALL_CATEGORIES_PREFIX }),
});

export function useCreateProductCategory() {
  return useMutation(createProductCategoryOptions(useQueryClient()));
}

export const updateProductCategoryOptions = (client: QueryClient, id: number) => ({
  ...updateProductCategoryMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ALL_CATEGORIES_PREFIX }),
      client.invalidateQueries({
        queryKey: getSingleProductCategoryQueryKey({ path: { id } }),
      }),
      client.invalidateQueries({ queryKey: ALL_PRODUCTS_PREFIX }),
      client.invalidateQueries({ queryKey: SINGLE_PRODUCT_PREFIX }),
    ]),
});

export function useUpdateProductCategory(id: number) {
  return useMutation(updateProductCategoryOptions(useQueryClient(), id));
}

export const deleteProductCategoryOptions = (client: QueryClient) => ({
  ...deleteProductCategoryMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ALL_CATEGORIES_PREFIX }),
      client.invalidateQueries({ queryKey: ALL_PRODUCTS_PREFIX }),
      client.invalidateQueries({ queryKey: SINGLE_PRODUCT_PREFIX }),
    ]),
});

export function useDeleteProductCategory() {
  return useMutation(deleteProductCategoryOptions(useQueryClient()));
}

export { ALL_VAT_GROUPS_PREFIX };
