import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  deleteUserNfcMutation,
  getAllUserNotificationPreferencesOptions,
  getAllUserNotificationPreferencesQueryKey,
  getIndividualUserOptions,
  getIndividualUserQueryKey,
  getUserTosOptions,
  updateUserNotificationPreferenceMutation,
  updateUserPinMutation,
} from '../generated/@tanstack/react-query.gen';
import type { BaseUserNotificationPreferenceResponse } from '../generated/types.gen';
import { ApiError } from '../http';

export const SELF_NOTIFICATION_TYPE = 'TransactionNotificationSelf';
export const CHARGED_BY_OTHER_NOTIFICATION_TYPE = 'TransactionNotificationChargedByOther';
export const EMAIL_CHANNEL = 'EMAIL';
const NO_CARD_MESSAGE = 'No saved nfc';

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

export function useProfile(id: number) {
  return useQuery(getIndividualUserOptions({ path: { id } }));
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
  return error instanceof ApiError && error.status === 403 && error.message === NO_CARD_MESSAGE;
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

export function useChangePin(id: number) {
  return useMutation(changePinOptions(useQueryClient(), id));
}

export function useUnlinkCard(id: number) {
  return useMutation(unlinkCardOptions(useQueryClient(), id));
}

export function useSetEmailPreference(id: number) {
  return useMutation(setEmailPreferenceOptions(useQueryClient(), id));
}
