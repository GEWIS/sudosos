import {
  useCatalogOrgans,
  useProductCategories,
  useProductSearch,
  useSession,
  useUpdateContainer,
  useVatGroups,
  type ContainerWithProductsResponse,
  type ProductCategoryResponse,
  type ProductResponse,
  type VatGroupResponse,
} from '@sudosos/api';
import { useState } from 'react';
import {
  USER_LOOKUP_ATTRIBUTES,
  resolveMemberOrgans,
  resolveWritableOrgans,
  type OrganChoice,
} from './catalog.pure';

export type ContainerProductChangeKind = 'added' | 'created' | 'removed';

export interface ContainerProductChange {
  kind: ContainerProductChangeKind;
  product: ProductResponse;
}

export interface ContainerProductsEditor {
  availableProducts: readonly ProductResponse[];
  isLoadingProducts: boolean;
  productSearch: string;
  onProductSearchChange: (value: string) => void;
  canCreateProduct: boolean;
  createProductOrgans: readonly OrganChoice[];
  createProductCategories: readonly ProductCategoryResponse[];
  createProductVatGroups: readonly VatGroupResponse[];
  pendingProductIds: readonly number[];
  lastChange: ContainerProductChange | null;
  failedChange: ContainerProductChange | null;
  onChange: (change: ContainerProductChange) => Promise<boolean>;
  onClearStatus: () => void;
}

export function useContainerProducts(
  container: ContainerWithProductsResponse | undefined,
  enabled: boolean,
): ContainerProductsEditor {
  const { can, organs: sessionOrgans } = useSession();
  const [productSearch, setProductSearch] = useState('');
  const [pendingProductIds, setPendingProductIds] = useState<readonly number[]>([]);
  const [lastChange, setLastChange] = useState<ContainerProductChange | null>(null);
  const [failedChange, setFailedChange] = useState<ContainerProductChange | null>(null);

  const canListProducts = can('get', 'all', 'Product', '*');
  const canCreateAll = can('create', 'all', 'Product', '*');
  const canCreateOrgan = can('create', 'organ', 'Product', '*');
  const canListOrgans = USER_LOOKUP_ATTRIBUTES.every((attribute) =>
    can('get', 'all', 'User', attribute),
  );
  const mayCreate =
    enabled &&
    canListProducts &&
    (canCreateAll || canCreateOrgan) &&
    can('get', 'all', 'ProductCategory', '*') &&
    can('get', 'all', 'VatGroup', '*');

  const organsQuery = useCatalogOrgans(enabled && canListOrgans);
  const createProductOrgans = resolveWritableOrgans(
    canCreateAll,
    canCreateOrgan,
    organsQuery.data,
    resolveMemberOrgans(sessionOrgans, organsQuery.data),
  );
  const canCreateProduct = mayCreate && createProductOrgans.length > 0;

  const productsQuery = useProductSearch(productSearch, enabled && canListProducts);
  const categoriesQuery = useProductCategories(canCreateProduct);
  const vatGroupsQuery = useVatGroups(canCreateProduct);
  const updateContainer = useUpdateContainer(container?.id ?? 0);

  async function onChange(change: ContainerProductChange): Promise<boolean> {
    const productId = change.product.id;
    setFailedChange(null);
    setLastChange(null);
    setPendingProductIds((ids) => [...ids, productId]);
    try {
      await updateContainer.mutateAsync(
        change.kind === 'removed' ? { removeProductId: productId } : { addProductId: productId },
      );
      setLastChange(change);
      return true;
    } catch {
      setFailedChange(change);
      return false;
    } finally {
      setPendingProductIds((ids) => ids.filter((id) => id !== productId));
    }
  }

  return {
    availableProducts: productsQuery.data?.records ?? [],
    isLoadingProducts: productsQuery.isPending,
    productSearch,
    onProductSearchChange: setProductSearch,
    canCreateProduct,
    createProductOrgans,
    createProductCategories: categoriesQuery.data ?? [],
    createProductVatGroups: vatGroupsQuery.data ?? [],
    pendingProductIds,
    lastChange,
    failedChange,
    onChange,
    onClearStatus: () => {
      setLastChange(null);
      setFailedChange(null);
    },
  };
}
