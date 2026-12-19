import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  getOrganSettingsOptions,
  getOrganSettingsQueryKey,
  getUserSettingsOptions,
  getUserSettingsQueryKey,
  patchOrganSettingsMutation,
  patchUserSettingsMutation,
} from '../generated/@tanstack/react-query.gen';
import type {
  PatchOrganSettingsRequest,
  ThemeChoice,
  UserSettingsResponse,
} from '../generated/types.gen';
import { useSession } from '../session';
import {
  buildUnlockedThemeOptions,
  resolveThemeChoice,
  unlockedOrganThemes,
  type ThemeSwatchOption,
  type UnlockedOrganTheme,
} from '../theme-resolution';

export function useUserSettings(userId: number | undefined, options?: { enabled?: boolean }) {
  return useQuery({
    ...getUserSettingsOptions({ path: { id: userId ?? 0 } }),
    enabled: userId !== undefined && (options?.enabled ?? true),
  });
}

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

export function useSaveThemeChoice(userId: number) {
  const client = useQueryClient();
  const path = { id: userId };
  const queryKey = getUserSettingsQueryKey({ path });
  const mutationKey = ['themeChoice', userId];
  const pending = useIsMutating({ mutationKey }) > 0;
  const mutation = useMutation({
    ...patchUserSettingsMutation(),
    mutationKey,
    retry: false,
    onMutate: async (variables) => {
      await client.cancelQueries({ queryKey });
      const previous = client.getQueryData<UserSettingsResponse>(queryKey);
      const nextChoice = variables.body.themeChoice;
      if (nextChoice) {
        client.setQueryData<UserSettingsResponse>(queryKey, (current) =>
          current
            ? { ...current, themeChoice: nextChoice }
            : { betaEnabled: false, dashboardTheme: {}, themeChoice: nextChoice },
        );
      }
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous !== undefined) {
        client.setQueryData(queryKey, context.previous);
      } else {
        client.removeQueries({ queryKey, exact: true });
      }
    },
    onSuccess: (data) => {
      client.setQueryData(queryKey, data);
    },
  });
  return {
    pending: pending || mutation.isPending,
    failed: mutation.isError,
    save: (themeChoice: ThemeChoice) => {
      mutation.mutate({ path, body: { themeChoice } });
    },
  };
}

export function useOrganSettings(organId: number | undefined, options?: { enabled?: boolean }) {
  return useQuery({
    ...getOrganSettingsOptions({ path: { id: organId ?? 0 } }),
    enabled: organId !== undefined && (options?.enabled ?? true),
  });
}

export function useSaveOrganSettings(organId: number) {
  const client = useQueryClient();
  const path = { id: organId };
  const queryKey = getOrganSettingsQueryKey({ path });
  const mutation = useMutation({
    ...patchOrganSettingsMutation(),
    retry: false,
    onSuccess: (data) => {
      client.setQueryData(queryKey, data);
    },
  });
  return {
    pending: mutation.isPending,
    failed: mutation.isError,
    save: (body: PatchOrganSettingsRequest) => mutation.mutateAsync({ path, body }),
  };
}

export interface SessionThemeState<T extends string> {
  resolvedTheme: T | null;
  theme: T;
  autoTheme: T;
  isAuto: boolean;
  unlocked: readonly UnlockedOrganTheme<T>[];
  options: readonly ThemeSwatchOption<T>[];
  hasUnlockedThemes: boolean;
  settingsState: 'loading' | 'failed' | 'ready';
  canEdit: boolean;
  refetch: () => void;
}

export function useSessionTheme<T extends string>(
  defaultTheme: T,
  isKnownTheme: (value: string) => value is T,
): SessionThemeState<T> {
  const session = useSession();
  const unlocked = useMemo(
    () => unlockedOrganThemes(session.organBranding, session.organs, isKnownTheme),
    [session.organBranding, session.organs, isKnownTheme],
  );
  const options = useMemo(
    () => buildUnlockedThemeOptions(unlocked, defaultTheme),
    [unlocked, defaultTheme],
  );
  const hasUnlockedThemes = options.length > 1;
  const canReadSettings = session.can('get', 'own', 'User', 'settings');
  const canEdit = session.can('update', 'own', 'User', 'settings');
  const shouldFetchSettings =
    session.status === 'authenticated' &&
    session.hydrated &&
    session.user !== null &&
    hasUnlockedThemes &&
    canReadSettings;
  const settings = useUserSettings(session.user?.id, { enabled: shouldFetchSettings });

  const resolved = useMemo(
    () =>
      resolveThemeChoice({
        unlocked,
        choice: shouldFetchSettings ? settings.data?.themeChoice : undefined,
        defaultTheme,
      }),
    [unlocked, shouldFetchSettings, settings.data?.themeChoice, defaultTheme],
  );

  const resolvedTheme: T | null = !session.token
    ? defaultTheme
    : !session.hydrated
      ? null
      : !hasUnlockedThemes
        ? defaultTheme
        : shouldFetchSettings && settings.isPending
          ? null
          : resolved.theme;

  const settingsState: 'loading' | 'failed' | 'ready' = !shouldFetchSettings
    ? 'ready'
    : settings.data !== undefined
      ? 'ready'
      : settings.isError && !settings.isFetching
        ? 'failed'
        : 'loading';

  return {
    resolvedTheme,
    theme: resolved.theme,
    autoTheme: resolved.autoTheme,
    isAuto: resolved.isAuto,
    unlocked,
    options,
    hasUnlockedThemes,
    settingsState,
    canEdit,
    refetch: () => {
      void settings.refetch();
    },
  };
}
