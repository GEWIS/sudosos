import {
  useRecordSale,
  useReloadPointOfSale,
  type PosSale,
  type SaleAttempt,
  type SaleOutcome,
  type TillPerson,
} from '@sudosos/api';
import { useRepeat, useSound } from '@sudosos/ui';
import { cartTotalCents } from './cart.pure';
import { emptyDraft, isRunning } from './draft.pure';
import { removeGone } from './order.pure';
import { attemptFor, saleRequestOf } from './sale-request.pure';
import type { Buyer } from './useCheckout';
import type { Drafts } from './useDraft';

const CHECK_AGAIN_MS = 3_000;

export function useSale({
  drafts: { draft, latest, change, next },
  posId,
  person,
  buyer,
  addSale,
  reloadBuyer,
  releaseBuyer,
}: {
  drafts: Drafts;
  posId: number;
  person: TillPerson | null;
  buyer: Pick<Buyer, 'id' | 'name'> | null;
  addSale: (sale: PosSale) => void;
  reloadBuyer: (onlyForId?: number) => void;
  releaseBuyer: () => boolean;
}): { startSale: (cashierId: number, cashierName?: string) => void; stopChecking: () => void } {
  const recordSale = useRecordSale();
  const reloadPointOfSale = useReloadPointOfSale(posId);
  const recordedSound = useSound('/sounds/sale-recorded.wav');
  const failedSound = useSound('/sounds/sale-failed.wav');

  const takeOutGone = async () => {
    const fresh = await reloadPointOfSale();
    const current = latest();
    if (isRunning(current.sale)) return;
    const { order, removed } = fresh
      ? removeGone(current.order, fresh)
      : { order: current.order, removed: [] };
    if (removed.length > 0) {
      const rest = order.lines.length > 0 ? { ...current, order } : emptyDraft(current.cover);
      change({ ...rest, sale: { at: 'refused', reason: 'invalid' }, removed });
    } else if (current.sale.at === 'refused' && current.removed === null) {
      change({ ...current, removed });
    }
  };

  const settle = ({ key }: SaleAttempt, outcome: SaleOutcome) => {
    const { sale, attempt } = latest();
    if (!isRunning(sale) || attempt?.key !== key) {
      if (outcome.kind === 'recorded') reloadBuyer(outcome.sale.buyer.id);
      return;
    }
    const answered = next({ type: 'answer', key, outcome, now: Date.now() });
    const { sale: result } = answered;
    if (isRunning(result)) {
      change({ ...answered, isSending: false });
      return;
    }
    const isRecorded = result.at === 'recorded';
    const reason = result.at === 'refused' ? result.reason : null;
    if (isRecorded || reason === 'deleted') {
      change(emptyDraft(answered.cover, result));
      if (releaseBuyer()) reloadBuyer();
    } else {
      change({ ...answered, isSending: false, removed: null });
      reloadBuyer();
    }
    (isRecorded ? recordedSound : failedSound).play();
    if (reason === 'invalid') void takeOutGone();
  };

  const trySale = async (attempt: SaleAttempt, by: TillPerson) => {
    const outcome = await recordSale(attempt, by);
    if (outcome.kind === 'recorded') addSale(outcome.sale);
    settle(attempt, outcome);
  };

  const maySendAgain =
    draft.sale.at === 'checking' && !draft.sale.signIn && !draft.isSending && person !== null;
  useRepeat(maySendAgain ? CHECK_AGAIN_MS : null, () => {
    const current = latest();
    if (!person || current.isSending || current.sale.at !== 'checking') return;
    change({ ...current, isSending: true });
    void trySale(current.sale.attempt, person);
  });

  return {
    startSale: (cashierId, cashierName) => {
      const { order, attempt: previous, sale } = latest();
      if (!person || !buyer || order.lines.length === 0) return;
      const request = saleRequestOf(order, buyer.id, cashierId);
      const attempt = attemptFor(previous, request, crypto.randomUUID());
      const started = next({ type: 'send', attempt });
      if (started.sale === sale || started.sale.at !== 'recording') return;
      change({ ...started, attempt, cashierName: cashierName ?? null, isSending: true });
      void trySale(attempt, person);
    },
    stopChecking: () => {
      const { order, sale, cover } = latest();
      const { sale: stoppedAt } = next({ type: 'stop-checking' });
      if (!buyer || stoppedAt === sale) return;
      const stopped = { buyer: buyer.name, totalCents: cartTotalCents(order.lines) };
      change({ ...emptyDraft(cover, stoppedAt), stopped });
      releaseBuyer();
    },
  };
}
