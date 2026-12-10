export {
  INVALID_TOKEN_MESSAGE,
  onInvalidToken,
  rejectedToken,
  shouldLogoutOnInvalidToken,
} from './auth-events';
export { apiClient, configureApiClient, type ConfigureApiClientOptions } from './client-setup';
export {
  pingQueryOptions,
  resolveAcceptTosFailure,
  shouldRefreshQrStatus,
  signInLocally,
  signInWithGewisLdap,
  signInWithGewisweb,
  TermsVersionChangedError,
  toGewiswebPublicToken,
  useAcceptTermsOfService,
  useConfirmQrSession,
  useGewisLdapLogin,
  useGewiswebPublicToken,
  useLatestTermsOfService,
  useLocalLogin,
  useLogout,
  useMaintenance,
  usePing,
  useQrSessionStatus,
  useRequestPasswordReset,
  useResetPasswordWithToken,
} from './domains/auth';
export type {
  AuthenticationResponse,
  QrStatusResponse,
  ServerStatusResponse,
  TermsOfServiceResponse,
} from './generated/types.gen';
export {
  ApiError,
  applyRotatedTokenHeader,
  toApiError,
  unwrap,
  type SdkResult,
} from './http';
export type { QueryClient } from '@tanstack/react-query';
export { createSudososQueryClient, shouldRetryQuery } from './query-client';
export {
  can,
  type PermissionEntry,
  type RbacAction,
  type RbacRelation,
} from './rbac';
export { restoreSession, type RestoreSessionOptions } from './restore-session';
export { isSessionScopedQuery } from './session-queries';
export {
  MaintenanceModeError,
  SessionProvider,
  SudososApiProvider,
  useSession,
  type SessionContextValue,
  type SessionProviderProps,
  type SudososApiProviderProps,
} from './session';
export {
  flattenPermissions,
  hydrateSessionIfCurrent,
  mayKeepSessionDuringMaintenance,
  readStoredSession,
  sessionFromAuthResponse,
  sessionFromToken,
  sessionStatus,
  shouldHydrateSession,
  type SessionState,
  type SessionStatus,
  type SessionUser,
} from './session-state';
export {
  clearTokenInStorage,
  decodeSudososToken,
  getTokenFromStorage,
  getValidToken,
  isTokenExpired,
  parseToken,
  setTokenInStorage,
  shouldApplyRotatedToken,
  type DecodedSudososToken,
  type TermsOfServiceStatus,
  type StoredToken,
  type TokenKey,
} from './token';
