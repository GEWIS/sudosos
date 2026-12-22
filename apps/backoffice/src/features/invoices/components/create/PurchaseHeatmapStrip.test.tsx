// @vitest-environment happy-dom
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../locales/en.json';
import { PurchaseHeatmapStrip } from './PurchaseHeatmapStrip';

const i18n = createSudososI18n({ en: { invoices: en } });

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
});

describe('PurchaseHeatmapStrip', () => {
  it('renders nothing when there are no buckets', () => {
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <PurchaseHeatmapStrip
            heatmap={{ granularity: 'day', buckets: [] }}
            onSelect={vi.fn()}
            selected={new Set()}
          />
        </I18nextProvider>,
      );
    });
    expect(host.innerHTML).toBe('');
  });

  it('formats monthly buckets, shows mixed state when partially selected, and toggles full buckets on and off', () => {
    const onSelect = vi.fn();
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <PurchaseHeatmapStrip
            heatmap={{
              granularity: 'month',
              buckets: [
                { key: '2026-02', count: 2, totalCents: 600, ids: [1, 2], intensity: 2 },
                { key: '2026-05', count: 1, totalCents: 1200, ids: [3], intensity: 4 },
              ],
            }}
            onSelect={onSelect}
            selected={new Set([1, 3])}
          />
        </I18nextProvider>,
      );
    });

    expect(host.textContent).toContain('Feb 2026');
    expect(host.textContent).toContain('May 2026');

    const feb = host.querySelector<HTMLButtonElement>('[data-bucket-key="2026-02"]')!;
    const may = host.querySelector<HTMLButtonElement>('[data-bucket-key="2026-05"]')!;
    expect(feb.getAttribute('aria-pressed')).toBe('mixed');
    expect(may.getAttribute('aria-pressed')).toBe('true');

    act(() => {
      feb.click();
    });
    expect(onSelect).toHaveBeenLastCalledWith(new Set([1, 2, 3]));

    act(() => {
      may.click();
    });
    expect(onSelect).toHaveBeenLastCalledWith(new Set([1]));
  });

  it('ignores clicks when disabled', () => {
    const onSelect = vi.fn();
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <PurchaseHeatmapStrip
            disabled
            heatmap={{
              granularity: 'day',
              buckets: [{ key: '2026-12-10', count: 1, totalCents: 500, ids: [1], intensity: 4 }],
            }}
            onSelect={onSelect}
            selected={new Set()}
          />
        </I18nextProvider>,
      );
    });

    const day = host.querySelector<HTMLButtonElement>('[data-bucket-key="2026-12-10"]')!;
    act(() => {
      day.click();
    });
    expect(onSelect).not.toHaveBeenCalled();
  });
});
