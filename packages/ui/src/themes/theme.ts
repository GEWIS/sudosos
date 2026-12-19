import { useEffect, useSyncExternalStore } from 'react';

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
  if (typeof localStorage !== 'undefined') {
    const stored = localStorage.getItem(MODE_STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  }
  if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function applyTheme(theme: GewisTheme, mode: ColorMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle('dark', mode === 'dark');
  }
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }
}

function withoutTransitions(apply: () => void): void {
  if (typeof document === 'undefined') {
    apply();
    return;
  }
  const style = document.createElement('style');
  style.textContent = '*,*::before,*::after{transition:none!important}';
  document.head.appendChild(style);
  apply();
  void window.getComputedStyle(document.body).opacity;
  window.setTimeout(() => style.remove(), 1);
}

export function setColorMode(mode: ColorMode): void {
  if (typeof localStorage !== 'undefined') localStorage.setItem(MODE_STORAGE_KEY, mode);
  const apply = () => withoutTransitions(() => applyTheme(getStoredTheme(), mode));
  const reducedMotion =
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (typeof document === 'undefined' || !document.startViewTransition || reducedMotion) {
    apply();
    return;
  }
  document.startViewTransition(apply);
}

function subscribeToColorMode(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}

function readColorMode(): ColorMode {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

export function useColorMode(): ColorMode {
  return useSyncExternalStore(subscribeToColorMode, readColorMode, () => 'light');
}

export function setTheme(theme: GewisTheme): void {
  const mode: ColorMode = typeof document !== 'undefined' ? readColorMode() : getStoredColorMode();
  applyTheme(theme, mode);
}

function subscribeToTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

function readTheme(): GewisTheme {
  const current = document.documentElement.dataset.theme ?? null;
  return isGewisTheme(current) ? current : getStoredTheme();
}

export function useTheme(): GewisTheme {
  return useSyncExternalStore(subscribeToTheme, readTheme, () => 'sudosos-red');
}

export function useApplyTheme(theme: GewisTheme | null): void {
  useEffect(() => {
    if (theme !== null) setTheme(theme);
  }, [theme]);
}
