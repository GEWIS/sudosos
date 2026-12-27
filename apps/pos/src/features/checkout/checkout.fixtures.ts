import type {
  ContainerWithProductsResponse,
  DineroObject,
  PointOfSaleAssociateUsersResponse,
  PointOfSaleWithContainersResponse,
  ProductResponse,
  UserSearchResponse,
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
    themeOverride: null,
    containerCount: containers.length,
    openingCategories: { beforeAlcoholTimeId: null, fromAlcoholTimeId: null },
    containers,
  };
}

export function foundBuyer(
  id: number,
  firstName: string,
  lastName: string,
  {
    minutesAgo,
    now = Date.now(),
    products = [{ name: 'Cola Zero', amount: 3 }],
    ...overrides
  }: Partial<UserSearchResponse> & {
    minutesAgo?: number;
    now?: number;
    products?: { name: string; amount: number }[];
  } = {},
): UserSearchResponse {
  return {
    id,
    firstName,
    lastName,
    ofAge: true,
    acceptedToS: 'ACCEPTED',
    ...(minutesAgo !== undefined && {
      latestTransaction: {
        id: 1000 + id,
        createdAt: new Date(now - minutesAgo * 60_000).toISOString(),
        createdBy: { id: 40, firstName: 'Alice', lastName: 'Jansen' },
        products,
        totalPriceInclVat: euros(330),
      },
    }),
    ...overrides,
  };
}

type Member = [id: number, firstName: string, lastName: string, index: number];
type Cashier = [id: number, firstName: string, lastName: string];

export function associates(
  members: Member[],
  cashiers: Cashier[] = [],
): PointOfSaleAssociateUsersResponse {
  return {
    owner: { id: 900, firstName: 'Borrelcommissie', lastName: '' },
    ownerMembers: members.map(([id, firstName, lastName, index]) => ({ id, firstName, lastName, index })),
    cashiers: cashiers.map(([id, firstName, lastName]) => ({ id, firstName, lastName })),
  };
}
