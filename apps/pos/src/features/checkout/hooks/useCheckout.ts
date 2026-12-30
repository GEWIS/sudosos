import {
  useAlcoholTime,
  useBuyerSales,
  usePosSales,
  useQuickBuy,
  useTill,
  useTillBuyer,
  useTillWork,
  type PosSale,
  type TillPerson,
} from '@sudosos/api';
import { useCountdown, useLatest, useRotationTimer } from '@sudosos/ui';
import { useState } from 'react';
import { useIsCovered } from '../../../layouts/covered';
import type { TillWorkspaceProps } from '../../../layouts/workspace';
import { fullName } from './buyers.pure';
import { cartTotalCents, decrementCartLine, type CartLine } from './cart.pure';
import { emptyDraft, isRunning, mayChangeOrder, workOf } from './draft.pure';
import { panelOf, type OrderPanel } from './order-panel.pure';
import { addProduct, leftToSpendCents, type Order } from './order.pure';
import {
  categoriesOf,
  openingCategoryId,
  visibleProducts,
  type ProductFilter,
} from './products.pure';
import { dockOf } from './quick-buy.pure';
import { nextSaleState, type SaleState } from './sale-state.pure';
import { cardPosSaleOf } from './terminal-payment.pure';
import { useCardPayment } from './useCardPayment';
import { useDraft } from './useDraft';
import { useSale } from './useSale';

const MESSAGE_MS = 5_000;
const SELF_SERVICE_CONFIRM_MS = 2_000;
const COUNTDOWN_SECONDS = 3;

export interface Buyer {
  id: number;
  name: string;
  firstName?: string;
  ofAge?: boolean;
  locked: boolean;
  balanceCents?: number;
  failed: boolean;
}

type PickedBuyer = Pick<Buyer, 'id' | 'name' | 'firstName' | 'ofAge'>;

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

function buyerFrom({ user }: TillPerson): PickedBuyer {
  return { id: user.id, name: fullName(user), firstName: user.firstName };
}

function orderingAfter(sale: SaleState): SaleState {
  return nextSaleState(sale, { type: 'close' }, false);
}

