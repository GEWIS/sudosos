import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  deleteUserNfcMutation,
  getAllUserNotificationPreferencesOptions,
  getAllUserNotificationPreferencesQueryKey,
  getIndividualUserOptions,
  getIndividualUserQueryKey,
  getUserTosOptions,
  updateUserLocalPasswordMutation,
  updateUserMutation,
  updateUserNotificationPreferenceMutation,
  updateUserPinMutation,
} from '../generated/@tanstack/react-query.gen';
import { getUserDataExport } from '../generated/sdk.gen';
import type { BaseUserNotificationPreferenceResponse } from '../generated/types.gen';
import { ApiError, unwrap } from '../http';
import { refreshSessionToken } from '../restore-session';
import { useSession, type SessionContextValue } from '../session';
import type { SessionState } from '../session-state';
import { getValidToken } from '../token';
import { forgetWrapped } from './wrapped';

export const SELF_NOTIFICATION_TYPE = 'TransactionNotificationSelf';
export const CHARGED_BY_OTHER_NOTIFICATION_TYPE = 'TransactionNotificationChargedByOther';
export const EMAIL_CHANNEL = 'EMAIL';
const NO_SAVED_NFC_CODE = 'NO_SAVED_NFC';

export interface EmailPreferences {
  own?: BaseUserNotificationPreferenceResponse;
  chargedByOther?: BaseUserNotificationPreferenceResponse;
}

export function pickEmailPreferences(
  records: readonly BaseUserNotificationPreferenceResponse[] = [],
): EmailPreferences {
  const email = records.filter((record) => record.channel === EMAIL_CHANNEL && !record.isMandatory);
  return {
    own: email.find((record) => record.type === SELF_NOTIFICATION_TYPE),
    chargedByOther: email.find((record) => record.type === CHARGED_BY_OTHER_NOTIFICATION_TYPE),
  };
}

export const preferencesQuery = (id: number) => ({ userId: id });

export function useProfile(id: number, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ ...getIndividualUserOptions({ path: { id } }), enabled });
}

export function useTosStatus(id: number) {
  return useQuery(getUserTosOptions({ path: { id } }));
}

export const emailPreferencesOptions = (id: number, enabled = true) => ({
  ...getAllUserNotificationPreferencesOptions({ query: preferencesQuery(id) }),
  select: (page: { records: BaseUserNotificationPreferenceResponse[] }) => pickEmailPreferences(page.records),
  enabled,
});

export function useEmailPreferences(id: number, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery(emailPreferencesOptions(id, enabled));
}

export function isNoCardLinked(error: unknown) {
  return (
    error instanceof ApiError &&
    error.status === 403 &&
    typeof error.details === 'object' &&
    error.details !== null &&
    'code' in error.details &&
    error.details.code === NO_SAVED_NFC_CODE
  );
}

export const changePinOptions = (client: QueryClient, id: number) => ({
  ...updateUserPinMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) }),
});

export const unlinkCardOptions = (client: QueryClient, id: number) => ({
  ...deleteUserNfcMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) }),
});

export const setEmailPreferenceOptions = (client: QueryClient, id: number) => ({
  ...updateUserNotificationPreferenceMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () =>
    client.invalidateQueries({
      queryKey: getAllUserNotificationPreferencesQueryKey({ query: preferencesQuery(id) }),
    }),
});

export const changePasswordOptions = (client: QueryClient, id: number) => ({
  ...updateUserLocalPasswordMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: () => client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) }),
});

export async function refreshSessionClaims(
  session: Pick<SessionContextValue, 'updateSessionClaims'>,
): Promise<SessionState | null> {
  const current = getValidToken();
  if (!current) return null;
  try {
    const fresh = await unwrap(refreshSessionToken(current));
    return getValidToken() === current ? session.updateSessionClaims(fresh) : null;
  } catch {
    return null;
  }
}

export const setConsentOptions = (
  client: QueryClient,
  session: Pick<SessionContextValue, 'updateSessionClaims'>,
  id: number,
) => ({
  ...updateUserMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: async () => {
    void forgetWrapped(client, id);
    await client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) });
    await refreshSessionClaims(session);
  },
});

export const changeEmailOptions = (
  client: QueryClient,
  session: Pick<SessionContextValue, 'updateSessionClaims'>,
  id: number,
) => ({
  ...updateUserMutation(),
  retry: false,
  networkMode: 'always' as const,
  onSuccess: async () => {
    await client.invalidateQueries({ queryKey: getIndividualUserQueryKey({ path: { id } }) });
    await refreshSessionClaims(session);
  },
});

export const exportUserDataOptions = (id: number) => ({
  mutationFn: () => unwrap(getUserDataExport({ path: { id } })),
  retry: false,
  networkMode: 'always' as const,
});

export function useExportUserData(id: number) {
  return useMutation(exportUserDataOptions(id));
}

export function useChangePin(id: number) {
  return useMutation(changePinOptions(useQueryClient(), id));
}

export function useUnlinkCard(id: number) {
  return useMutation(unlinkCardOptions(useQueryClient(), id));
}

export function useSetEmailPreference(id: number) {
  return useMutation(setEmailPreferenceOptions(useQueryClient(), id));
}

export function useChangePassword(id: number) {
  return useMutation(changePasswordOptions(useQueryClient(), id));
}

export function useChangeEmail(id: number) {
  const { updateSessionClaims } = useSession();
  return useMutation(changeEmailOptions(useQueryClient(), { updateSessionClaims }, id));
}

export function useSetConsent(id: number) {
  const { updateSessionClaims } = useSession();
  return useMutation(setConsentOptions(useQueryClient(), { updateSessionClaims }, id));
}
