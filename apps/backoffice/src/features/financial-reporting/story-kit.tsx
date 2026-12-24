import {
  CREDITED_TRANSFER_CATEGORIES,
  DEBITED_TRANSFER_CATEGORIES,
  type FinancialOverview,
  type TransferCategory,
  type TransferResponse,
  type TransferSummaryResponse,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import en from './locales/en.json';
import nl from './locales/nl.json';

export const financialReportingI18n = createSudososI18n({
  en: { 'financial-reporting': en },
  nl: { 'financial-reporting': nl },
});

function euro(amount: number) {
  return { amount, currency: 'EUR' as const, precision: 2 };
}

export function summaryOf(cents: Partial<Record<TransferCategory, number>>): TransferSummaryResponse {
  return Object.fromEntries(
    [...CREDITED_TRANSFER_CATEGORIES, ...DEBITED_TRANSFER_CATEGORIES].map(({ category, summaryKey }) => [
      summaryKey,
      { count: 1, total: euro(cents[category] ?? 0) },
    ]),
  ) as unknown as TransferSummaryResponse;
}

export const OCTOBER_OVERVIEW: FinancialOverview = {
  openingCents: 6500,
  closingCents: 11050,
  summary: summaryOf({
    deposit: 5000,
    terminalPayment: 600,
    paymentRequest: 5500,
    sellerPayout: 10100,
    invoice: 4000,
    fine: 500,
    waivedFines: 300,
    writeOff: 750,
    payoutRequest: 1000,
    manualCreation: 500,
    reversalDeletion: 500,
  }),
};

export const OCTOBER_WITH_STRIPE_PERIOD: FinancialOverview = {
  ...OCTOBER_OVERVIEW,
  stripe: {
    totals: {
      count: 5,
      amountCents: 10600,
      byCategory: { deposit: 4500, terminalPayment: 600, paymentRequest: 5500 },
    },
    openingCorrectionCents: -1500,
    closingCorrectionCents: -2000,
  },
};

export function stripePayment(
  id: number,
  firstName: string,
  cents: number,
  createdAt: string,
): TransferResponse {
  return {
    id,
    createdAt,
    description: `pi_3Q${id}xKJ2eZvKYlo2C`,
    amountInclVat: euro(cents),
    to: { id, firstName, lastName: 'Test' },
  } as TransferResponse;
}

export function FinancialReportingStoryFrame({ children }: { children: ReactNode }) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    return createRouter({
      routeTree: root.addChildren(
        ['/financial-reporting', '/transactions-transfers', '/catalog'].map((path) =>
          createRoute({ getParentRoute: () => root, path, component: () => children }),
        ),
      ),
      history: createMemoryHistory({ initialEntries: ['/financial-reporting'] }),
    });
  });
  return (
    <I18nextProvider i18n={financialReportingI18n}>
      <RouterProvider router={router} />
    </I18nextProvider>
  );
}
