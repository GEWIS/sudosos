import type { SaleAttempt, TillWork } from '@sudosos/api';
import type { Order } from './order.pure';
import { nextSaleState, type SaleState } from './sale-state.pure';

export interface StoppedSale {
  buyer: string;
  totalCents: number;
}

export interface PaidByCard {
  paymentId: number;
  totalCents: number;
}

export interface Draft {
  order: Order;
  sale: SaleState;
  attempt: SaleAttempt | null;
  cashierName: string | null;
  isSending: boolean;
  removed: string[] | null;
  stopped: StoppedSale | null;
  paidByCard: PaidByCard | null;
  cover: number;
}

export function emptyDraft(cover: number, sale: SaleState = { at: 'ordering' }): Draft {
  return {
    order: { pointOfSale: null, lines: [] },
    sale,
    attempt: null,
    cashierName: null,
    isSending: false,
    removed: null,
    stopped: null,
    paidByCard: null,
    cover,
  };
}

export function draftAfterCover(draft: Draft, cover: number, selfService: boolean): Draft {
  if (cover <= draft.cover) return draft;
  return { ...draft, cover, sale: nextSaleState(draft.sale, { type: 'uncovered' }, selfService) };
}

export function isRunning({ at }: SaleState): boolean {
  return at === 'recording' || at === 'checking';
}

export function mayChangeOrder({ at }: SaleState): boolean {
  return at === 'ordering' || at === 'refused' || at === 'recorded';
}

export function workOf({ sale, order }: Draft): TillWork {
  if (isRunning(sale)) return 'sale';
  return order.lines.length > 0 ? 'order' : 'none';
}
