import type {
  ContainerWithProductsResponse,
  DineroObject,
  PointOfSaleWithContainersResponse,
  ProductResponse,
} from '@sudosos/api';

export function euros(amountCents: number): DineroObject {
  return { amount: amountCents, precision: 2, currency: 'EUR' };
}

export function product(
  id: number,
  name: string,
  priceCents: number,
  overrides: Partial<ProductResponse> = {},
): ProductResponse {
  return {
    id,
    name,
    revision: 1,
    priceInclVat: euros(priceCents),
    priceExclVat: euros(priceCents),
    vat: { id: 1, percentage: 0, hidden: false },
    owner: { id: 900, firstName: 'Borrelcommissie', lastName: '' },
    category: { id: 1, name: 'Drinks' },
    image: null,
    alcoholPercentage: 0,
    featured: false,
    preferred: false,
    priceList: false,
    ...overrides,
  };
}

export function container(
  id: number,
  sellerId: number,
  products: ProductResponse[],
  revision = 1,
): ContainerWithProductsResponse {
  return {
    id,
    name: `Fridge ${id}`,
    public: true,
    revision,
    owner: { id: sellerId, firstName: `Organ ${sellerId}`, lastName: '' },
    products,
  };
}

export function pointOfSale(
  containers: ContainerWithProductsResponse[],
  revision = 1,
): PointOfSaleWithContainersResponse {
  return {
    id: 7,
    name: 'Borrel',
    revision,
    useAuthentication: false,
    owner: { id: 900, firstName: 'Borrelcommissie', lastName: '' },
    user: { id: 901, firstName: 'Borrel', lastName: '' },
    cashierRoles: [],
    theme: null,
    containerCount: containers.length,
    containers,
  };
}
