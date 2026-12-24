import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { activeOrgans, type CanCheck } from '../backoffice-access';
import { fetchAllPages } from '../fetch-all-pages';
import {
  claimTillPairingSession,
  confirmTillPairing,
  createTillPairingSession,
  getAllPointsOfSale,
} from '../generated/sdk.gen';
import type {
  AuthenticationResponse,
  PointOfSaleResponse,
  TillPairingConfirmRequest,
  TillPairingErrorResponse,
  TillPairingSessionResponse,
} from '../generated/types.gen';
import { ApiError, unwrap } from '../http';
import { useSession, type SessionContextValue } from '../session';
import { TILL_PAIRING_QUERY_IDS } from '../session-queries';

export const CLAIM_INTERVAL_MS = 2_000;
export const PAIRING_RETRY_INTERVAL_MS = 10_000;

const PAIRING_SESSION_KEY = [{ _id: TILL_PAIRING_QUERY_IDS.session }] as const;

export type TillClaim =
  | { status: 'waiting' }
  | { status: 'ended' }
  | { status: 'approved'; response: AuthenticationResponse };

export async function claimTill({
  sessionId,
  deviceSecret,
}: Pick<TillPairingSessionResponse, 'sessionId' | 'deviceSecret'>): Promise<TillClaim> {
  try {
    const data = await unwrap(
      claimTillPairingSession({ path: { sessionId }, body: { deviceSecret } }),
    );
    return 'token' in data ? { status: 'approved', response: data } : { status: 'waiting' };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 410)) {
      return { status: 'ended' };
    }
    throw error;
  }
}

export function tillPairingSessionOptions() {
  return queryOptions<TillPairingSessionResponse, ApiError>({
    queryKey: PAIRING_SESSION_KEY,
    queryFn: ({ signal }) => unwrap(createTillPairingSession({ signal })),
    staleTime: Infinity,
    gcTime: 0,
    networkMode: 'always',
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: (query) =>
      query.state.status === 'error' ? PAIRING_RETRY_INTERVAL_MS : false,
    refetchIntervalInBackground: true,
  });
}

export function tillClaimOptions(
  client: QueryClient,
  { setSession }: Pick<SessionContextValue, 'setSession'>,
  pairing: TillPairingSessionResponse | undefined,
) {
  return queryOptions<TillClaim['status'], ApiError>({
    queryKey: [{ _id: TILL_PAIRING_QUERY_IDS.claim, sessionId: pairing?.sessionId }],
    queryFn: async () => {
      if (!pairing) return 'waiting';
      const claim = await claimTill(pairing);
      if (claim.status === 'approved') setSession(claim.response);
      if (claim.status === 'ended') void client.invalidateQueries({ queryKey: PAIRING_SESSION_KEY });
      return claim.status;
    },
    enabled: pairing !== undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    refetchInterval: (query) =>
      query.state.data === 'ended' || query.state.data === 'approved' ? false : CLAIM_INTERVAL_MS,
    refetchIntervalInBackground: true,
  });
}

export type TillPairingState =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'ready'; code: string; pairUrl: string };

export function useTillPairingSession(): TillPairingState {
  const client = useQueryClient();
  const session = useSession();
  const pairing = useQuery(tillPairingSessionOptions());
  const claim = useQuery(tillClaimOptions(client, session, pairing.data));
  if (pairing.isError) return { state: 'failed' };
  if (!pairing.data || claim.data === 'ended') return { state: 'loading' };
  return { state: 'ready', code: pairing.data.code, pairUrl: pairing.data.pairUrl };
}

export function mayPairTill(
  { user, organs, can }: Pick<SessionContextValue, 'user' | 'organs'> & { can: CanCheck },
  ownerId: number,
): boolean {
  if (can('authenticate', 'all', 'User', 'pointOfSale')) return true;
  if (user?.id === ownerId) return can('authenticate', 'own', 'User', 'pointOfSale');
  return (
    activeOrgans(organs).some((organ) => organ.id === ownerId) &&
    can('authenticate', 'organ', 'User', 'pointOfSale')
  );
}

export function usePairableTills() {
  const session = useSession();
  const mayList = session.can('get', 'all', 'PointOfSale', '*');
  const query = useQuery<PointOfSaleResponse[], ApiError>({
    queryKey: ['till-pairing', 'pairable-tills', session.user?.id],
    queryFn: ({ signal }) =>
      fetchAllPages((take, skip) => unwrap(getAllPointsOfSale({ query: { take, skip }, signal }))),
    enabled: mayList,
    staleTime: 0,
  });
  return {
    tills: mayList
      ? query.data?.filter((till) => mayPairTill(session, till.owner.id))
      : session.hydrated
        ? []
        : undefined,
    isError: query.isError,
    isFetching: query.isFetching,
    refetch: query.refetch,
  };
}

export type TillPairingFailure =
  | 'wrong-code'
  | 'session-ended'
  | 'already-approved'
  | 'till-not-found'
  | 'forbidden'
  | 'maintenance'
  | 'network'
  | 'unknown';

const FAILURE_BY_CODE: Partial<Record<TillPairingErrorResponse['code'], TillPairingFailure>> = {
  INVALID_CODE: 'wrong-code',
  SESSION_NOT_FOUND: 'session-ended',
  SESSION_EXPIRED: 'session-ended',
  SESSION_CLOSED: 'session-ended',
  SESSION_ALREADY_APPROVED: 'already-approved',
  POS_NOT_FOUND: 'till-not-found',
};

export function tillPairingFailure(error: unknown): TillPairingFailure {
  if (!(error instanceof ApiError)) return 'unknown';
  const { status, details } = error;
  if (status === 0) return 'network';
  if (status === 403) return 'forbidden';
  if (status === 503) return 'maintenance';
  if (typeof details !== 'object' || details === null || !('code' in details)) return 'unknown';
  return FAILURE_BY_CODE[details.code as TillPairingErrorResponse['code']] ?? 'unknown';
}

export function usePairTill() {
  return useMutation<unknown, ApiError, TillPairingConfirmRequest>({
    mutationFn: (body) => unwrap(confirmTillPairing({ body })),
    networkMode: 'always',
  });
}
