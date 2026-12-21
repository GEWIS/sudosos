import { useCallback, useRef, useState } from 'react';
import { getUserSyncResults } from '../generated/sdk.gen';
import type {
  GetUserSyncResultsData,
  UserSyncResponse,
  UserSyncResultUser,
} from '../generated/types.gen';
import { zUserSyncResponse } from '../generated/zod.gen';
import { ApiError, toApiError, unwrap } from '../http';

export type UserSyncSource = 'LDAP' | 'GEWISDB';
export type UserSyncPreviewSource = UserSyncSource | 'ALL';
export type UserSyncPreviewResponse = UserSyncResponse;
export type { UserSyncResponse, UserSyncResultUser };

export function userSyncRequestForSource(
  source: UserSyncPreviewSource,
): Pick<GetUserSyncResultsData, 'query'> {
  if (source === 'ALL') return {};
  return { query: { service: [source] } };
}

export async function fetchUserSyncPreview(
  source: UserSyncPreviewSource = 'ALL',
): Promise<UserSyncPreviewResponse> {
  let raw: unknown;
  try {
    raw = await unwrap(getUserSyncResults(userSyncRequestForSource(source)));
  } catch (error) {
    throw toApiError(error, undefined);
  }
  const parsed = zUserSyncResponse.safeParse(raw);
  if (!parsed.success) {
    throw new ApiError(0, 'Invalid user sync preview response.', parsed.error);
  }
  return parsed.data;
}

export interface UserSyncPreviewHook {
  run: (source: UserSyncPreviewSource) => Promise<UserSyncPreviewResponse | null>;
  pending: boolean;
  data: UserSyncPreviewResponse | null;
  error: ApiError | null;
  reset: () => void;
}

export function useUserSyncPreview(): UserSyncPreviewHook {
  const [pending, setPending] = useState(false);
  const [data, setData] = useState<UserSyncPreviewResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const runIdRef = useRef(0);

  const run = useCallback(async (source: UserSyncPreviewSource) => {
    runIdRef.current += 1;
    const runId = runIdRef.current;
    setPending(true);
    setError(null);
    try {
      const response = await fetchUserSyncPreview(source);
      if (runIdRef.current !== runId) return null;
      setData(response);
      return response;
    } catch (caught) {
      if (runIdRef.current !== runId) return null;
      setError(toApiError(caught, undefined));
      return null;
    } finally {
      if (runIdRef.current === runId) setPending(false);
    }
  }, []);

  const reset = useCallback(() => {
    runIdRef.current += 1;
    setPending(false);
    setData(null);
    setError(null);
  }, []);

  return { run, pending, data, error, reset };
}
