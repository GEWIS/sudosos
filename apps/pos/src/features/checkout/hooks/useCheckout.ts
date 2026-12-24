import {
  useBuyerSales,
  usePosSales,
  useTill,
  useTillBuyer,
  useTillWork,
  type PosSale,
  type TillPerson,
} from '@sudosos/api';
import { useRotationTimer } from '@sudosos/ui';
import { useRef, useState } from 'react';
import type { TillWorkspaceProps } from '../../../layouts/workspace';
import { fullName } from './buyers.pure';
import { cartTotalCents, decrementCartLine, type CartLine } from './cart.pure';
import { panelOf, type OrderPanel } from './order-panel.pure';
import { addProduct, leftToSpendCents, type Order } from './order.pure';
import { categoriesOf, visibleProducts, type ProductFilter } from './products.pure';
import { nextSaleState, type SaleState, type SaleStateEvent } from './sale-state.pure';

const REFUSAL_MS = 5_000;

export interface Buyer {
  id: number;
  name: string;
  ofAge?: boolean;
  locked: boolean;
  balanceCents?: number;
  failed: boolean;
}

type PickedBuyer = Pick<Buyer, 'id' | 'name' | 'ofAge' | 'locked'>;

export interface SalesPanel {
  shows: Exclude<OrderPanel, 'order'>;
  sales: PosSale[] | undefined;
  failed: boolean;
  live: boolean;
  updatedAt: number;
}

export interface TooExpensive {
  tap: number;
  product: string;
  priceCents: number;
  leftCents: number;
}

interface Draft {
  order: Order;
  sale: SaleState;
}

const emptyDraft: Draft = { order: { pointOfSale: null, lines: [] }, sale: { at: 'ordering' } };

function buyerFrom({ user }: TillPerson): PickedBuyer {
  return { id: user.id, name: fullName(user), locked: false };
}

function mayChangeOrder({ at }: SaleState): boolean {
  return at === 'ordering' || at === 'refused';
}

export function useCheckout({
  pointOfSale: current,
  person,
}: Pick<TillWorkspaceProps, 'pointOfSale' | 'person'>) {
  const selfService = current.useAuthentication;
  const { work } = useTill();
  const setWork = useTillWork();

  const [draft, setDraft] = useState(emptyDraft);
  const latestRef = useRef(draft);
  const [picked, setPicked] = useState<PickedBuyer | null>(null);
  const [filter, setFilter] = useState<ProductFilter>({ categoryId: null, search: '' });
  const [tooExpensive, setTooExpensive] = useState<TooExpensive | null>(null);
  useRotationTimer(
    tooExpensive ? REFUSAL_MS : null,
    () => setTooExpensive(null),
    tooExpensive?.tap,
  );

  const { order, sale } = draft;
  const hasProducts = order.lines.length > 0;
  const pointOfSale = hasProducts && order.pointOfSale ? order.pointOfSale : current;
  const categories = categoriesOf(pointOfSale);
  const categoryId = categories.some(({ id }) => id === filter.categoryId)
    ? filter.categoryId
    : null;

  const chosen = picked ?? (selfService && person ? buyerFrom(person) : null);
  const buyerId = chosen?.id ?? null;
  const { balanceCents, canGoIntoDebt, failed } = useTillBuyer(buyerId);
  const buyer: Buyer | null = chosen && { ...chosen, balanceCents, failed };
  const leftAfter = ({ lines }: Order) =>
    leftToSpendCents({ balanceCents, canGoIntoDebt, orderCents: cartTotalCents(lines) });

  const left = leftAfter(order);
  const missingCents = hasProducts && left !== null ? Math.max(0, -left) : 0;

  const tillSales = usePosSales(current.id);
  const buyerSales = useBuyerSales({
    posId: current.id,
    buyerId,
    person: selfService ? person : null,
  });
  const shows = panelOf({ hasProducts, buyerId });
  const { live, updatedAt } = tillSales;
  const { sales, failed: salesFailed } = shows === 'buyer-sales' ? buyerSales : tillSales;
  const panel: SalesPanel | { shows: 'order' } =
    shows === 'order' ? { shows } : { shows, sales, failed: salesFailed, live, updatedAt };

  const change = (next: Draft) => {
    latestRef.current = next;
    setDraft(next);
    setTooExpensive(null);
    setWork(next.order.lines.length > 0 ? 'order' : 'none');
  };

  const send = (event: SaleStateEvent) => {
    const latest = latestRef.current;
    change({ ...latest, sale: nextSaleState(latest.sale, event, selfService) });
  };

  return {
    pointOfSale,
    order,
    buyer,
    sale,
    panel,
    tiles: visibleProducts(pointOfSale, { ...filter, categoryId }),
    categories,
    filter: { ...filter, categoryId },
    setFilter,
    left,
    missingCents,
    tooExpensive,
    isSaleRunning: work === 'sale',

    add: ({ containerId, productId }: Pick<CartLine, 'containerId' | 'productId'>) => {
      const latest = latestRef.current;
      if (!mayChangeOrder(latest.sale)) return;
      const next = addProduct(latest.order, current, containerId, productId);
      const line = next.lines.find(
        (each) => each.containerId === containerId && each.productId === productId,
      );
      if (next === latest.order || !line) return;
      const leftCents = leftAfter(latest.order);
      if (leftCents !== null && line.unitPriceInclVatCents > leftCents) {
        setTooExpensive((previous) => ({
          tap: (previous?.tap ?? 0) + 1,
          product: line.name,
          priceCents: line.unitPriceInclVatCents,
          leftCents: Math.max(leftCents, 0),
        }));
        return;
      }
      change({ ...latest, order: next });
    },

    remove: (line: Pick<CartLine, 'containerId' | 'productId' | 'productRevision'>) => {
      const latest = latestRef.current;
      if (!mayChangeOrder(latest.sale)) return;
      const lines = decrementCartLine(latest.order.lines, line);
      change(lines.length === 0 ? emptyDraft : { ...latest, order: { ...latest.order, lines } });
    },

    pickBuyer: (next: Omit<PickedBuyer, 'locked'> | null) => {
      if (!mayChangeOrder(latestRef.current.sale)) return;
      setTooExpensive(null);
      setPicked((latest) => next && { ...next, locked: latest?.id === next.id && latest.locked });
    },
    lockBuyer: () => setPicked((latest) => latest && { ...latest, locked: !latest.locked }),

    checkout: () => {
      if (hasProducts && buyer && missingCents === 0) send({ type: 'checkout' });
    },
    stop: () => send({ type: 'cancel' }),
    chargeAs: (_cashierId: number): void => undefined,
    stopChecking: () => send({ type: 'stop-checking' }),
  };
}

export type Checkout = ReturnType<typeof useCheckout>;
