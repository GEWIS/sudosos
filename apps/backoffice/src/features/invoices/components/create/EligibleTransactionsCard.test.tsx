// @vitest-environment happy-dom
import type { TransactionResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../locales/en.json';
import { EligibleTransactionsCard } from './EligibleTransactionsCard';

const i18n = createSudososI18n({ en: { invoices: en } });

const UNDATED_TX = {
  id: 9,
  createdAt: '',
  pointOfSale: { id: 1, name: 'Bar' },
  totalPriceInclVat: { amount: 250, precision: 2 },
  subTransactions: [
    {
      to: { firstName: 'BAC', lastName: '' },
      subTransactionRows: [
        {
          amount: 2,
          product: {
            name: 'Beer',
            priceInclVat: { amount: 125, precision: 2 },
            vat: { percentage: 21 },
          },
        },
      ],
    },
  ],
} as unknown as TransactionResponse;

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

describe('EligibleTransactionsCard', () => {
  it('shows checking, refreshFailed retry, and purchaseCount fallback when purchases have no dates', () => {
    const onRefresh = vi.fn();
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <EligibleTransactionsCard
            controls={<div />}
            dateControls={<div />}
            datesOpen={false}
            disabled={false}
            eligible={{
              state: 'loaded',
              transactions: [UNDATED_TX],
              checking: true,
              refreshFailed: true,
            }}
            expandedItemKey={null}
            itemsOpen={false}
            onExpandedItemKeyChange={vi.fn()}
            onItemsOpenChange={vi.fn()}
            onRefresh={onRefresh}
            onSelect={vi.fn()}
            onToggle={vi.fn()}
            periodReversed={false}
            selected={new Set([9])}
          />
        </I18nextProvider>,
      );
    });

    expect(host.textContent).toContain(en.create.purchases.checking);
    expect(host.textContent).toContain('1 purchase');
    const retry = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === en.actions.retry,
    )!;
    act(() => {
      retry.click();
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('shows the reversed-period notice when periodReversed is true and no purchases are loaded', () => {
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <EligibleTransactionsCard
            controls={<div />}
            dateControls={<div />}
            datesOpen={false}
            disabled={false}
            eligible={{
              state: 'loaded',
              transactions: [],
              checking: false,
              refreshFailed: false,
            }}
            expandedItemKey={null}
            itemsOpen={false}
            onExpandedItemKeyChange={vi.fn()}
            onItemsOpenChange={vi.fn()}
            onRefresh={vi.fn()}
            onSelect={vi.fn()}
            onToggle={vi.fn()}
            periodReversed
            selected={new Set()}
          />
        </I18nextProvider>,
      );
    });

    expect(host.textContent).toContain(en.create.purchases.period);
  });
});
