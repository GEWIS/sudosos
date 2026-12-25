import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { onInvalidToken } from '../auth-events';
import { tillPersonFrom, tillRefusal, tillUserKey, type TillPerson } from '../domains/till-user';
import { unwrap, type ApiError } from '../http';
import { refreshSessionToken } from '../restore-session';
import { TILL_IDLE_MS } from './idle.pure';
import { useIdleTimer } from './use-idle-timer';

const RENEW_INTERVAL_MS = 30 * 60 * 1000;
const RETRY_INTERVAL_MS = 60 * 1000;

interface Visit {
  id: string;
  person: TillPerson;
}

function forgetVisit(client: QueryClient, userId: number, visitId: string): void {
  client.removeQueries({
    queryKey: tillUserKey(userId),
    predicate: ({ queryKey }) => queryKey[2] !== 'renew' || queryKey[3] === visitId,
  });
}

export function useTillPerson({
  lifetime,
  idleLockWaits = false,
  onIdle,
  onInvalidated,
}: {
  lifetime: 'idle' | 'renewed';
  idleLockWaits?: boolean;
  onIdle?: () => void;
  onInvalidated?: () => void;
}): {
  person: TillPerson | null;
  visitId: string | null;
  enter: (person: TillPerson) => void;
  leave: () => void;
  idleMsLeft: () => number | null;
} {
  const client = useQueryClient();
  const instanceId = useId();
  const visitCountRef = useRef(0);
  const visitRef = useRef<Visit | null>(null);
  const onIdleRef = useRef(onIdle);
  const onInvalidatedRef = useRef(onInvalidated);
  const [visit, setVisit] = useState<Visit | null>(null);

  useLayoutEffect(() => {
    onIdleRef.current = onIdle;
    onInvalidatedRef.current = onInvalidated;
  });

  const change = useCallback((next: Visit | null) => {
    visitRef.current = next;
    setVisit(next);
  }, []);

  const enter = useCallback(
    (person: TillPerson) => {
      visitCountRef.current += 1;
      change({ id: `${instanceId}${visitCountRef.current}`, person });
    },
    [change, instanceId],
  );

  const leave = useCallback(() => change(null), [change]);

  const visitId = visit?.id;
  const userId = visit?.person.user.id;

  useEffect(() => {
    if (visitId === undefined || userId === undefined) return;
    return () => forgetVisit(client, userId, visitId);
  }, [client, userId, visitId]);

  useEffect(
    () =>
      onInvalidToken((rejected) => {
        if (rejected !== null && rejected === visitRef.current?.person.token) {
          onInvalidatedRef.current?.();
          leave();
        }
      }),
    [leave],
  );

  const { msLeft: idleMsLeft } = useIdleTimer({
    enabled: visit !== null && lifetime === 'idle',
    idleMs: idleLockWaits ? Number.POSITIVE_INFINITY : TILL_IDLE_MS,
    visit: visitId,
    endsAt: visit?.person.endsAt,
    onIdle: () => {
      if (visitRef.current?.id === visitId) {
        leave();
        onIdleRef.current?.();
      }
    },
  });

  const renewing = visit !== null && lifetime === 'renewed';
  const { dataUpdatedAt: renewedAt, refetch } = useQuery<null, ApiError>({
    queryKey: [...tillUserKey(userId ?? 0), 'renew', visitId],
    queryFn: async ({ signal }) => {
      const sent = visitRef.current;
      if (sent === null || sent.id !== visitId) return null;
      const response = await unwrap(refreshSessionToken(sent.person.token, signal));
      if (signal.aborted || visitRef.current !== sent) return null;
      const person = tillPersonFrom(response, Date.now());
      if (tillRefusal(person) === null) change({ id: sent.id, person });
      else leave();
      return null;
    },
    enabled: renewing,
    initialData: null,
    staleTime: RENEW_INTERVAL_MS,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    refetchInterval: (query) =>
      query.state.status === 'error' ? RETRY_INTERVAL_MS : RENEW_INTERVAL_MS,
    refetchIntervalInBackground: true,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    if (!renewing) return;
    const renewWhenOld = () => {
      if (Date.now() - renewedAt >= RENEW_INTERVAL_MS) void refetch({ cancelRefetch: false });
    };
    window.addEventListener('focus', renewWhenOld);
    return () => window.removeEventListener('focus', renewWhenOld);
  }, [renewing, renewedAt, refetch]);

  return { person: visit?.person ?? null, visitId: visit?.id ?? null, enter, leave, idleMsLeft };
}
