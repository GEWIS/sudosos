import { useSaveThemeChoice, useSessionTheme } from '@sudosos/api';
import { isGewisTheme, type GewisTheme } from '@sudosos/ui';
import type { ThemeRow } from '../components/SettingsCard';

export function useThemeSetting(userId: number): ThemeRow | null {
  const sessionTheme = useSessionTheme('sudosos-red', isGewisTheme);
  const saveTheme = useSaveThemeChoice(userId);

  if (!sessionTheme.hasUnlockedThemes) return null;
  if (sessionTheme.settingsState === 'loading') return { state: 'loading' };
  if (sessionTheme.settingsState === 'failed') {
    return { state: 'failed', onRetry: sessionTheme.refetch };
  }

  return {
    state: 'ready',
    theme: sessionTheme.theme,
    themes: sessionTheme.options.map((option) => option.theme),
    autoTheme: sessionTheme.autoTheme,
    isAuto: sessionTheme.isAuto,
    editable: sessionTheme.canEdit,
    pending: saveTheme.pending,
    failed: saveTheme.failed,
    onChoose: (picked: GewisTheme) => {
      const match = sessionTheme.options.find((option) => option.theme === picked);
      if (match) saveTheme.save(match.choice);
    },
    onUseAutomatic: () => saveTheme.save({ mode: 'auto' }),
  };
}
