// @vitest-environment happy-dom
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DateRangePicker, type DateRangePickerProps } from './DateRangePicker';

const filters = {
  since: 'From',
  until: 'Until',
  openDatePicker: 'Open date picker',
  clearDate: 'Clear dates',
  periodDialogTitle: 'Select period',
  periodSelectStart: 'Choose a start and end date.',
  periodSelectEnd: 'Start {{start}}. Choose an end date.',
  periodSelected: 'Selected: {{since}} – {{until}}',
  previousMonth: 'Previous month',
  nextMonth: 'Next month',
};
const i18n = createSudososI18n({ en: { period: filters }, nl: { period: filters } });

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

async function render(props: Partial<DateRangePickerProps> = {}) {
  const onChange = vi.fn();
  const merged: DateRangePickerProps = {
    id: 'period',
    keyPrefix: 'period',
    onChange,
    ...props,
  };
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <DateRangePicker {...merged} />
      </I18nextProvider>,
    );
  });
  return { onChange };
}

function field(label: 'From' | 'Until'): HTMLInputElement {
  const labelElement = [...document.querySelectorAll('label')].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  const input = labelElement ? document.getElementById(labelElement.getAttribute('for') ?? '') : null;
  if (!(input instanceof HTMLInputElement)) throw new Error(`No field ${label}`);
  return input;
}

function openButton(): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>('button[aria-label="Open date picker"]');
  if (!button) throw new Error('No date picker button');
  return button;
}

function popup(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-testid="date-range-popover"]');
}

function day(iso: string): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(`[data-date="${iso}"]`);
  if (!button) throw new Error(`No calendar day ${iso}`);
  return button;
}

describe('DateRangePicker', () => {
  it('renders two fields and toggles the calendar popover', async () => {
    await render();
    expect(field('From').value).toBe('');
    expect(field('Until').value).toBe('');
    expect(field('From').placeholder).toBe('dd/mm/yyyy');
    expect(field('Until').placeholder).toBe('dd/mm/yyyy');

    await act(async () => field('From').click());
    expect(popup()).not.toBeNull();
    expect(popup()?.textContent).toContain('Choose a start and end date.');
    await act(async () => openButton().click());
    expect(popup()).toBeNull();
  });

  it('opens from the keyboard, keeps focus inside, and closes on Escape or blur', async () => {
    await render({ since: '2026-11-02' });
    const from = field('From');
    await act(async () => {
      from.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(popup()).not.toBeNull();

    await act(async () => {
      popup()!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: day('2026-11-10') }));
    });
    expect(popup()).not.toBeNull();

    await act(async () => {
      popup()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(popup()).toBeNull();

    await act(async () => openButton().click());
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    await act(async () => {
      popup()!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }));
    });
    expect(popup()).toBeNull();
  });

  it('fills the end date after a pending start and navigates months', async () => {
    const { onChange } = await render({ since: '2026-11-02' });
    expect(field('From').value).toBe('02/11/2026');
    expect(field('Until').value).toBe('');
    await act(async () => field('Until').click());
    expect(popup()?.textContent).toContain('Start 02/11/2026. Choose an end date.');
    const month = () => popup()?.querySelector('[data-testid="date-range-month"]');
    expect(month()?.getAttribute('data-month')).toBe('2026-11');
    await act(async () => popup()!.querySelector<HTMLButtonElement>('[aria-label="Previous month"]')!.click());
    expect(month()?.getAttribute('data-month')).toBe('2026-10');
    await act(async () => popup()!.querySelector<HTMLButtonElement>('[aria-label="Next month"]')!.click());
    expect(month()?.getAttribute('data-month')).toBe('2026-11');
    await act(async () => day('2026-11-30').click());
    expect(onChange).toHaveBeenCalledWith({ since: '2026-11-02', until: '2026-11-30' });
    expect(popup()).toBeNull();
  });

  it('renders an end-only range and chooses a newer start and end', async () => {
    const { onChange } = await render({ until: '2026-11-30' });
    expect(field('Until').value).toBe('30/11/2026');
    await act(async () => openButton().click());
    expect(day('2026-11-30').getAttribute('aria-pressed')).toBe('true');
    await act(async () => day('2026-11-02').click());
    expect(popup()?.textContent).toContain('Start 02/11/2026. Choose an end date.');
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => day('2026-11-15').click());
    expect(onChange).toHaveBeenCalledWith({ since: '2026-11-02', until: '2026-11-15' });
  });

  it('shows an exact instant as its Dutch day', async () => {
    await render({ since: '2026-09-30T22:30:00.000Z', until: '2026-10-22T10:00:01.000Z' });
    expect(field('From').value).toBe('01/10/2026');
    expect(field('Until').value).toBe('22/10/2026');
  });

  it('shows a selected range, normalizes reverse selection, and clears both fields', async () => {
    const { onChange } = await render({ since: '2026-11-02', until: '2026-11-30' });
    expect(field('From').value).toBe('02/11/2026');
    expect(field('Until').value).toBe('30/11/2026');
    await act(async () => field('From').click());
    expect(popup()?.textContent).toContain('Selected: 02/11/2026 – 30/11/2026');
    expect(day('2026-11-02').getAttribute('aria-pressed')).toBe('true');
    expect(day('2026-11-30').getAttribute('aria-pressed')).toBe('true');
    await act(async () => day('2026-11-20').click());
    await act(async () => day('2026-11-10').click());
    expect(onChange).toHaveBeenLastCalledWith({ since: '2026-11-10', until: '2026-11-20' });

    await act(async () => openButton().click());
    const clear = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Clear dates');
    await act(async () => clear!.click());
    expect(onChange).toHaveBeenLastCalledWith({});
    expect(popup()).toBeNull();
  });
});
