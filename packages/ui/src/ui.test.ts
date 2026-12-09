import { describe, expect, it } from 'vitest';
import { applyTheme, cn, GEWIS_THEMES, getStoredTheme, isGewisTheme } from './index';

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
});
