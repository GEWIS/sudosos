import {
  createSudososQueryClient,
  SudososApiProvider,
  type FineHandoutEventResponse,
  type FineResponse,
  type FineRoundCandidate,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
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
import en from '../../locales/en.json';
import nl from '../../locales/nl.json';

export const fineRoundI18n = createSudososI18n(authLocales, {
  en: { 'debt-and-fines': en },
  nl: { 'debt-and-fines': nl },
});

export const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

export const PREVIOUS_ROUND_AT = '2026-03-01T12:34:56.000Z';

export function makeFine(
  id: number,
  firstName: string,
  cents: number,
  overrides: Partial<FineResponse> = {},
): FineResponse {
  return {
    id,
    amount: euros(cents),
    user: { id: id + 100, firstName, lastName: 'Berg' },
    referenceBalance: euros(cents * -5),
    reported: false,
    ...overrides,
  };
}

export function makeRound(
  id: number,
  fines: FineResponse[],
  overrides: Partial<FineHandoutEventResponse> = {},
): FineHandoutEventResponse {
  return {
    id,
    createdAt: '2026-03-08T12:00:00.000Z',
    referenceDate: PREVIOUS_ROUND_AT,
    createdBy: { id: 1, firstName: 'Tess', lastName: 'Treasurer' },
    count: fines.length,
    totalAmount: euros(fines.reduce((total, { amount }) => total + amount.amount, 0)),
    reported: fines.some(({ reported }) => reported),
    fines,
    ...overrides,
  };
}

export function makeCandidate(
  id: number,
  firstName: string,
  previousCents: number | null,
  currentCents: number,
  fineCents: number,
): FineRoundCandidate {
  return {
    id,
    user: { id, firstName, lastName: 'Berg' },
    previousBalance: previousCents === null ? null : euros(previousCents),
    currentBalance: euros(currentCents),
    fineAmount: euros(fineCents),
  };
}

export function FineRoundStoryFrame({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const paths = [
      '/debt-and-fines',
      '/debt-and-fines/fine-rounds/new',
      '/debt-and-fines/administrative-costs/new',
      '/debt-and-fines/fine-rounds/$handoutId',
      '/users/$userId',
    ];
    return createRouter({
      routeTree: root.addChildren(
        paths.map((path) =>
          createRoute({
            getParentRoute: () => root,
            path,
            component: () => (
              <div className="mx-auto flex max-w-[90rem] flex-col gap-4 p-6 lg:h-dvh lg:min-h-[45rem]">
                {children}
              </div>
            ),
          }),
        ),
      ),
      history: createMemoryHistory({ initialEntries: ['/debt-and-fines'] }),
    });
  });
  return (
    <I18nextProvider i18n={fineRoundI18n}>
      <SudososApiProvider queryClient={queryClient}>
        <RouterProvider router={router} />
      </SudososApiProvider>
    </I18nextProvider>
  );
}

export function LoadedSwap({ children }: { children: (loaded: boolean) => ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <button className="sr-only" onClick={() => setLoaded(true)} type="button">
        Finish loading
      </button>
      {children(loaded)}
    </>
  );
}

export function boxesOf(elements: readonly Element[]): number[][] {
  return elements.map((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return [left, top, width, height].map(Math.round);
  });
}
