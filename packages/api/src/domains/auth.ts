import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  getGewisWebPublicQueryKey,
  getLatestTermsOfServiceQueryKey,
  getQrStatusQueryKey,
  pingQueryKey,
} from '../generated/@tanstack/react-query.gen';
import {
  acceptTos,
  confirmQrCode,
  getGewisWebPublic,
  getLatestTermsOfService,
  getQrStatus,
  getUserTos,
  gewisLdapAuthentication,
  gewisWebAuthentication,
  localAuthentication,
  ping,
  resetLocal,
  resetLocalWithToken,
} from '../generated/sdk.gen';
import type {
  AcceptTosRequest,
  ConfirmQrCodeData,
  GetGewisWebPublicResponse,
  GetLatestTermsOfServiceResponse,
  GetQrStatusResponse,
  GewisLdapAuthenticationData,
  LocalAuthenticationData,
  PingResponse,
  ResetLocalData,
  ResetLocalResponse,
  ResetLocalWithTokenData,
  ResetLocalWithTokenResponse,
  UserTosResponse,
} from '../generated/types.gen';
import { ApiError, toApiError, unwrap } from '../http';
import { refreshSessionToken } from '../restore-session';
import { MaintenanceModeError, useSession, type SessionContextValue } from '../session';
import { readStoredSession, type SessionState } from '../session-state';
import { getValidToken, shouldApplyRotatedToken } from '../token';

export class TermsVersionChangedError extends Error {
  public readonly currentVersion: string;

  public constructor(currentVersion: string) {
    super(`Terms of Service version ${currentVersion} replaced the version shown.`);
    this.name = 'TermsVersionChangedError';
    this.currentVersion = currentVersion;
  }
}

/**
 * What to do after `POST /users/acceptTos` answered `400`, given `GET /users/:id/tos`:
 * already accepted (a retry) -> refresh; another current version -> re-prompt; else fail.
 */
export function resolveAcceptTosFailure(
  tos: Pick<UserTosResponse, 'status' | 'currentVersion'>,
  submittedVersion: string,
): 'refresh' | 'version-changed' | 'error' {
  if (tos.status === 'ACCEPTED' || tos.status === 'NOT_REQUIRED') return 'refresh';
  if (tos.currentVersion !== submittedVersion) return 'version-changed';
  return 'error';
}

/**
 * `GET /authentication/gewisweb` answers an empty body when GEWIS Web is not configured, which
 * the generated client parses as `{}`. Only a non-empty string is an application token.
 */
export function toGewiswebPublicToken(data: unknown): string | null {
  return typeof data === 'string' && data.length > 0 ? data : null;
}

export function pingQueryOptions() {
  return queryOptions<PingResponse, ApiError>({
    queryKey: pingQueryKey(),
    queryFn: ({ signal }) => unwrap(ping({ signal })),
  });
}

/** `GET /ping`. A `503` from another endpoint refetches it, so maintenance shows up without a reload. */
export function usePing() {
  return useQuery(pingQueryOptions());
}

export function useMaintenance(): {
  active: boolean;
  blocksSession: boolean;
  isPending: boolean;
} {
  const { data, isPending } = usePing();
  const { overrideMaintenance } = useSession();
  const active = data?.maintenanceMode === true;
  return { active, blocksSession: active && !overrideMaintenance, isPending };
}

/** `GET /terms-of-service/latest`. Public, so the pre-ToS gate can load it. */
export function useLatestTermsOfService() {
  return useQuery<GetLatestTermsOfServiceResponse, ApiError>({
    queryKey: getLatestTermsOfServiceQueryKey(),
    queryFn: ({ signal }) => unwrap(getLatestTermsOfService({ signal })),
    staleTime: Infinity,
  });
}

export function useGewiswebPublicToken() {
  return useQuery<GetGewisWebPublicResponse, ApiError, string | null>({
    queryKey: getGewisWebPublicQueryKey(),
    queryFn: ({ signal }) => unwrap(getGewisWebPublic({ signal })),
    staleTime: Infinity,
    select: toGewiswebPublicToken,
  });
}

export function useQrSessionStatus(sessionId: string) {
  return useQuery<GetQrStatusResponse, ApiError>({
    queryKey: getQrStatusQueryKey({ path: { sessionId } }),
    queryFn: ({ signal }) => unwrap(getQrStatus({ path: { sessionId }, signal })),
    enabled: sessionId.length > 0,
    refetchOnWindowFocus: false,
  });
}

export async function signInLocally(
  session: Pick<SessionContextValue, 'enterSession'>,
  body: LocalAuthenticationData['body'],
): Promise<SessionState> {
  return session.enterSession(await unwrap(localAuthentication({ body })));
}

export async function signInWithGewisLdap(
  session: Pick<SessionContextValue, 'enterSession'>,
  body: GewisLdapAuthenticationData['body'],
): Promise<SessionState> {
  return session.enterSession(await unwrap(gewisLdapAuthentication({ body })));
}

/** `POST /authentication/local`. A wrong password, unknown or deleted account all give 403. */
export function useLocalLogin() {
  const { enterSession } = useSession();
  return useMutation<
    SessionState,
    ApiError | MaintenanceModeError,
    Pick<LocalAuthenticationData, 'body'>
  >({
    mutationFn: ({ body }) => signInLocally({ enterSession }, body),
  });
}

