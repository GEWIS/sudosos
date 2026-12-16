import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { getUserSettingsQueryKey, patchUserSettingsMutation } from '../generated/@tanstack/react-query.gen';

export function useSaveBetaPreference(userId: number) {
  const client = useQueryClient();
  const path = { id: userId };
  const mutationKey = ['betaPreference', userId];
  const pending = useIsMutating({ mutationKey }) > 0;
  const mutation = useMutation({
    ...patchUserSettingsMutation(),
    mutationKey,
    networkMode: 'always',
    onSuccess: () => client.invalidateQueries({ queryKey: getUserSettingsQueryKey({ path }) }),
  });
  return {
    pending: pending || mutation.isPending,
    failed: mutation.isError,
    save: (betaEnabled: boolean, onSuccess: () => void) =>
      mutation.mutate({ path, body: { betaEnabled } }, { onSuccess }),
  };
}