export function useCheckout({
  pointOfSale: current,
  person,
  leave,
}: Pick<TillWorkspaceProps, 'pointOfSale' | 'person' | 'leave'>) {
  const selfService = current.useAuthentication;
  const { work, idleMsLeft } = useTill();
  const setWork = useTillWork();
  const isCovered = useIsCovered();
  const [picked, setPicked] = useState<PickedBuyer | null>(null);
  const [lockedBuyer, setLockedBuyer] = useState<PickedBuyer | null>(null);
  if (selfService && (isCovered || person === null) && picked !== null) setPicked(null);
  const { startsAt: alcoholStartsAt } = useAlcoholTime();
  const openingFilter = (): ProductFilter => ({
    categoryId: openingCategoryId(current, alcoholStartsAt, new Date()),
    search: '',
  });
  const [filter, setFilter] = useState(openingFilter);
  const [tooExpensive, setTooExpensive] = useState<TooExpensive | null>(null);
  const drafts = useDraft(selfService, () => setTooExpensive(null));
  useRotationTimer(
    tooExpensive ? MESSAGE_MS : null,
    () => setTooExpensive(null),
    tooExpensive?.tap,
  );

  const { latest: latestDraft, change, send } = drafts;
  const { order, sale, attempt, cashierName, removed, stopped, paidByCard } = drafts.draft;
  const hasProducts = order.lines.length > 0;
  const pointOfSale = hasProducts && order.pointOfSale ? order.pointOfSale : current;
  const categories = categoriesOf(pointOfSale);
  const categoryId = categories.some(({ id }) => id === filter.categoryId)
    ? filter.categoryId
    : null;

  const chosen = picked ?? (selfService && person ? buyerFrom(person) : null);
  const isChargingOther =
    selfService && person !== null && chosen !== null && chosen.id !== person.user.id;
  const buyerId = chosen?.id ?? null;
  const tillBuyer = useTillBuyer(isChargingOther ? null : buyerId);
  const balanceCents = isChargingOther ? undefined : tillBuyer.balanceCents;
  const canGoIntoDebt = isChargingOther ? undefined : tillBuyer.canGoIntoDebt;
  const failed = isChargingOther ? false : tillBuyer.failed;
  const reloadBuyer = tillBuyer.reload;
  const isLockedBuyer = lockedBuyer !== null && chosen?.id === lockedBuyer.id;
  const buyer: Buyer | null = chosen && { ...chosen, locked: isLockedBuyer, balanceCents, failed };
  const lockedBuyerName =
    lockedBuyer !== null && chosen?.id !== lockedBuyer.id ? lockedBuyer.name : null;
  const leftAfter = ({ lines }: Order) =>
    leftToSpendCents({ balanceCents, canGoIntoDebt, orderCents: cartTotalCents(lines) });

  const left = leftAfter(order);
  const missingCents = hasProducts && left !== null ? Math.max(0, -left) : 0;

  const tillSales = usePosSales(current.id);
  const buyerSales = useBuyerSales({
    posId: current.id,
    buyerId: isChargingOther ? null : buyerId,
    person: selfService ? person : null,
  });
  const quickBuy = useQuickBuy({ posId: current.id, person: selfService ? person : null });
  const shows = panelOf({ hasProducts, buyerId, hideBuyerHistory: isChargingOther });
  const { live, updatedAt } = tillSales;
  const { sales, failed: salesFailed } = shows === 'buyer-sales' ? buyerSales : tillSales;
  const panel: SalesPanel | { shows: 'order' } =
    shows === 'order' ? { shows } : { shows, sales, failed: salesFailed, live, updatedAt };

  const close = () => change({ ...drafts.next({ type: 'close' }), paidByCard: null });
  const readBuyer = useLatest({ picked, lockedBuyer, buyerId, isChargingOther, reloadBuyer });

  const { newBalanceCents, startSale, refuseInvalid, stopChecking } = useSale({
    drafts,
    posId: current.id,
    selfService,
    person,
    buyer,
    addSale: tillSales.add,
    reloadBuyer: (onlyForId, onBalance) => {
      const currentBuyer = readBuyer();
      if (
        !currentBuyer.isChargingOther &&
        (onlyForId === undefined || currentBuyer.buyerId === onlyForId)
      ) {
        currentBuyer.reloadBuyer(onBalance);
      }
    },
    releaseBuyer: () => {
      const currentBuyer = readBuyer();
      if (selfService) {
        const wasChargingOther = currentBuyer.isChargingOther;
        setPicked(null);
        return !wasChargingOther;
      }
      setFilter(openingFilter());
      const fallback = currentBuyer.lockedBuyer;
      setPicked(fallback);
      return fallback !== null;
    },
    onLeave: leave,
  });

  const cardPayment = useCardPayment({
    pointOfSale,
    order,
    hasBuyer: buyer !== null,
    onPaid: ({ paymentId, totalCents, afterCancel }, transaction) => {
      const latest = latestDraft();
      change({
        ...emptyDraft(latest.cover),
        paidByCard: afterCancel ? null : { paymentId, totalCents },
      });
      if (afterCancel) setWork('order');
      setPicked(readBuyer().lockedBuyer);
      setFilter(openingFilter());
      if (transaction) tillSales.add(cardPosSaleOf(transaction));
    },
    onInvalidOrder: refuseInvalid,
    onWorkChange: (active) => {
      setWork(active ? 'sale' : workOf(latestDraft()));
    },
  });

  useCountdown({
    running: selfService && sale.at === 'countdown',
    from: COUNTDOWN_SECONDS,
    onTick: () => send({ type: 'tick' }),
    onZero: () => {
      if (person) startSale(person.user.id);
    },
  });

  const staffedMessageMs = isCovered ? null : MESSAGE_MS;
  useRotationTimer(
    sale.at === 'recorded' ? (selfService ? SELF_SERVICE_CONFIRM_MS : staffedMessageMs) : null,
    selfService ? () => leave() : close,
    sale.at === 'recorded' ? sale.sale.id : undefined,
  );

  useRotationTimer(paidByCard ? staffedMessageMs : null, close, paidByCard?.paymentId);

  const canEditOrder =
    mayChangeOrder(sale) && !(selfService && sale.at === 'recorded') && !cardPayment.isActive;

  return {
    pointOfSale,
    order,
    buyer,
    lockedBuyerName,
    isChargingOther,
    sale,
    cardPayment,
    panel,
    tiles: visibleProducts(pointOfSale, { ...filter, categoryId }),
    dock: selfService ? dockOf(pointOfSale, quickBuy) : null,
    categories,
    filter: { ...filter, categoryId },
    setFilter,
    left,
    missingCents,
    tooExpensive,
    isSaleRunning: work === 'sale' || isRunning(sale) || cardPayment.isActive,
    mayChangeOrder: canEditOrder,
    cashierId: attempt?.request.createdBy ?? null,
    cashierName,
    newBalanceCents,
    removed,
    stopped,
    paidByCard,
    idleMsLeft,

    add: ({ containerId, productId }: Pick<CartLine, 'containerId' | 'productId'>): boolean => {
      if (cardPayment.isActive) return false;
      const latest = latestDraft();
      if (!mayChangeOrder(latest.sale) || (selfService && latest.sale.at === 'recorded')) {
        return false;
      }
      const next = addProduct(latest.order, current, containerId, productId);
      const line = next.lines.find(
        (each) => each.containerId === containerId && each.productId === productId,
      );
      if (next === latest.order || !line) return false;
      const leftCents = leftAfter(latest.order);
      if (leftCents !== null && line.unitPriceInclVatCents > leftCents) {
        setTooExpensive((previous) => ({
          tap: (previous?.tap ?? 0) + 1,
          product: line.name,
          priceCents: line.unitPriceInclVatCents,
          leftCents: Math.max(leftCents, 0),
        }));
        return false;
      }
      change({
        ...latest,
        order: next,
        sale: orderingAfter(latest.sale),
        stopped: null,
        paidByCard: null,
      });
      return true;
    },

    remove: (line: Pick<CartLine, 'containerId' | 'productId' | 'productRevision'>) => {
      if (cardPayment.isActive) return;
      const latest = latestDraft();
      if (!mayChangeOrder(latest.sale) || (selfService && latest.sale.at === 'recorded')) return;
      const lines = decrementCartLine(latest.order.lines, line);
      change(
        lines.length === 0
          ? emptyDraft(latest.cover)
          : {
              ...latest,
              order: { ...latest.order, lines },
              sale: orderingAfter(latest.sale),
            },
      );
    },

    pickBuyer: (next: PickedBuyer | null) => {
      if (cardPayment.isActive) return;
      const latest = latestDraft();
      if (!mayChangeOrder(latest.sale) || (selfService && latest.sale.at === 'recorded')) return;
      close();
      setTooExpensive(null);
      if (selfService && next && person && next.id === person.user.id) {
        setPicked(null);
        return;
      }
      setPicked(next);
    },
    lockBuyer: () => {
      if (selfService) return;
      const { picked: currentPicked, lockedBuyer: currentLocked } = readBuyer();
      if (currentLocked === null) {
        setLockedBuyer(currentPicked);
        return;
      }
      if (currentPicked?.id === currentLocked.id) {
        setLockedBuyer(null);
        return;
      }
      send({ type: 'cancel' });
      close();
      setTooExpensive(null);
      setPicked(currentLocked);
    },

    checkout: () => {
      if (hasProducts && buyer && missingCents === 0) send({ type: 'checkout' });
    },
    stop: () => send({ type: 'cancel' }),
    close,
    chargeAs: (cashierId: number, name?: string) => {
      if (missingCents > 0) {
        send({ type: 'cancel' });
        close();
        return;
      }
      const latest = latestDraft();
      const isRetry = latest.sale.at === 'refused' && latest.sale.reason === 'not-cashier';
      if (isRetry) send({ type: 'checkout' });
      startSale(cashierId, name);
    },
    stopChecking,
  };
}

export type Checkout = ReturnType<typeof useCheckout>;
