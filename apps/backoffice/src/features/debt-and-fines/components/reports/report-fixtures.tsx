import {
  createSudososQueryClient,
  SudososApiProvider,
  type DebtReport,
  type DebtReportFigures,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import en from '../../locales/en.json';
import nl from '../../locales/nl.json';

export const reportsI18n = createSudososI18n(authLocales, {
  en: { 'debt-and-fines': en },
  nl: { 'debt-and-fines': nl },
});

export const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

export const MARCH = {
  fromDate: '2025-02-28T23:00:00.000Z',
  toDate: '2025-03-31T22:00:00.000Z',
} as const;

export const FINE_FIGURES: DebtReportFigures = {
  ...MARCH,
  count: 3,
  totalInclVat: euros(800),
  totalExclVat: euros(661),
  vatAmount: euros(139),
  vatPercentage: 21,
  fines: { handedOut: euros(1000), waived: euros(200), waivedCount: 1 },
};

export const FEE_FIGURES: DebtReportFigures = {
  ...MARCH,
  count: 2,
  totalInclVat: euros(1400),
  totalExclVat: euros(1157),
  vatAmount: euros(243),
  vatPercentage: 21,
};

export const FINE_REPORT: DebtReport = {
  ...FINE_FIGURES,
  id: 12,
  createdAt: '2025-04-02T08:15:00.000Z',
  reference: 'March fines',
  createdBy: { id: 1, firstName: 'Ada', lastName: 'Treasurer' },
  cancelledAt: null,
};

export const FEE_REPORT: DebtReport = {
  ...FINE_REPORT,
  ...FEE_FIGURES,
  fines: undefined,
  id: 7,
  reference: 'March fees',
};

export function StoryFrame({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() =>
    createRouter({
      routeTree: createRootRoute({
        component: () => children,
        notFoundComponent: () => children,
      }),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    }),
  );
  return (
    <I18nextProvider i18n={reportsI18n}>
      <SudososApiProvider queryClient={queryClient}>
        <RouterProvider router={router} />
      </SudososApiProvider>
    </I18nextProvider>
  );
}
