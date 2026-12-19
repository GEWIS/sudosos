export {
  INVALID_TOKEN_MESSAGE,
  onInvalidToken,
  onTokenRotated,
  rejectedToken,
  shouldLogoutOnInvalidToken,
} from './auth-events';
export {
  activeOrgans,
  canOpenAccessControl,
  canOpenBackoffice,
  canOpenCatalog,
  canOpenDebtAndFines,
  canOpenFinancialReporting,
  canOpenInvoices,
  canOpenMemberPayouts,
  canOpenOperations,
  canOpenPaymentRequests,
  canOpenPointsOfSale,
  canOpenSellerSettlements,
  canOpenTransactionsTransfers,
  canOpenUsers,
  hasAnyBackofficeCapability,
  isBackofficeSession,
  type BackofficeAccessInput,
  type CanCheck,
} from './backoffice-access';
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
  isSameSessionRotation,
  mayKeepSessionDuringMaintenance,
  readStoredSession,
  reconcileSessionWithStorage,
  resolveHydrationStatus,
  sessionFromAuthResponse,
  sessionFromToken,
  sessionStatus,
  shouldHydrateSession,
  shouldLogoutClearStorage,
  syncSessionWithStorage,
  type HydrationStatus,
  type SessionState,
  type SessionStatus,
  type SessionUser,
  type StorageSyncAction,
  type SyncSessionWithStorageOptions,
} from './session-state';
export {
  clearTokenInStorage,
  decodeSudososToken,
  getTokenFromStorage,
  getValidToken,
  hasSameSessionClaims,
  isTokenExpired,
  parseToken,
  setTokenInStorage,
  shouldApplyRotatedToken,
  type DecodedSudososToken,
  type SessionOrgan,
  type TermsOfServiceStatus,
  type StoredToken,
  type TokenKey,
} from './token';
export {
  useOrganSettings,
  useSaveBetaPreference,
  useSaveOrganSettings,
  useSaveThemeChoice,
  useSessionTheme,
  useUserSettings,
  type SessionThemeState,
} from './domains/settings';
export {
  buildUnlockedThemeOptions,
  resolveThemeChoice,
  unlockedOrganThemes,
  type OrganThemeTier,
  type ResolvedThemeResult,
  type ThemeSwatchOption,
  type UnlockedOrganTheme,
} from './theme-resolution';
export type {
  OrganBrandingResponse,
  OrganSettingsResponse,
  PatchOrganSettingsRequest,
  ThemeChoice,
  UserSettingsResponse,
} from './generated/types.gen';
export { useBalance } from './domains/balance';
export {
  LEDGER_PAGE_SIZE,
  RECENT_ACTIVITY_SIZE,
  useLedgerPage,
  useRecentActivity,
  useTransactionDetail,
  useTransferDetail,
  type LedgerPageParams,
} from './domains/activity';
export {
  useCreateDeposit,
  useDepositReceipt,
  useProcessingDeposits,
  useRefreshWallet,
  useStripeConfig,
} from './domains/stripe';
export type {
  BaseTransactionResponse,
  BaseUserResponse,
  DineroObjectResponse,
  FinancialMutationResponse,
  PaginatedFinancialMutationResponse,
  StripePublicKeyResponse,
  TransactionResponse,
  TransferResponse,
} from './generated/types.gen';
export {
  isNoCardLinked,
  pickEmailPreferences,
  useChangePassword,
  useChangePin,
  useEmailPreferences,
  useProfile,
  useSetConsent,
  useSetEmailPreference,
  useTosStatus,
  useUnlinkCard,
  type EmailPreferences,
} from './domains/profile';
export type {
  BaseUserNotificationPreferenceResponse,
  UserResponse,
} from './generated/types.gen';
