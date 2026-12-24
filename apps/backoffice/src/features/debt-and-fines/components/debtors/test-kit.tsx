import {
  createSudososQueryClient,
  setTokenInStorage,
  SudososApiProvider,
  type AuthenticationResponse,
  type BalanceResponse,
  type RbacAction,
  type WriteOffResponse,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  type RouteComponent,
  useSearch,
} from '@tanstack/react-router';
import { useState, type ComponentType, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import type { DebtTabProps } from '../shared/tab-props';
import { parseDebtSearch, toDebtSearchParams } from '../../hooks/search.pure';
import en from '../../locales/en.json';
import nl from '../../locales/nl.json';
import { WriteOffDetailView } from '../../views/WriteOffDetailView';

export const debtI18n = createSudososI18n({
  en: { 'debt-and-fines': en },
  nl: { 'debt-and-fines': nl },
});

const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

export function makeDebtor(
  id: number,
  firstName: string,
  cents: number,
  overrides: Partial<BalanceResponse> = {},
): BalanceResponse {
  return {
    id,
    firstName,
    lastName: 'Berg',
    type: 'MEMBER',
    active: true,
    deleted: false,
    date: '2026-03-01T12:00:00.000Z',
    amount: euros(cents),
    nrFines: 0,
    lastTransactionDate: '2026-02-01T12:00:00.000Z',
    ...overrides,
  };
}

export const ANNA = makeDebtor(10, 'Anna', -1240, {
  fine: euros(200),
  fineWaived: euros(100),
  nrFines: 2,
  fineSince: '2026-02-10T12:00:00.000Z',
});
export const BRAM = makeDebtor(11, 'Bram', -310);
export const CAS = makeDebtor(12, 'Cas', -4800, { type: 'LOCAL_USER', active: false });

export function makeWriteOff(id: number, firstName: string, cents: number): WriteOffResponse {
  const to = { id: 12, firstName, lastName: 'Berg' };
  return {
    id,
    createdAt: '2026-03-01T12:00:00.000Z',
    to,
    amount: euros(cents),
    transfer: { id: 90 + id, description: 'Write off', amountInclVat: euros(cents), to },
  };
}

export function page<T>(records: T[], count = records.length) {
  return { _pagination: { take: 20, skip: 0, count }, records };
}

export type Grant = `${RbacAction}:${string}`;

export function makeSession(userId: number, grants: readonly Grant[]): AuthenticationResponse {
  const payload = {
    user: { id: userId },
    acceptedToS: 'ACCEPTED',
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  return {
    token: `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify(payload))}.sig`,
    acceptedToS: 'ACCEPTED',
    user: {
      id: userId,
      firstName: 'Tess',
      lastName: 'Treasurer',
      type: 'MEMBER',
      active: true,
      deleted: false,
      ofAge: true,
      canGoIntoDebt: true,
      tosRequired: true,
      extensiveDataProcessing: false,
    },
    rolesWithPermissions: [
      {
        id: 1,
        name: 'SudoSOS - BAC PM',
        systemDefault: false,
        permissions: grants.map((grant) => {
          const [action, entity] = grant.split(':');
          return {
            entity,
            actions: [{ action, relations: [{ relation: 'all', attributes: ['*'] }] }],
          };
        }),
      },
    ],
    organs: [],
  } as unknown as AuthenticationResponse;
}

export const OWN_USER_ID = 1;

function makeRouter(initialPath: string, workspace: RouteComponent) {
  const root = createRootRoute({ component: Outlet });
  const route = (path: string, component: RouteComponent) =>
    createRoute({ getParentRoute: () => root, path, component });
  return createRouter({
    routeTree: root.addChildren([
      route('/debt-and-fines', workspace),
      route('/write-offs', workspace),
      route('/write-offs/$writeOffId', WriteOffDetailView),
      route('/users/$userId', () => <p>User page</p>),
      route('/transactions-transfers/transfers/$transferId', () => <p>Transfer page</p>),
    ]),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
    parseSearch: (text) => Object.fromEntries(new URLSearchParams(text)),
    stringifySearch: (search) => {
      const text = new URLSearchParams(search as Record<string, string>).toString();
      return text ? `?${text}` : '';
    },
  });
}

export function makeConnectedApp(
  Tab: ComponentType<DebtTabProps>,
  initialPath: string,
  grants: readonly Grant[],
) {
  function Workspace() {
    const search = parseDebtSearch(useSearch({ strict: false }) as Record<string, unknown>);
    return (
      <Tab
        onSearchChange={(patch) =>
          void router.navigate({
            to: router.state.location.pathname,
            search: toDebtSearchParams({ ...search, page: 1, ...patch }),
          })
        }
        search={search}
        trail={[{ label: 'Tab', to: '/debt-and-fines' }]}
      />
    );
  }
  const router = makeRouter(initialPath, Workspace);
  const session = makeSession(OWN_USER_ID, grants);
  setTokenInStorage(session.token);
  const app = (
    <I18nextProvider i18n={debtI18n}>
      <SudososApiProvider initialSession={session} queryClient={createSudososQueryClient()}>
        <RouterProvider router={router} />
      </SudososApiProvider>
    </I18nextProvider>
  );
  return { app, router };
}

export function DebtStoryFrame({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => createSudososQueryClient());
  const [router] = useState(() =>
    makeRouter('/debt-and-fines', () => (
      <div className="mx-auto flex max-w-[90rem] flex-col gap-4 p-6 lg:h-dvh lg:min-h-[45rem]">
        {children}
      </div>
    )),
  );
  return (
    <I18nextProvider i18n={debtI18n}>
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
