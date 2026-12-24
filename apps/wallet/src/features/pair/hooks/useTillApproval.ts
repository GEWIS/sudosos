import { tillPairingFailure, usePairTill, type TillPairingFailure } from '@sudosos/api';
import { useState } from 'react';
import { endsLinkedSession } from './pair-failure.pure';
import type { PairFormValues } from './pair-form.pure';
import type { PairableTill } from './till-groups.pure';

export interface ApprovedTill {
  name: string;
  selfService: boolean;
}

export interface TillApprovalOptions {
  linkedSessionId: string | undefined;
  tills: readonly PairableTill[];
  onTillGone: () => void;
}

export function useTillApproval({ linkedSessionId, tills, onTillGone }: TillApprovalOptions) {
  const { mutateAsync } = usePairTill();
  const [sessionId, setSessionId] = useState(linkedSessionId);
  const [approvedTill, setApprovedTill] = useState<ApprovedTill | null>(null);

  const approve = async ({ tillId, code }: PairFormValues): Promise<TillPairingFailure | null> => {
    try {
      await mutateAsync({ code, pointOfSaleId: tillId, ...(sessionId ? { sessionId } : {}) });
    } catch (error) {
      const failure = tillPairingFailure(error);
      if (endsLinkedSession(failure)) setSessionId(undefined);
      if (failure === 'till-not-found') onTillGone();
      return failure;
    }
    const till = tills.find((entry) => entry.id === tillId);
    setApprovedTill({ name: till?.name ?? '', selfService: till?.useAuthentication ?? true });
    return null;
  };

  return { approve, approvedTill };
}
