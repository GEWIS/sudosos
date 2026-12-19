import type { OrganBrandingResponse, ThemeChoice } from './generated/types.gen';
import type { SessionOrgan } from './token';

export type OrganThemeTier = OrganBrandingResponse['themeTier'];

export interface UnlockedOrganTheme<T extends string> {
  organId: number;
  theme: T;
  themeTier: OrganThemeTier;
}

export interface ThemeSwatchOption<T extends string> {
  theme: T;
  choice: ThemeChoice;
}

export interface ResolvedThemeResult<T extends string> {
  theme: T;
  autoTheme: T;
  effectiveChoice: ThemeChoice;
  isAuto: boolean;
}

const TIER_RANK: Record<OrganThemeTier, number> = {
  fraternity: 0,
  committee: 1,
};

export function unlockedOrganThemes<T extends string>(
  organBranding: readonly OrganBrandingResponse[],
  organs: readonly SessionOrgan[],
  isKnownTheme: (value: string) => value is T,
): UnlockedOrganTheme<T>[] {
  const deletedOrganIds = new Set(
    organs.filter((organ) => organ.deleted === true).map((organ) => organ.id),
  );
  const unlocked: UnlockedOrganTheme<T>[] = [];
  for (const entry of organBranding) {
    if (deletedOrganIds.has(entry.organId)) continue;
    if (!isKnownTheme(entry.theme)) continue;
    unlocked.push({ organId: entry.organId, theme: entry.theme, themeTier: entry.themeTier });
  }
  unlocked.sort((left, right) => {
    const tierDelta = TIER_RANK[left.themeTier] - TIER_RANK[right.themeTier];
    return tierDelta !== 0 ? tierDelta : left.organId - right.organId;
  });
  return unlocked;
}

export function buildUnlockedThemeOptions<T extends string>(
  unlocked: readonly UnlockedOrganTheme<T>[],
  defaultTheme: T,
): ThemeSwatchOption<T>[] {
  const options: ThemeSwatchOption<T>[] = [{ theme: defaultTheme, choice: { mode: 'default' } }];
  const seen = new Set<T>([defaultTheme]);
  for (const entry of unlocked) {
    if (seen.has(entry.theme)) continue;
    seen.add(entry.theme);
    options.push({ theme: entry.theme, choice: { mode: 'organ', organId: entry.organId } });
  }
  return options;
}

export function resolveThemeChoice<T extends string>(input: {
  unlocked: readonly UnlockedOrganTheme<T>[];
  choice: ThemeChoice | null | undefined;
  defaultTheme: T;
}): ResolvedThemeResult<T> {
  const { unlocked, choice, defaultTheme } = input;
  const autoTheme = unlocked[0]?.theme ?? defaultTheme;
  if (unlocked.length === 0) {
    return { theme: defaultTheme, autoTheme, effectiveChoice: { mode: 'auto' }, isAuto: true };
  }
  if (choice?.mode === 'default') {
    return { theme: defaultTheme, autoTheme, effectiveChoice: { mode: 'default' }, isAuto: false };
  }
  if (choice?.mode === 'organ' && choice.organId !== undefined) {
    const matched = unlocked.find((entry) => entry.organId === choice.organId);
    if (matched) {
      return {
        theme: matched.theme,
        autoTheme,
        effectiveChoice: { mode: 'organ', organId: matched.organId },
        isAuto: false,
      };
    }
  }
  return { theme: autoTheme, autoTheme, effectiveChoice: { mode: 'auto' }, isAuto: true };
}
