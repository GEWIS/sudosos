// @vitest-environment happy-dom
import type { BaseTransactionResponse, InvoiceResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../locales/en.json';
import { InvoiceEntriesTab } from './InvoiceEntriesTab';

const i18n = createSudososI18n({ en: { invoices: en } });

const INVOICE = {
  id: 1,
  currentState: { state: 'CREATED' },
  invoiceEntries: [
    {
      id: 10,
      description: 'Grolsch',
      amount: 2,
      priceInclVat: { amount: 242, precision: 2 },
      vatPercentage: 21,
    },
  ],
} as unknown as InvoiceResponse;

const UNDATED_TX = {
  id: 7,
  createdAt: '',
  pointOfSale: { id: 1, name: 'Bar' },
  value: { amount: 242, precision: 2 },
  paidByTerminal: false,
} as unknown as BaseTransactionResponse;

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

describe('InvoiceEntriesTab', () => {
  it('renders loading, failed (with retry), and undated source transaction rows', () => {
    const onRetry = vi.fn();
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <InvoiceEntriesTab invoice={INVOICE} sources={{ state: 'loading' }} />
        </I18nextProvider>,
      );
    });
    expect(host.querySelectorAll('[aria-busy="true"]').length).toBeGreaterThan(0);

    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <InvoiceEntriesTab
            invoice={INVOICE}
            sources={{ state: 'failed', onRetry }}
          />
        </I18nextProvider>,
      );
    });
    const retry = host.querySelector<HTMLButtonElement>('button')!;
    act(() => {
      retry.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);

    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <InvoiceEntriesTab
            invoice={INVOICE}
            sources={{ state: 'loaded', transactions: [UNDATED_TX] }}
          />
        </I18nextProvider>,
      );
    });
    expect(host.textContent).toContain('#7');
    expect(host.textContent).toContain('Bar');
  });
});
