import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import {
  QueryClientProvider,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  onInvalidToken,
  onSessionClaimsChanged,
  onTokenRotated,
  registerSessionBridge,
  shouldLogoutOnInvalidToken,
} from './auth-events';
import { configureApiClient } from './client-setup';
import { pingOptions } from './generated/@tanstack/react-query.gen';
import type { AuthenticationResponse } from './generated/types.gen';
import { unwrap } from './http';
import { createSudososQueryClient } from './query-client';
import { can as evaluatePermission, type RbacAction, type RbacRelation } from './rbac';
import { refreshSessionToken } from './restore-session';
import { isSessionScopedQuery } from './session-queries';
import {
  ANONYMOUS_SESSION,
  hydrateSessionIfCurrent,
  mayKeepSessionDuringMaintenance,
  readStoredSession,
  resolveHydrationStatus,
  sessionFromAuthResponse,
  sessionStatus,
  shouldHydrateSession,
  shouldLogoutClearStorage,
  syncSessionWithStorage,
  type HydrationStatus,
  type SessionState,
  type SessionStatus,
} from './session-state';
import {
  clearTokenInStorage,
  getTokenFromStorage,
  getValidToken,
  setTokenInStorage,
  shouldApplyRotatedToken,
  type TokenKey,
} from './token';

export class MaintenanceModeError extends Error {
  public constructor() {
    super('SudoSOS is in maintenance mode.');
    this.name = 'MaintenanceModeError';
  }
}

export interface SessionContextValue extends SessionState {
  status: SessionStatus;
  hydrationStatus: HydrationStatus;
  retryHydration: () => void;
  can: (
    action: RbacAction,
    relation: RbacRelation | readonly RbacRelation[],
    resource: string,
    attribute?: string,
  ) => boolean;
  setSession: (response: AuthenticationResponse) => SessionState;
  updateSessionClaims: (response: AuthenticationResponse) => SessionState;
  enterSession: (response: AuthenticationResponse) => Promise<SessionState>;
  logout: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export interface SessionProviderProps {
  children: ReactNode;
  tokenKey?: TokenKey;
  initialSession?: AuthenticationResponse | null;
  onSessionChange?: (state: SessionState) => void;
  hydrationRetryIntervalMs?: number;
}

export function SessionProvider({
  children,
  tokenKey = 'jwt_token',
  initialSession,
  onSessionChange,
  hydrationRetryIntervalMs,
}: SessionProviderProps) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<SessionState>(() =>
    initialSession && initialSession.token === getTokenFromStorage(tokenKey)?.token
      ? sessionFromAuthResponse(initialSession)
      : readStoredSession(tokenKey),
  );
  const stateRef = useRef(state);
  const sessionGenerationRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const clearSessionQueries = useCallback(() => {
    queryClient.removeQueries({ predicate: (query) => isSessionScopedQuery(query.queryKey) });
  }, [queryClient]);

  const applyState = useCallback((next: SessionState, options?: { flush?: boolean }) => {
    stateRef.current = next;
    if (options?.flush) {
      flushSync(() => setState(next));
    } else {
      setState(next);
    }
  }, []);

  const syncFromStorage = useCallback(() => {
    if (!mountedRef.current) return;
    syncSessionWithStorage({
      tokenKey,
      getSession: () => stateRef.current,
      applyState,
      bumpGeneration: () => {
        sessionGenerationRef.current += 1;
      },
      clearSessionQueries,
      onSessionChange,
    });
  }, [tokenKey, applyState, clearSessionQueries, onSessionChange]);

  const setSession = useCallback<SessionContextValue['setSession']>(
    (response) => {
      sessionGenerationRef.current += 1;
      const next = sessionFromAuthResponse(response);
      setTokenInStorage(response.token, tokenKey);
      stateRef.current = next;
      clearSessionQueries();
      setState(next);
      onSessionChange?.(next);
      return next;
    },
    [tokenKey, clearSessionQueries, onSessionChange],
  );

