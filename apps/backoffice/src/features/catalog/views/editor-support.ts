import { useState } from 'react';
import type { ProductResponse } from '@sudosos/api';
import type {
  ContainerProductChange,
  ContainerProductsEditor,
} from '../hooks/useContainerProducts';

export const IDLE_EDITOR: ContainerProductsEditor = {
  availableProducts: [],
  isLoadingProducts: false,
  productSearch: '',
  onProductSearchChange: () => {},
  canCreateProduct: false,
  createProductOrgans: [],
  createProductCategories: [],
  createProductVatGroups: [],
  pendingProductIds: [],
  lastChange: null,
  failedChange: null,
  onChange: () => Promise.resolve(true),
  onClearStatus: () => {},
};

export function useFakeContainerEditor(
  base: ContainerProductsEditor,
  initialProducts: readonly ProductResponse[],
): { products: ProductResponse[]; editor: ContainerProductsEditor } {
  const [products, setProducts] = useState<ProductResponse[]>([...initialProducts]);
  const [productSearch, setProductSearch] = useState(base.productSearch);
  const [lastChange, setLastChange] = useState<ContainerProductChange | null>(base.lastChange);
  const [failedChange, setFailedChange] = useState<ContainerProductChange | null>(
    base.failedChange,
  );

  return {
    products,
    editor: {
      ...base,
      availableProducts: base.availableProducts.filter((product) =>
        product.name.toLowerCase().includes(productSearch.toLowerCase()),
      ),
      productSearch,
      onProductSearchChange: setProductSearch,
      lastChange,
      failedChange,
      onChange: async (change) => {
        const succeeded = await base.onChange(change);
        setLastChange(succeeded ? change : null);
        setFailedChange(succeeded ? null : change);
        if (succeeded) {
          setProducts((current) => {
            const others = current.filter((product) => product.id !== change.product.id);
            return change.kind === 'removed' ? others : [...others, change.product];
          });
        }
        return succeeded;
      },
      onClearStatus: () => {
        setLastChange(null);
        setFailedChange(null);
      },
    },
  };
}
