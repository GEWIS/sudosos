import type { QueryKey } from '@tanstack/react-query';
import {
  getAllOpenBannersQueryKey,
  getGewisWebPublicQueryKey,
  getLatestTermsOfServiceQueryKey,
  getServiceMessageQueryKey,
  pingQueryKey,
} from './generated/@tanstack/react-query.gen';

export const TILL_PAIRING_QUERY_IDS = {
  session: 'tillPairingSession',
  claim: 'tillPairingClaim',
} as const;

export const ALCOHOL_TIME_QUERY_ID = 'alcoholTime';
export const CHECKOUT_STATE_QUERY_ID = 'publicCheckoutState';
const PUBLIC_PAYMENT_REQUEST_QUERY_ID = 'getPublicPaymentRequest';

const SESSION_INDEPENDENT_QUERY_IDS: ReadonlySet<string> = new Set([
  pingQueryKey()[0]._id,
  getLatestTermsOfServiceQueryKey()[0]._id,
  getGewisWebPublicQueryKey()[0]._id,
  getAllOpenBannersQueryKey()[0]._id,
  getServiceMessageQueryKey()[0]._id,
  PUBLIC_PAYMENT_REQUEST_QUERY_ID,
  CHECKOUT_STATE_QUERY_ID,
  ALCOHOL_TIME_QUERY_ID,
  ...Object.values(TILL_PAIRING_QUERY_IDS),
]);

export function isSessionScopedQuery(queryKey: QueryKey): boolean {
  const [first] = queryKey;
  const id = typeof first === 'object' && first !== null && '_id' in first ? first._id : undefined;
  return typeof id !== 'string' || !SESSION_INDEPENDENT_QUERY_IDS.has(id);
}
