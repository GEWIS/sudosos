import type {
  BaseTransactionResponse,
  BaseUserResponse,
  TransactionResponse,
  UserSearchResponse,
} from '../generated/types.gen';

export interface PosSale {
  id: number;
  version: number;
  createdAt: string;
  buyer: { id: number; name: string };
  cashier: { id: number; name: string; firstName: string; lastName: string } | null;
  totalCents: number;
  products: { name: string; amount: number }[];
}

export interface SalesList {
  sales: PosSale[];
  gone: Record<number, number>;
}

export type SaleEvent =
  | { type: 'saved'; sale: PosSale }
  | { type: 'deleted'; id: number; version: number };

function personOf({ id, firstName, lastName }: BaseUserResponse) {
  return { id, name: `${firstName} ${lastName}`.trim() };
}

function cashierOf(user: BaseUserResponse) {
  return { ...personOf(user), firstName: user.firstName, lastName: user.lastName };
}

export function posSaleOf(response: TransactionResponse | BaseTransactionResponse): PosSale {
  const total = 'value' in response ? response.value : response.totalPriceInclVat;
  return {
    id: response.id,
    version: response.version,
    createdAt: response.createdAt ?? '',
    buyer: personOf(response.from),
    cashier: response.createdBy ? cashierOf(response.createdBy) : null,
    totalCents: total.amount,
    products: (response.subTransactions ?? []).flatMap(({ subTransactionRows }) =>
      subTransactionRows.map(({ product, amount }) => ({ name: product.name, amount })),
    ),
  };
}

type SaleMoment = Pick<PosSale, 'id' | 'createdAt'>;

function newestFirst(a: SaleMoment, b: SaleMoment): number {
  return Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id;
}

function isNewer(sale: SaleMoment, than: SaleMoment): boolean {
  return newestFirst(sale, than) < 0;
}

export function applySaleEvent(list: SalesList, event: SaleEvent): SalesList {
  const { id, version } = event.type === 'saved' ? event.sale : event;
  const known = list.sales.find((sale) => sale.id === id);
  const goneVersion = list.gone[id] ?? 0;
  if (version <= goneVersion) return list;
  const others = list.sales.filter((sale) => sale !== known);

  if (event.type === 'deleted') {
    if (known && known.version > version) return list;
    return { sales: others, gone: { ...list.gone, [id]: version } };
  }
  if (known && known.version >= version) return list;
  return { ...list, sales: [...others, event.sale].sort(newestFirst) };
}

export function mergeLoadedSales(arrived: SalesList, loaded: readonly PosSale[]): SalesList {
  return loaded.reduce((list, sale) => applySaleEvent(list, { type: 'saved', sale }), arrived);
}

export function saleEventForBuyer(event: SaleEvent, buyerId: number): SaleEvent {
  if (event.type === 'deleted' || event.sale.buyer.id === buyerId) return event;
  return { type: 'deleted', id: event.sale.id, version: event.sale.version };
}

type LatestTransaction = NonNullable<UserSearchResponse['latestTransaction']>;

function isOutdated(latest: LatestTransaction, { sales, gone }: SalesList): boolean {
  if (gone[latest.id] !== undefined || sales.some(({ id }) => id === latest.id)) return true;
  const newest = sales[0];
  const oldest = sales[sales.length - 1];
  return !!newest && !!oldest && isNewer(latest, oldest) && isNewer(newest, latest);
}

function latestTransactionOf(sale: PosSale): LatestTransaction | undefined {
  if (!sale.cashier) return undefined;
  const { id, firstName, lastName } = sale.cashier;
  return {
    id: sale.id,
    createdAt: sale.createdAt,
    createdBy: { id, firstName, lastName },
    products: sale.products,
    totalPriceInclVat: { amount: sale.totalCents, precision: 2, currency: 'EUR' },
  };
}

export function withLatestSales(
  rows: readonly UserSearchResponse[],
  list: SalesList,
): UserSearchResponse[] {
  return rows.map((row) => {
    const found = row.latestTransaction;
    const sale = list.sales.find(({ buyer }) => buyer.id === row.id);
    const kept = found && !isOutdated(found, list) ? found : undefined;
    if (!sale || (kept && isNewer(kept, sale))) return { ...row, latestTransaction: kept };
    return { ...row, latestTransaction: latestTransactionOf(sale) };
  });
}
