import {
  clearTokenInStorage,
  createSudososQueryClient,
  setTokenInStorage,
  SudososApiProvider,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { collectFeatureLocales, createSudososI18n, type LocaleTree } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, spyOn, within } from 'storybook/test';
import { BackofficeShellFrame } from '../../../layouts/BackofficeLayout';
import { parseSearch, stringifySearch } from '../../../router';
import { makeDebtor, makeSession, makeWriteOff, page } from '../components/debtors/test-kit';
import { euros, makeFine, makeRound } from '../components/fine-rounds/test-kit';
import { navItems, registerRoutes } from '../routes';

const i18n = createSudososI18n(
  authLocales,
  collectFeatureLocales(
    import.meta.glob<{ default: LocaleTree }>('./features/*/locales/*.json', {
      eager: true,
      base: '../../../',
    }),
  ),
);

const session = makeSession(1, [
  'get:Balance',
  'get:Fine',
  'create:Fine',
  'notify:Fine',
  'get:WriteOff',
  'create:WriteOff',
  'get:InactiveAdministrativeCost',
  'create:InactiveAdministrativeCost',
  'notify:InactiveAdministrativeCost',
  'delete:InactiveAdministrativeCost',
]);

const thirty = <T,>(make: (id: number) => T) =>
  Array.from({ length: 30 }, (_, index) => make(index + 1));

const report = (id: number) => ({
  id,
  reference: `Report ${id}`,
  fromDate: '2025-01-01T00:00:00.000Z',
  toDate: '2025-02-01T00:00:00.000Z',
  createdAt: '2025-02-02T12:00:00.000Z',
  createdBy: { id: 1, firstName: 'Tess', lastName: 'Treasurer' },
  cancelledAt: null,
  count: 1,
  vatPercentage: 21,
  vatAmount: euros(139),
  handedOut: euros(800),
  waived: euros(0),
  waivedCount: 0,
  totalInclVat: euros(800),
  totalExclVat: euros(661),
  totalAmountInclVat: euros(800),
  totalAmountExclVat: euros(661),
});

const LISTS: Record<string, readonly object[]> = {
  '/balances/all': thirty((id) => makeDebtor(id + 100, `Person${id}`, -1000 - id)),
  '/fines/handouts': thirty((id) => makeRound(id, [makeFine(id, 'Anna', 100)])),
  '/fines/reports': thirty(report),
  '/write-offs': thirty((id) => makeWriteOff(id, `Person${id}`, 1000 + id)),
  '/inactive-administrative-costs': thirty((id) => ({
    id,
    createdAt: '2026-03-01T12:00:00.000Z',
    from: { id: id + 200, firstName: `Person${id}`, lastName: 'Berg' },
    amount: euros(1000),
    reported: id > 28,
  })),
  '/inactive-administrative-costs/reports': thirty(report),
};

function answer(input: RequestInfo | URL) {
  const { pathname, searchParams } = new URL(
    input instanceof Request ? input.url : input,
    window.location.href,
  );
  const records = LISTS[pathname.replace(/^.*\/v1/, '')];
  if (!records) return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
  const skip = Number(searchParams.get('skip') ?? 0);
  const take = Number(searchParams.get('take') ?? 20);
  return Response.json(page(records.slice(skip, skip + take), records.length));
}

interface ScreenStoryProps {
  path: string;
  maintenanceActive?: boolean;
}

function ScreenStory({ path, maintenanceActive = false }: ScreenStoryProps) {
  const [queryClient] = useState(createSudososQueryClient);
  const [router] = useState(() => {
    const authenticated = createRootRoute({
      component: () => (
        <BackofficeShellFrame
          access={{ user: session.user as never, token: session.token, can: () => true }}
          currentPathname={path.split('?')[0]!}
          maintenanceActive={maintenanceActive}
          navItems={navItems}
          onRetryHydration={() => {}}
          onSignOut={() => {}}
          user={session.user as never}
          view="ready"
        >
          <Outlet />
        </BackofficeShellFrame>
      ),
    });
    const { authenticated: routes } = registerRoutes({ authenticated } as never);
    return createRouter({
      routeTree: authenticated.addChildren(routes as never) as never,
      history: createMemoryHistory({ initialEntries: [path] }),
      context: { queryClient } as never,
      parseSearch,
      stringifySearch,
    });
  });
  return (
    <I18nextProvider i18n={i18n}>
      <SudososApiProvider initialSession={session} queryClient={queryClient}>
        <div className="min-h-dvh bg-background text-foreground">
          <RouterProvider router={router as never} />
        </div>
      </SudososApiProvider>
    </I18nextProvider>
  );
}

const meta: Meta<typeof ScreenStory> = {
  title: 'Backoffice/DebtAndFines/Screens',
  component: ScreenStory,
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  beforeEach: async () => {
    await i18n.changeLanguage('en');
    setTokenInStorage(session.token);
    const stub = spyOn(globalThis, 'fetch').mockImplementation(async (input) => answer(input));
    return () => {
      stub.mockRestore();
      clearTokenInStorage();
    };
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/^(Page|Pagina) 1 (of|van) 2 /)).toBeVisible();
    const doc = document.documentElement;
    await expect(doc.scrollHeight).toBe(doc.clientHeight);
    await expect(doc.scrollWidth).toBe(doc.clientWidth);
    const rows = canvas.getByRole('table').parentElement!.parentElement!;
    await expect(rows.scrollHeight).toBeGreaterThan(rows.clientHeight);
    await expect(rows.scrollWidth).toBe(rows.clientWidth);
    const pager = canvas.getByRole('navigation', { name: /^(Pages|Pagina's)$/ });
    await expect(pager.getBoundingClientRect().bottom).toBeLessThan(doc.clientHeight);
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const ActiveDebtors: Story = { args: { path: '/debt-and-fines?tab=debtors' } };
export const FineRounds: Story = { args: { path: '/debt-and-fines?tab=rounds' } };
export const FineReports: Story = { args: { path: '/debt-and-fines?tab=reports' } };
export const InactiveDebtors: Story = { args: { path: '/write-offs?tab=inactive' } };
export const PastWriteOffs: Story = { args: { path: '/write-offs?tab=history' } };
export const HandedOut: Story = { args: { path: '/administrative-costs?tab=handed-out' } };
export const CostReports: Story = { args: { path: '/administrative-costs?tab=reports' } };

export const DuringMaintenance: Story = {
  args: { path: '/debt-and-fines?tab=debtors', maintenanceActive: true },
};

export const FiltersOnOneLine: Story = {
  args: { path: '/debt-and-fines?tab=debtors' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const search = await canvas.findByRole('searchbox');
    const clear = canvas.getByRole('button', { name: /^(Clear filters|Filters wissen)$/ });
    const middle = (element: HTMLElement) => {
      const { top, height } = element.getBoundingClientRect();
      return top + height / 2;
    };
    for (const font of ['', 'Verdana, "DejaVu Sans"']) {
      clear.parentElement!.style.fontFamily = font;
      await expect(Math.abs(middle(search) - middle(clear))).toBeLessThanOrEqual(1);
    }
  },
};

export const FiltersOnOneLineInDutch: Story = {
  ...FiltersOnOneLine,
  beforeEach: async () => {
    await i18n.changeLanguage('nl');
  },
};