/** `POST /authentication/GEWIS/LDAP`: the GEWIS sign-in that keeps working during maintenance. */
export function useGewisLdapLogin() {
  const { enterSession } = useSession();
  return useMutation<
    SessionState,
    ApiError | MaintenanceModeError,
    Pick<GewisLdapAuthenticationData, 'body'>
  >({
    mutationFn: ({ body }) => signInWithGewisLdap({ enterSession }, body),
  });
}

/**
 * `POST /authentication/gewisweb`, for the callback route's loader: exchange the token GEWIS Web
 * returned for a session. The nonce must be the one sent to GEWIS Web. Invalidates `/ping` on a
 * `503` because loader calls bypass `MutationCache`.
 */
export async function signInWithGewisweb(
  session: Pick<SessionContextValue, 'enterSession'>,
  body: { token: string; nonce: string },
  queryClient?: QueryClient,
): Promise<SessionState> {
  try {
    return await session.enterSession(await unwrap(gewisWebAuthentication({ body })));
  } catch (error) {
    if (error instanceof ApiError && error.status === 503 && queryClient) {
      void queryClient.invalidateQueries({ queryKey: pingQueryKey() });
    }
    throw error;
  }
}

/** Follow only a sliding rotation issued by this request, never another login. */
function tokenAfterTermsRequest(sent: string, response?: Response): string | null {
  const stored = getValidToken();
  if (stored === sent) return sent;
  const rotated = response?.headers.get('Set-Authorization');
  return rotated && stored === rotated && shouldApplyRotatedToken(sent, rotated) ? rotated : null;
}

/** Accepting updates the database. Only the explicit refresh updates the JWT's ToS claims. */
export async function acceptTermsOfService(
  { user, setSession }: Pick<SessionContextValue, 'user' | 'setSession'>,
  body: AcceptTosRequest,
): Promise<SessionState | null> {
  // A retry can start with a token rotated by the first POST. Pin this submission to the
  // stored pre-ToS token of the member whose form is on screen.
  const { token, user: storedUser, acceptedToS } = readStoredSession();
  if (!token || !user || storedUser?.id !== user.id || acceptedToS !== 'NOT_ACCEPTED') return null;

  const accepted = await acceptTos({ body, headers: { Authorization: `Bearer ${token}` } });
  let current = tokenAfterTermsRequest(token, accepted.response);
  if (!current) return null;

  if (!accepted.response?.ok) {
    const error = toApiError(accepted.error, accepted.response);
    if (error.status !== 400) throw error;
    const tos = await getUserTos({
      path: { id: user.id },
      headers: { Authorization: `Bearer ${current}` },
      throwOnError: true,
    });
    current = tokenAfterTermsRequest(current, tos.response);
    if (!current) return null;
    const action = resolveAcceptTosFailure(tos.data, body.version);
    if (action === 'version-changed') throw new TermsVersionChangedError(tos.data.currentVersion);
    if (action === 'error') throw error;
  }

  const fresh = await unwrap(refreshSessionToken(current));
  return getValidToken() === current ? setSession(fresh) : null;
}

export function useAcceptTermsOfService() {
  const queryClient = useQueryClient();
  const session = useSession();
  return useMutation<SessionState | null, ApiError | TermsVersionChangedError, AcceptTosRequest>({
    mutationFn: (body) => acceptTermsOfService(session, body),
    onError: (error) => {
      if (error instanceof TermsVersionChangedError) {
        void queryClient.invalidateQueries({ queryKey: getLatestTermsOfServiceQueryKey() });
      }
    },
  });
}

export function useLogout() {
  return useSession().logout;
}

/** `POST /authentication/local/reset`: always 204, whether or not the account exists. */
export function useRequestPasswordReset() {
  return useMutation<ResetLocalResponse, ApiError, Pick<ResetLocalData, 'body'>>({
    mutationFn: ({ body }) => unwrap(resetLocal({ body })),
  });
}

/**
 * `PUT /authentication/local`: set a password with a reset token. Returns no session.
 * `403 Token expired.` or `403 Invalid request.` (unknown, superseded or used link).
 */
export function useResetPasswordWithToken() {
  return useMutation<
    ResetLocalWithTokenResponse,
    ApiError,
    Pick<ResetLocalWithTokenData, 'body'>
  >({
    mutationFn: ({ body }) => unwrap(resetLocalWithToken({ body })),
  });
}

/**
 * Whether a failed QR confirm should re-fetch the session's status. Only `400` ("no longer
 * pending") needs a refresh so the UI learns whether the till cancelled or someone else used it;
 * `503`/network errors keep the confirmable screen and its inline retry button intact.
 */
export function shouldRefreshQrStatus(error: unknown): boolean {
  return error instanceof ApiError && error.status === 400;
}

export function useConfirmQrSession() {
  const queryClient = useQueryClient();
  return useMutation<unknown, ApiError, Pick<ConfirmQrCodeData, 'path'>>({
    mutationFn: ({ path }) => unwrap(confirmQrCode({ path })),
    onError: (error, { path }) => {
      if (shouldRefreshQrStatus(error)) {
        void queryClient.invalidateQueries({ queryKey: getQrStatusQueryKey({ path }) });
      }
    },
  });
}
