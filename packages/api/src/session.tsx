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
import { onInvalidToken, shouldLogoutOnInvalidToken } from './auth-events';
import { configureApiClient } from './client-setup';
import { pingOptions } from './generated/@tanstack/react-query.gen';
import { refreshToken } from './generated/sdk.gen';
import type { AuthenticationResponse } from './generated/types.gen';
import { unwrap } from './http';
import { createSudososQueryClient } from './query-client';
import { can as evaluatePermission, type RbacAction, type RbacRelation } from './rbac';
import { isSessionScopedQuery } from './session-queries';
import {
  ANONYMOUS_SESSION,
  hydrateSessionIfCurrent,
  mayKeepSessionDuringMaintenance,
  readStoredSession,
  sessionFromAuthResponse,
  sessionStatus,
  shouldHydrateSession,
  type SessionState,
  type SessionStatus,
} from './session-state';
import { clearTokenInStorage, getTokenFromStorage, setTokenInStorage, type TokenKey } from './token';

/** A login succeeded, but maintenance mode is on and the account cannot override it. */
export class MaintenanceModeError extends Error {
  public constructor() {
    super('SudoSOS is in maintenance mode.');
    this.name = 'MaintenanceModeError';
  }
}

export interface SessionContextValue extends SessionState {
  status: SessionStatus;
  can: (
    action: RbacAction,
    relation: RbacRelation | readonly RbacRelation[],
    resource: string,
    attribute?: string,
  ) => boolean;
  /** Store a login or refresh response and drop cached data of the previous identity. */
  setSession: (response: AuthenticationResponse) => SessionState;
  /**
   * Finish a login. Logins are allowed during maintenance, but only tokens with
   * `overrideMaintenance` can use them, so other tokens are refused with `MaintenanceModeError`.
   */
  enterSession: (response: AuthenticationResponse) => Promise<SessionState>;
  /** Forget the token and session-scoped cached queries. The backend has no logout endpoint. */
  logout: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export interface SessionProviderProps {
  children: ReactNode;
  tokenKey?: TokenKey;
  /** The response `restoreSession` returned, so roles and permissions are known at once. */
  initialSession?: AuthenticationResponse | null;
  /** Called after every session change. Apps re-run their route guards here. */
  onSessionChange?: (state: SessionState) => void;
}

export function SessionProvider({
  children,
  tokenKey = 'jwt_token',
  initialSession,
  onSessionChange,
}: SessionProviderProps) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<SessionState>(() =>
    initialSession ? sessionFromAuthResponse(initialSession) : readStoredSession(tokenKey),
  );
  const sessionGenerationRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const setSession = useCallback<SessionContextValue['setSession']>(
    (response) => {
      sessionGenerationRef.current += 1;
      const next = sessionFromAuthResponse(response);
      setTokenInStorage(response.token, tokenKey);
      queryClient.removeQueries({ predicate: (query) => isSessionScopedQuery(query.queryKey) });
      setState(next);
      onSessionChange?.(next);
      return next;
    },
    [tokenKey, queryClient, onSessionChange],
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
    sessionGenerationRef.current += 1;
    clearTokenInStorage(tokenKey);
    // Render the signed-out state before clearing the cache: signed-in screens unmount first,
    // so their queries do not refetch without a token. Public queries (like `/ping`) stay intact.
    flushSync(() => setState(ANONYMOUS_SESSION));
    queryClient.removeQueries({ predicate: (query) => isSessionScopedQuery(query.queryKey) });
    onSessionChange?.(ANONYMOUS_SESSION);
  }, [tokenKey, queryClient, onSessionChange]);

  useEffect(
    () =>
      onInvalidToken((rejected) => {
        const storedToken = getTokenFromStorage(tokenKey)?.token ?? null;
        if (shouldLogoutOnInvalidToken({ rejected, storedToken, activeToken: state.token })) {
          logout();
        }
      }),
    [tokenKey, state.token, logout],
  );

  // If boot `/refreshToken` failed transiently (503 or network), re-hydrate once connectivity,
  // focus, or maintenance recovery allows it so `can(...)` does not stay false until hard reload.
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
  useQuery({
    queryKey: ['session', 'hydrate', state.token] as const,
    queryFn: ({ signal }) =>
      hydrateSessionIfCurrent({
        getGeneration: () => sessionGenerationRef.current,
        isCancelled: () => signal.aborted || !mountedRef.current,
        hasStoredToken: () => getTokenFromStorage(tokenKey) !== null,
        refresh: () => unwrap(refreshToken()),
        apply: setSession,
      }),
    enabled: hydrateEnabled,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  const canCheck = useCallback<SessionContextValue['can']>(
    (action, relation, resource, attribute) =>
      evaluatePermission(state.permissions, action, relation, resource, attribute),
    [state.permissions],
  );

  const value = useMemo<SessionContextValue>(
    () => ({
      ...state,
      status: sessionStatus(state),
      can: canCheck,
      setSession,
      enterSession,
      logout,
    }),
    [state, canCheck, setSession, enterSession, logout],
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
}

export function SudososApiProvider({
  children,
  queryClient,
  tokenKey = 'jwt_token',
  baseUrl = '/api/v1',
  initialSession,
  onSessionChange,
}: SudososApiProviderProps) {
  const [client] = useState(() => {
    configureApiClient({ baseUrl, tokenKey });
    return queryClient ?? createSudososQueryClient();
  });
  return (
    <QueryClientProvider client={client}>
      <SessionProvider
        initialSession={initialSession}
        onSessionChange={onSessionChange}
        tokenKey={tokenKey}
      >
        {children}
      </SessionProvider>
    </QueryClientProvider>
  );
}