  const updateSessionClaims = useCallback<SessionContextValue['updateSessionClaims']>(
    (response) => {
      if (response.user.id !== stateRef.current.user?.id) return setSession(response);
      sessionGenerationRef.current += 1;
      const next = sessionFromAuthResponse(response);
      setTokenInStorage(response.token, tokenKey);
      stateRef.current = next;
      setState(next);
      onSessionChange?.(next);
      return next;
    },
    [tokenKey, setSession, onSessionChange],
  );

  const enterSession = useCallback<SessionContextValue['enterSession']>(
    async (response) => {
      const candidate = sessionFromAuthResponse(response);
      if (!candidate.overrideMaintenance) {
        const { maintenanceMode } = await queryClient.fetchQuery({ ...pingOptions(), staleTime: 0 });
        if (!mayKeepSessionDuringMaintenance(maintenanceMode, candidate)) {
          throw new MaintenanceModeError();
        }
      }
      return setSession(response);
    },
    [queryClient, setSession],
  );

  const logout = useCallback(() => {
    const stored = readStoredSession(tokenKey);
    if (!shouldLogoutClearStorage(stateRef.current, stored)) {
      syncFromStorage();
      return;
    }
    sessionGenerationRef.current += 1;
    if (getTokenFromStorage(tokenKey) !== null) {
      clearTokenInStorage(tokenKey);
    }
    applyState(ANONYMOUS_SESSION, { flush: true });
    clearSessionQueries();
    onSessionChange?.(ANONYMOUS_SESSION);
  }, [tokenKey, applyState, clearSessionQueries, onSessionChange, syncFromStorage]);

