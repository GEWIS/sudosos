import { describe, expect, it } from 'vitest';
import {
  applyTheme,
  cn,
  GEWIS_THEMES,
  getStoredColorMode,
  getStoredTheme,
  isGewisTheme,
  setColorMode,
  setTheme,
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
});
