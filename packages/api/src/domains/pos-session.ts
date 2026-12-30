import { queryOptions, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { pingOptions } from '../generated/@tanstack/react-query.gen';
import { ping as sendPing } from '../generated/sdk.gen';
import type { AuthenticationResponse, PointOfSaleWithContainersResponse } from '../generated/types.gen';
import { ApiError, unwrap } from '../http';
import { refreshSessionToken } from '../restore-session';
import { useSession, type SessionContextValue } from '../session';
import type { HydrationStatus } from '../session-state';
import { clearTokenInStorage, decodeSudososToken, getTokenFromStorage, isTokenExpired } from '../token';
import { withAnswerLimit } from './answer-limit';
import { syncHomeTillToken } from './home-till';
import { pointOfSaleDetailOptions } from './points-of-sale';

export const TILL_PING_INTERVAL_MS = 10_000;
const PING_ANSWER_LIMIT_MS = 5_000;
export const TILL_RELOAD_INTERVAL_MS = 60_000;
export const TILL_RENEW_INTERVAL_MS = 12 * 60 * 60 * 1000;

export type PosSession =
  | { state: 'unpaired'; lostPairing: boolean }
  | { state: 'checking' | 'failed' | 'offline' | 'maintenance' }
  | { state: 'paired'; pointOfSale: PointOfSaleWithContainersResponse };

export interface PosSessionInput {
  token: string | null;
  hadToken: boolean;
  hydrationStatus: HydrationStatus;
  offline: boolean;
  maintenanceMode: boolean;
  pointOfSale: PointOfSaleWithContainersResponse | undefined;
  pointOfSaleFailed: boolean;
}

export function resolvePosSession(input: PosSessionInput): PosSession {
  if (input.offline) return { state: 'offline' };
  if (input.maintenanceMode) return { state: 'maintenance' };
  if (input.token === null) return { state: 'unpaired', lostPairing: input.hadToken };
  if (input.pointOfSale) return { state: 'paired', pointOfSale: input.pointOfSale };
  if (input.hydrationStatus === 'error' || input.pointOfSaleFailed) return { state: 'failed' };
  return { state: 'checking' };
}

export function pointOfSaleIdOf(token: string | null): number | undefined {
  return token === null ? undefined : decodeSudososToken(token).user?.pointOfSale?.id;
}

function clearExpiredTillToken(): void {
  const stored = getTokenFromStorage('pos_jwt_token');
  if (stored && isTokenExpired(Number(stored.expires))) clearTokenInStorage('pos_jwt_token');
}

export async function renewTillToken(
  { updateSessionClaims }: Pick<SessionContextValue, 'updateSessionClaims'>,
): Promise<string | null> {
  const sent = getTokenFromStorage('pos_jwt_token')?.token;
  if (!sent) return null;
  const fresh: AuthenticationResponse = await unwrap(refreshSessionToken(sent));
  if (getTokenFromStorage('pos_jwt_token')?.token !== sent) return null;
  const updated = updateSessionClaims(fresh).token;
  syncHomeTillToken(fresh.token);
  return updated;
}

export function tillRenewalOptions(session: Pick<SessionContextValue, 'updateSessionClaims'>) {
  return queryOptions<string | null, ApiError>({
    queryKey: ['pos-session', 'renew'],
    queryFn: () => renewTillToken(session),
    initialData: null,
    staleTime: TILL_RENEW_INTERVAL_MS,
    refetchInterval: (query) =>
      query.state.status === 'error' ? TILL_RELOAD_INTERVAL_MS : TILL_RENEW_INTERVAL_MS,
    refetchIntervalInBackground: true,
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: false,
  });
}

export function useRefreshTillToken(): () => Promise<boolean> {
  const { updateSessionClaims } = useSession();
  return useCallback(async () => {
    try {
      return (await renewTillToken({ updateSessionClaims })) !== null;
    } catch {
      return false;
    }
  }, [updateSessionClaims]);
}

export function usePosSession(): { posSession: PosSession; unpair: () => void } {
  const session = useSession();
  const { logout } = session;
  const [hadToken, setHadToken] = useState(() => getTokenFromStorage('pos_jwt_token') !== null);
  if (session.token !== null && !hadToken) setHadToken(true);

  useEffect(() => {
    if (session.token === null) clearExpiredTillToken();
  }, [session.token]);

  const unpair = useCallback(() => {
    logout();
    setHadToken(false);
  }, [logout]);

  const ping = useQuery({
    ...pingOptions(),
    queryFn: () =>
      withAnswerLimit(PING_ANSWER_LIMIT_MS, (signal) => unwrap(sendPing({ signal }))),
    networkMode: 'always',
    refetchOnReconnect: 'always',
    refetchInterval: TILL_PING_INTERVAL_MS,
    refetchIntervalInBackground: true,
  });

  const pointOfSaleId = session.hydrated ? pointOfSaleIdOf(session.token) : undefined;
  const pointOfSale = useQuery({
    ...pointOfSaleDetailOptions(pointOfSaleId ?? 0),
    enabled: pointOfSaleId !== undefined,
    refetchInterval: (query) =>
      query.state.status === 'error' ? TILL_PING_INTERVAL_MS : TILL_RELOAD_INTERVAL_MS,
    refetchIntervalInBackground: true,
  });

  useQuery({ ...tillRenewalOptions(session), enabled: session.hydrated });

  const posSession = resolvePosSession({
    token: session.token,
    hadToken,
    hydrationStatus: session.hydrationStatus,
    offline: ping.errorUpdatedAt > ping.dataUpdatedAt,
    maintenanceMode: ping.data?.maintenanceMode === true,
    pointOfSale: pointOfSaleId === undefined ? undefined : pointOfSale.data,
    pointOfSaleFailed: pointOfSale.isError,
  });
  return { posSession, unpair };
}
