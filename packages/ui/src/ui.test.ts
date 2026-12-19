import { act, render } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  applyTheme,
  cn,
  GEWIS_THEMES,
  getStoredColorMode,
  getStoredTheme,
  isGewisTheme,
  setColorMode,
  setTheme,
  useApplyTheme,
  useColorMode,
  useTheme,
  type ColorMode,
  type GewisTheme,
} from './index';

describe('@sudosos/ui themes and utilities', () => {
  it('merges conflicting Tailwind classes cleanly', () => {
    expect(cn('px-2 py-1', 'px-4')).toBe('py-1 px-4');
  });

  it('registers all 8 official GEWIS themes and applies them to documentElement', () => {
    expect(GEWIS_THEMES).toHaveLength(8);
    expect(isGewisTheme('grolsch-green')).toBe(true);
    expect(isGewisTheme('unknown')).toBe(false);

    applyTheme('ivv-navy', 'dark');
    expect(document.documentElement.dataset.theme).toBe('ivv-navy');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(getStoredTheme()).toBe('ivv-navy');
  });

  it('saves the color mode only when the member picks one', () => {
    localStorage.removeItem('sudosos_color_mode');
    applyTheme('sudosos-red', 'dark');
    expect(localStorage.getItem('sudosos_color_mode')).toBeNull();

    setColorMode('dark');
    expect(getStoredColorMode()).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    setColorMode('light');
    expect(getStoredColorMode()).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('setTheme keeps the current colour mode and stores the theme', () => {
    applyTheme('sudosos-red', 'dark');
    setTheme('boom-mango');
    expect(document.documentElement.dataset.theme).toBe('boom-mango');
    expect(localStorage.getItem('sudosos_theme')).toBe('boom-mango');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    applyTheme('sudosos-red', 'light');
    setTheme('ivv-navy');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('rejects unknown theme names', () => {
    expect(isGewisTheme('nope')).toBe(false);
  });

  it('useApplyTheme applies non-null themes and leaves the current theme untouched while null', () => {
    function ThemeSync({ theme }: { theme: GewisTheme | null }) {
      useApplyTheme(theme);
      return null;
    }

    applyTheme('grolsch-green', 'light');
    const { rerender, unmount } = render(createElement(ThemeSync, { theme: null }));
    expect(document.documentElement.dataset.theme).toBe('grolsch-green');

    rerender(createElement(ThemeSync, { theme: 'gepwnage-yellow' }));
    expect(document.documentElement.dataset.theme).toBe('gepwnage-yellow');
    expect(getStoredTheme()).toBe('gepwnage-yellow');

    rerender(createElement(ThemeSync, { theme: 'sudosos-red' }));
    expect(document.documentElement.dataset.theme).toBe('sudosos-red');
    expect(getStoredTheme()).toBe('sudosos-red');
    unmount();
  });

  it('useTheme and useColorMode subscribe to documentElement theme and class mutations', async () => {
    let observedTheme: GewisTheme = 'sudosos-red';
    let observedMode: ColorMode = 'light';

    function ThemeReader() {
      observedTheme = useTheme();
      observedMode = useColorMode();
      return null;
    }

    delete document.documentElement.dataset.theme;
    localStorage.removeItem('sudosos_theme');
    applyTheme('sudosos-red', 'light');
    const { unmount } = render(createElement(ThemeReader));
    expect(observedTheme).toBe('sudosos-red');
    expect(observedMode).toBe('light');

    await act(async () => {
      setTheme('boom-mango');
      setColorMode('dark');
      await Promise.resolve();
    });
    expect(observedTheme).toBe('boom-mango');
    expect(observedMode).toBe('dark');

    delete document.documentElement.dataset.theme;
    expect(getStoredTheme()).toBe('boom-mango');
    unmount();
  });

  it('reads prefers-color-scheme and invokes startViewTransition when available and motion is allowed', () => {
    localStorage.removeItem('sudosos_color_mode');
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-color-scheme: dark)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    expect(getStoredColorMode()).toBe('dark');

    const startViewTransition = vi.fn((callback: () => void) => {
      callback();
      return {} as ViewTransition;
    });
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: startViewTransition,
    });
    try {
      setColorMode('light');
      expect(startViewTransition).toHaveBeenCalledOnce();
      expect(document.documentElement.classList.contains('dark')).toBe(false);
    } finally {
      delete (document as { startViewTransition?: unknown }).startViewTransition;
      vi.unstubAllGlobals();
    }
  });
});
