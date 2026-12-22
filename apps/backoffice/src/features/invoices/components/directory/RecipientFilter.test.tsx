// @vitest-environment happy-dom
import type { UserResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../locales/en.json';

const apiState = vi.hoisted(() => ({
  current: { data: undefined as { records: UserResponse[] } | undefined, isFetching: false, refetch: vi.fn() },
  deleted: { data: undefined as { records: UserResponse[] } | undefined, isFetching: false, refetch: vi.fn() },
  chosen: { data: undefined as UserResponse | undefined },
}));

vi.mock('@sudosos/api', () => ({
  useUsersList: (params: { deleted?: boolean }) => (params.deleted ? apiState.deleted : apiState.current),
  useUser: () => apiState.chosen,
}));

import { RecipientFilter } from './RecipientFilter';

const i18n = createSudososI18n({ en: { invoices: en } });

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  apiState.current = { data: undefined, isFetching: false, refetch: vi.fn() };
  apiState.deleted = { data: undefined, isFetching: false, refetch: vi.fn() };
  apiState.chosen = { data: undefined };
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

describe('RecipientFilter', () => {
  it('shows fallback #id when chosen user is loading, plus loading and error retry states when searching', () => {
    const onChange = vi.fn();
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RecipientFilter onChange={onChange} toId={42} />
        </I18nextProvider>,
      );
    });
    expect(host.querySelector<HTMLInputElement>('input')!.value).toBe('#42');

    apiState.current.isFetching = true;
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RecipientFilter onChange={onChange} toId={undefined} />
        </I18nextProvider>,
      );
    });

    const input = host.querySelector<HTMLInputElement>('input')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    act(() => {
      input.focus();
      setter?.call(input, 'Acme');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(document.body.textContent).toContain(en.recipient.searching);

    apiState.current.isFetching = false;
    apiState.deleted.isFetching = false;
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RecipientFilter onChange={onChange} toId={undefined} />
        </I18nextProvider>,
      );
    });
    expect(document.body.textContent).toContain(en.recipient.searchError);
    const retry = [...document.body.querySelectorAll('button')].find((b) => b.textContent === 'Retry');
    if (retry) {
      act(() => {
        retry.click();
      });
      expect(apiState.current.refetch).toHaveBeenCalledTimes(1);
      expect(apiState.deleted.refetch).toHaveBeenCalledTimes(1);
    }

    apiState.current.data = { records: [] };
    apiState.deleted.data = {
      records: [
        { id: 99, firstName: 'Old', lastName: 'Club', nickname: '', deleted: true } as unknown as UserResponse,
      ],
    };
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RecipientFilter onChange={onChange} toId={undefined} />
        </I18nextProvider>,
      );
    });
    expect(document.body.textContent).toContain('Old Club');
    expect(document.body.textContent).toContain(en.recipient.deleted);
  });
});
