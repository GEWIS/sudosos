export const GEWIS_THEMES = [
  'sudosos-red',
  'athena-pink-blue',
  'beta-blue',
  'boom-mango',
  'defi-lilac',
  'gepwnage-yellow',
  'grolsch-green',
  'ivv-navy',
] as const;

export type GewisTheme = (typeof GEWIS_THEMES)[number];
export type ColorMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'sudosos_theme';
const MODE_STORAGE_KEY = 'sudosos_color_mode';

export function isGewisTheme(value: string | null): value is GewisTheme {
  return value !== null && (GEWIS_THEMES as readonly string[]).includes(value);
}

export function getStoredTheme(): GewisTheme {
  if (typeof localStorage === 'undefined') return 'sudosos-red';
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  return isGewisTheme(stored) ? stored : 'sudosos-red';
}

export function getStoredColorMode(): ColorMode {
  if (typeof localStorage === 'undefined') return 'light';
  return localStorage.getItem(MODE_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
}

export function applyTheme(theme: GewisTheme, mode: ColorMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle('dark', mode === 'dark');
  }
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  }
}
