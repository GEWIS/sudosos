import {
  useRecordSale,
  useReloadPointOfSale,
  type PosSale,
  type SaleAttempt,
  type SaleOutcome,
  type TillParting,
  type TillPerson,
} from '@sudosos/api';
import { useRepeat, useSound } from '@sudosos/ui';
import { useState } from 'react';
import { cartTotalCents } from './cart.pure';
import { emptyDraft, isRunning } from './draft.pure';
import { removeGone } from './order.pure';
import { attemptFor, saleRequestOf } from './sale-request.pure';
import type { Buyer } from './useCheckout';
import type { Drafts } from './useDraft';

const CHECK_AGAIN_MS = 3_000;
const GIVE_UP_POLL_MS = 500;

function selfServiceLockParting(reason: string | null): TillParting | null {
  if (reason === 'terms' || reason === 'sign-in' || reason === 'maintenance') return reason;
  return null;
}

export function useSale({
  drafts: { draft, latest, change, next },
  posId,
  selfService,
  person,
  buyer,
  addSale,
  reloadBuyer,
  releaseBuyer,
  onLeave,
}: {
  drafts: Drafts;
  posId: number;
  selfService: boolean;
  person: TillPerson | null;
  buyer: Pick<Buyer, 'id' | 'name'> | null;
  addSale: (sale: PosSale) => void;
  reloadBuyer: (
    onlyForId?: number,
    onBalance?: (balanceCents: number | undefined) => void,
  ) => void;
  releaseBuyer: () => boolean;
  onLeave: (parting?: TillParting) => void;
}): {
  newBalanceCents: number | null;
  startSale: (cashierId: number, cashierName?: string) => void;
  refuseInvalid: (isPaying: () => boolean) => void;
  stopChecking: () => void;
} {
  const recordSale = useRecordSale();
  const reloadPointOfSale = useReloadPointOfSale(posId);
  const recordedSound = useSound('/sounds/sale-recorded.wav');
  const failedSound = useSound('/sounds/sale-failed.wav');
  const [newBalanceCents, setNewBalanceCents] = useState<number | null>(null);

  const takeOutGone = async (isPaying = () => false) => {
    const fresh = await reloadPointOfSale();
    const current = latest();
    if (isRunning(current.sale) || isPaying()) return;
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

  const refuseInvalid = (isPaying: () => boolean) => {
    change({ ...latest(), sale: { at: 'refused', reason: 'invalid' }, removed: null });
    failedSound.play();
    void takeOutGone(isPaying);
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
    const parting = selfService ? selfServiceLockParting(reason) : null;
    if (parting !== null) {
      change(emptyDraft(answered.cover, result));
      failedSound.play();
      onLeave(parting);
      return;
    }
    if (isRecorded || reason === 'deleted') {
      change(emptyDraft(answered.cover, result));
      if (releaseBuyer()) {
        reloadBuyer(undefined, (freshBalance) => {
          if (selfService && latest().sale.at === 'recorded' && freshBalance !== undefined) {
            setNewBalanceCents(freshBalance);
          }
        });
      }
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

  useRepeat(selfService && draft.sale.at === 'checking' ? GIVE_UP_POLL_MS : null, () => {
    const checked = next({ type: 'time', now: Date.now() });
    if (checked.sale.at !== 'unconfirmed') return;
    change(emptyDraft(checked.cover, checked.sale));
    onLeave('unconfirmed');
  });

  return {
    newBalanceCents: draft.sale.at === 'recorded' ? newBalanceCents : null,
    startSale: (cashierId, cashierName) => {
      const { order, attempt: previous, sale } = latest();
      if (!person || !buyer || order.lines.length === 0) return;
      const request = saleRequestOf(order, buyer.id, cashierId);
      const attempt = attemptFor(previous, request, crypto.randomUUID());
      const started = next({ type: 'send', attempt });
      if (started.sale === sale || started.sale.at !== 'recording') return;
      setNewBalanceCents(null);
      change({ ...started, attempt, cashierName: cashierName ?? null, isSending: true });
      void trySale(attempt, person);
    },
    refuseInvalid,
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
