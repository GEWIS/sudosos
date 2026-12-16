import type { TransferResponse } from '@sudosos/api';
import { ACCOUNT_ID, alex, transfer } from '../detail.fixtures';

export const invoice = (state: 'SENT' | 'DELETED') =>
  ({
    id: 9,
    reference: 'INV-12',
    description: 'Annual invoice',
    currentState: { state, changedBy: alex },
  }) as never;

export const fineDescription = 'Fine for balance of €-12.34 on 12/3/2026.';

export const fineTransfer = (id: number, extra: Partial<TransferResponse> = {}) =>
  transfer(id, {
    to: undefined,
    from: { id: ACCOUNT_ID } as never,
    fine: { id: 1 } as never,
    description: fineDescription,
    ...extra,
  });