  useEffect(() => {
    const unregisterBridge = registerSessionBridge(tokenKey, {
      getActiveToken: () => stateRef.current.token,
      syncFromStorage,
    });

    const unsubscribeRotation = onTokenRotated((key, rotated) => {
      if (key !== tokenKey) return;
      const current = stateRef.current;
      if (current.token && current.token !== rotated && shouldApplyRotatedToken(current.token, rotated)) {
        const next = { ...current, token: rotated };
        stateRef.current = next;
        setState(next);
      }
    });

    if (typeof window === 'undefined') {
      return () => {
        unregisterBridge();
        unsubscribeRotation();
      };
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.storageArea && event.storageArea !== localStorage) return;
      if (event.key !== null && event.key !== tokenKey) return;
      syncFromStorage();
    };

    const handleVisibility = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        syncFromStorage();
      }
    };

    const handleFocus = (event: FocusEvent) => {
      if (event.target !== window) return;
      syncFromStorage();
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener('visibilitychange', handleVisibility, { capture: true });
    window.addEventListener('focus', handleFocus, { capture: true });

    if (getValidToken(tokenKey) !== stateRef.current.token) {
      queueMicrotask(syncFromStorage);
    }

    return () => {
      unregisterBridge();
      unsubscribeRotation();
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('visibilitychange', handleVisibility, { capture: true });
      window.removeEventListener('focus', handleFocus, { capture: true });
    };
  }, [tokenKey, syncFromStorage]);

  useEffect(
    () =>
      onInvalidToken((rejected) => {
        const storedToken = getTokenFromStorage(tokenKey)?.token ?? null;
        if (shouldLogoutOnInvalidToken({ rejected, storedToken, activeToken: stateRef.current.token })) {
          logout();
        } else if (storedToken !== stateRef.current.token) {
          syncFromStorage();
        }
      }),
    [tokenKey, logout, syncFromStorage],
  );

  const claimsRefreshRef = useRef<Promise<unknown> | null>(null);

  useEffect(
    () =>
      onSessionClaimsChanged((key) => {
        const { token, hydrated } = stateRef.current;
        if (key !== tokenKey || claimsRefreshRef.current || !token || !hydrated) return;
        claimsRefreshRef.current = hydrateSessionIfCurrent({
          getGeneration: () => sessionGenerationRef.current,
          isCancelled: () => !mountedRef.current || stateRef.current.token !== token,
          token,
          tokenKey,
          refresh: (current) => unwrap(refreshSessionToken(current)),
          apply: updateSessionClaims,
        })
          .catch(() => null)
          .finally(() => {
            claimsRefreshRef.current = null;
          });
      }),
    [tokenKey, updateSessionClaims],
  );

  const needsHydration = state.token !== null && !state.hydrated;
  const ping = useQuery({
    ...pingOptions(),
    enabled: needsHydration,
    refetchOnMount: false,
  });
  const hydrateEnabled = shouldHydrateSession({
    token: state.token,
    hydrated: state.hydrated,
    maintenanceMode: ping.data?.maintenanceMode === true,
    overrideMaintenance: state.overrideMaintenance,
  });
  const hydrateQuery = useQuery({
    queryKey: ['session', 'hydrate', state.token] as const,
    queryFn: ({ signal }) =>
      hydrateSessionIfCurrent({
        getGeneration: () => sessionGenerationRef.current,
        isCancelled: () => signal.aborted || !mountedRef.current,
        token: state.token,
        tokenKey,
        refresh: (token) => unwrap(refreshSessionToken(token)),
        apply: setSession,
      }),
    enabled: hydrateEnabled,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: (query) =>
      query.state.status === 'error' ? (hydrationRetryIntervalMs ?? false) : false,
    refetchIntervalInBackground: true,
  });

  const hydrationStatus = resolveHydrationStatus({
    token: state.token,
    hydrated: state.hydrated,
    hydrateEnabled,
    isPending: hydrateQuery.isPending,
    isFetching: hydrateQuery.isFetching,
    isError: hydrateQuery.isError,
  });

  const { refetch: refetchHydration } = hydrateQuery;
  const retryHydration = useCallback(() => {
    void refetchHydration();
  }, [refetchHydration]);

  const canCheck = useCallback<SessionContextValue['can']>(
    (action, relation, resource, attribute) =>
      evaluatePermission(state.permissions, action, relation, resource, attribute),
    [state.permissions],
  );

  const value = useMemo<SessionContextValue>(
    () => ({
      ...state,
      status: sessionStatus(state),
      hydrationStatus,
      retryHydration,
      can: canCheck,
      setSession,
      updateSessionClaims,
      enterSession,
      logout,
    }),
    [
      state,
      hydrationStatus,
      retryHydration,
      canCheck,
      setSession,
      updateSessionClaims,
      enterSession,
      logout,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession() must be called inside <SudososApiProvider> or <SessionProvider>.');
  }
  return ctx;
}

export interface SudososApiProviderProps {
  children: ReactNode;
  queryClient?: QueryClient;
  tokenKey?: TokenKey;
  baseUrl?: string;
  initialSession?: SessionProviderProps['initialSession'];
  onSessionChange?: SessionProviderProps['onSessionChange'];
  hydrationRetryIntervalMs?: SessionProviderProps['hydrationRetryIntervalMs'];
}

export function SudososApiProvider({
  children,
  queryClient,
  tokenKey = 'jwt_token',
  baseUrl = '/api/v1',
  initialSession,
  onSessionChange,
  hydrationRetryIntervalMs,
}: SudososApiProviderProps) {
  const [client] = useState(() => {
    configureApiClient({ baseUrl, tokenKey });
    return queryClient ?? createSudososQueryClient();
  });
  return (
    <QueryClientProvider client={client}>
      <SessionProvider
        hydrationRetryIntervalMs={hydrationRetryIntervalMs}
        initialSession={initialSession}
        onSessionChange={onSessionChange}
        tokenKey={tokenKey}
      >
        {children}
      </SessionProvider>
    </QueryClientProvider>
  );
}
