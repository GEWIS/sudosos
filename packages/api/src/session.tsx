import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { configureApiClient } from './client-setup';
import { createSudososQueryClient } from './query-client';
import { can as evaluatePermission, type PermissionEntry, type RbacAction, type RbacRelation } from './rbac';
import {
  clearTokenInStorage,
  decodeSudososToken,
  getValidToken,
  setTokenInStorage,
  type TokenKey,
} from './token';

export interface SessionUser {
  id: number;
  firstName?: string;
  lastName?: string;
  nickname?: string;
}

export interface SessionState {
  token: string | null;
  user: SessionUser | null;
  permissions: readonly PermissionEntry[];
  acceptedToS: boolean;
}

export interface SessionContextValue extends SessionState {
  isAuthenticated: boolean;
  can: (
    action: RbacAction,
    relation: RbacRelation | readonly RbacRelation[],
    resource: string,
    attribute?: string,
  ) => boolean;
  setSession: (next: {
    token: string;
    user?: SessionUser;
    permissions?: readonly PermissionEntry[];
    acceptedToS?: boolean;
  }) => void;
  logout: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function readInitialSession(tokenKey: TokenKey): SessionState {
  const token = getValidToken(tokenKey);
  if (!token) {
    return { token: null, user: null, permissions: [], acceptedToS: true };
  }
  try {
    const decoded = decodeSudososToken(token);
    return {
      token,
      user: decoded.user ? { ...decoded.user } : null,
      permissions: [],
      acceptedToS: true,
    };
  } catch {
    clearTokenInStorage(tokenKey);
    return { token: null, user: null, permissions: [], acceptedToS: true };
  }
}

export interface SessionProviderProps {
  children: ReactNode;
  tokenKey?: TokenKey;
  initialState?: Partial<SessionState>;
}

export function SessionProvider({
  children,
  tokenKey = 'jwt_token',
  initialState,
}: SessionProviderProps) {
  const [state, setState] = useState<SessionState>(() => ({
    ...readInitialSession(tokenKey),
    ...initialState,
  }));

  const setSession = useCallback<SessionContextValue['setSession']>(
    ({ token, user, permissions = [], acceptedToS = true }) => {
      setTokenInStorage(token, tokenKey);
      const resolvedUser = user ?? decodeSudososToken(token).user ?? null;
      setState({
        token,
        user: resolvedUser ? { ...resolvedUser } : null,
        permissions,
        acceptedToS,
      });
    },
    [tokenKey],
  );

  const logout = useCallback(() => {
    clearTokenInStorage(tokenKey);
    setState({ token: null, user: null, permissions: [], acceptedToS: true });
  }, [tokenKey]);

  const canCheck = useCallback<SessionContextValue['can']>(
    (action, relation, resource, attribute) =>
      evaluatePermission(state.permissions, action, relation, resource, attribute),
    [state.permissions],
  );

  const value = useMemo<SessionContextValue>(
    () => ({
      ...state,
      isAuthenticated: state.token !== null,
      can: canCheck,
      setSession,
      logout,
    }),
    [state, canCheck, setSession, logout],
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
}

export function SudososApiProvider({
  children,
  queryClient,
  tokenKey = 'jwt_token',
  baseUrl = '/api/v1',
}: SudososApiProviderProps & { baseUrl?: string }) {
  const [client] = useState(() => {
    configureApiClient({ baseUrl, tokenKey });
    return queryClient ?? createSudososQueryClient();
  });
  return (
    <QueryClientProvider client={client}>
      <SessionProvider tokenKey={tokenKey}>{children}</SessionProvider>
    </QueryClientProvider>
  );
}
