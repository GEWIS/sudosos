// @vitest-environment happy-dom
import { createSudososI18n } from '@sudosos/i18n';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DateRangeFields } from './DateRangeFields';

const filters = { since: 'From', until: 'Until', periodReversed: 'From must be on or before Until.' };
const i18n = createSudososI18n({ en: { period: filters }, nl: { period: filters } });

interface Period {
  since?: string;
  until?: string;
}

const onChange = vi.fn();
let host: HTMLDivElement;
let root: Root;

function Harness({ initial }: { initial: Period }) {
  const [period, setPeriod] = useState(initial);
  return (
    <DateRangeFields
      keyPrefix="period"
      onChange={(patch) => {
        onChange(patch);
        setPeriod((current) => ({ ...current, ...patch }));
      }}
      since={period.since}
      until={period.until}
    />
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  onChange.mockClear();
});

async function render(initial: Period = {}) {
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <Harness initial={initial} />
      </I18nextProvider>,
    ),
  );
}

function field(text: 'From' | 'Until'): HTMLInputElement {
  const label = [...document.querySelectorAll('label')].find((candidate) => candidate.textContent === text);
  return document.getElementById(label!.htmlFor) as HTMLInputElement;
}

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function clickButton(label: string) {
  const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  await act(async () => button!.click());
}

describe('DateRangeFields', () => {
  it('commits a typed date and ignores an unfinished one', async () => {
    await render();
    await type(field('From'), '2/11/20');
    expect(onChange).not.toHaveBeenCalled();
    await type(field('From'), '2/11/2026');
    expect(onChange).toHaveBeenLastCalledWith({ since: '2026-11-02' });
  });

  it('changes only the side whose calendar was opened', async () => {
    await render({ since: '2026-11-02', until: '2026-11-15' });
    await clickButton('Open calendar for Until');
    await clickButton('Monday, November 30, 2026');
    expect(onChange).toHaveBeenLastCalledWith({ until: '2026-11-30' });
    expect(field('From').value).toBe('02/11/2026');
    expect(field('Until').value).toBe('30/11/2026');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('clears one side when its text is emptied', async () => {
    await render({ since: '2026-11-02', until: '2026-11-15' });
    await type(field('From'), '');
    expect(onChange).toHaveBeenLastCalledWith({ since: undefined });
    expect(field('Until').value).toBe('15/11/2026');
  });

  it('shows an exact instant as its Dutch day', async () => {
    await render({ since: '2026-09-30T22:30:00.000Z', until: '2026-10-22T10:00:01.000Z' });
    expect(field('From').value).toBe('01/10/2026');
    expect(field('Until').value).toBe('22/10/2026');
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('explains a reversed period without rewriting it, and accepts a single day', async () => {
    await render({ since: '2026-11-20', until: '2026-11-15' });
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('From must be on or before Until.');
    expect(field('From').getAttribute('aria-invalid')).toBe('true');
    expect(field('From').value).toBe('20/11/2026');
    await type(field('Until'), '20/11/2026');
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });
});
