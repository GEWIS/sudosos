import { ACCOUNT_ID, alex, money } from '../detail.fixtures';

export const settledRequest = {
  uuid: 'u-1',
  for: { id: ACCOUNT_ID, firstName: 'Sam', lastName: 'Smith' },
  createdBy: alex,
  amount: money(1500),
  expiresAt: '2026-12-20T00:00:00Z',
  status: 'PAID' as const,
  description: 'Drinks night',
  paidAt: '2026-12-14T10:30:00Z',
  fulfilledBy: alex,
};
