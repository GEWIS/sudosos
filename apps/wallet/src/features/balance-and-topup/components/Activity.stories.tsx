import { useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { I18nextProvider } from 'react-i18next';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import type { BaseUserResponse, DineroObject, FinancialMutationResponse } from '@sudosos/api';
import { ledgerLocales } from '@sudosos/ledger';
import { createSudososI18n } from '@sudosos/i18n';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { Activity, type ActivityProps } from './Activity';

const i18n = createSudososI18n(ledgerLocales, {
  en: { 'balance-and-topup': en },
  nl: { 'balance-and-topup': nl },
});

const ME = 1;
const eur = (amount: number): DineroObject => ({ amount, currency: 'EUR', precision: 2 });
const me: BaseUserResponse = { id: ME, firstName: 'Sam', lastName: 'Smith' };
const purchase = (id: number, cents: number, at: string, pointOfSale: string): FinancialMutationResponse => ({
  type: 'transaction',
  mutation: {
    id,
    version: 1,
    createdAt: at,
    from: me,
    createdBy: me,
    pointOfSale: { id: 3, name: pointOfSale, revision: 1, useAuthentication: false },
    value: eur(cents),
    paidByTerminal: false,
  },
});
const credit = (id: number, cents: number, at: string): FinancialMutationResponse => ({
  type: 'transfer',
  mutation: { id, createdAt: at, description: '', amountInclVat: eur(cents), to: me },
});
const records: FinancialMutationResponse[] = [
  purchase(5, 250, '2026-12-16T09:15:00Z', 'Bar'),
  purchase(4, 400, '2026-12-15T20:00:00Z', 'Kiosk'),
  credit(3, 2000, '2026-12-14T10:00:00Z'),
  purchase(2, 150, '2026-12-13T21:30:00Z', 'Bar'),
  purchase(1, 300, '2026-12-12T18:45:00Z', 'Borrel'),
];

const refetch = fn(async () => undefined as never);
const result = (state: Partial<ActivityProps['activity']>): ActivityProps['activity'] => ({
  data: undefined,
  isError: false,
  isPending: false,
  refetch,
  ...state,
});
const withRecords = (rows: FinancialMutationResponse[]) =>
  result({ data: { records: rows, _pagination: { take: 5, skip: 0, count: rows.length, nextCursor: null } } });

function Routed({ children }: { children: ReactNode }) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const home = createRoute({ getParentRoute: () => root, path: '/', component: () => children });
    const all = createRoute({ getParentRoute: () => root, path: '/activity', component: () => null });
    return createRouter({
      routeTree: root.addChildren([home, all]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
  });
  return <RouterProvider router={router} />;
}

const meta: Meta<typeof Activity> = {
  title: 'Wallet/Activity',
  component: Activity,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Routed>
          <div className="mx-auto max-w-[30rem]">
            <Story />
          </div>
        </Routed>
      </I18nextProvider>
    ),
  ],
  args: { id: ME, canOpenAll: true, activity: withRecords(records) },
};
export default meta;
type Story = StoryObj<typeof Activity>;

export const Loading: Story = {
  args: { activity: result({ isPending: true }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'Recent activity' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'See all activity' })).toBeVisible();
    await expect(canvas.getAllByRole('status')).toHaveLength(1);
    await expect(canvasElement.querySelectorAll('[data-ledger-list] li')).toHaveLength(5);
    await expect(canvas.queryByText('No activity yet')).toBeNull();
    await expect(canvas.queryByRole('button', { name: /Purchase/ })).toBeNull();
  },
};

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'Recent activity' })).toBeVisible();
    await expect(canvas.getAllByRole('button', { name: /Purchase at/ })).toHaveLength(4);
    await expect(canvas.getByRole('link', { name: 'See all activity' })).toBeVisible();
    await expect(canvas.queryByRole('status')).toBeNull();
  },
};

export const FewEntries: Story = {
  name: 'Loaded with fewer than five',
  args: { activity: withRecords(records.slice(0, 2)) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findAllByRole('button', { name: /Purchase at/ })).toHaveLength(2);
    await expect(canvas.getByRole('link', { name: 'See all activity' })).toBeVisible();
  },
};

export const Empty: Story = {
  args: { activity: withRecords([]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No activity yet')).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'See all activity' })).toBeVisible();
    await expect(canvasElement.querySelector('[data-ledger-list]')).toBeNull();
  },
};

export const Failed: Story = {
  args: { activity: result({ isError: true }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Activity unavailable')).toBeVisible();
    await expect(canvasElement.querySelector('[data-ledger-list]')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Retry activity' }));
    await expect(refetch).toHaveBeenCalled();
    await expect(canvas.getByRole('link', { name: 'See all activity' })).toBeVisible();
  },
};

export const WithoutFullHistory: Story = {
  name: 'Loading without access to the full history',
  args: { canOpenAll: false, activity: result({ isPending: true }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'Recent activity' })).toBeVisible();
    await expect(canvas.queryByRole('link')).toBeNull();
  },
};

function SideBySide({ width }: { width: number }) {
  return (
    <div className="grid gap-6" style={{ width }}>
      <div data-testid="loading-frame"><Activity id={ME} canOpenAll activity={result({ isPending: true })} /></div>
      <div data-testid="loaded-frame"><Activity id={ME} canOpenAll activity={withRecords(records)} /></div>
    </div>
  );
}

async function expectNoShift(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const loading = await canvas.findByTestId('loading-frame');
  const loaded = await canvas.findByTestId('loaded-frame');
  const rect = (element: Element) => element.getBoundingClientRect();
  const top = (frame: HTMLElement, element: Element) => rect(element).top - rect(frame).top;
  await expect(rect(loading).height).toBe(rect(loaded).height);
  await expect(rect(loading).width).toBe(rect(loaded).width);
  await expect(top(loading, within(loading).getByRole('heading', { name: 'Recent activity' }))).toBe(
    top(loaded, within(loaded).getByRole('heading', { name: 'Recent activity' })),
  );
  const rows = (frame: HTMLElement) => Array.from(frame.querySelectorAll('[data-ledger-list] li'));
  await expect(rows(loading)).toHaveLength(5);
  await expect(rows(loaded)).toHaveLength(5);
  for (const [index, row] of rows(loading).entries()) {
    await expect(top(loading, row)).toBe(top(loaded, rows(loaded)[index]!));
    await expect(rect(row).height).toBe(rect(rows(loaded)[index]!).height);
  }
  await expect(top(loading, within(loading).getByRole('link', { name: 'See all activity' }))).toBe(
    top(loaded, within(loaded).getByRole('link', { name: 'See all activity' })),
  );
}

export const SameSizeAtPhoneWidth: Story = {
  name: 'Loading and loaded cards are the same size (390 px phone)',
  render: () => <SideBySide width={342} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

export const SameSizeOnPhoneViewport: Story = {
  name: 'Loading and loaded cards are the same size on a phone viewport (1 row)',
  globals: { viewport: { value: 'phone' } },
  render: () => <SideBySide width={358} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const loading = await canvas.findByTestId('loading-frame');
    const loaded = await canvas.findByTestId('loaded-frame');
    const rect = (element: Element) => element.getBoundingClientRect();
    const top = (frame: HTMLElement, element: Element) => rect(element).top - rect(frame).top;
    await expect(rect(loading).height).toBe(rect(loaded).height);
    await expect(rect(loading).width).toBe(rect(loaded).width);
    await expect(top(loading, within(loading).getByRole('heading', { name: 'Last purchase' }))).toBe(
      top(loaded, within(loaded).getByRole('heading', { name: 'Last purchase' })),
    );
    await expect(loading.querySelectorAll('[data-ledger-list] li')).toHaveLength(1);
    await expect(loaded.querySelectorAll('[data-ledger-list] li')).toHaveLength(1);
    await expect(top(loading, within(loading).getByRole('link', { name: 'See more' }))).toBe(
      top(loaded, within(loaded).getByRole('link', { name: 'See more' })),
    );
  },
};

export const PhonePreview: Story = {
  name: 'Shows one entry and a See more link on phone',
  globals: { viewport: { value: 'phone' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'Last purchase' })).toBeVisible();
    await expect(canvas.getAllByRole('button', { name: /Purchase at/ })).toHaveLength(1);
    const seeMore = canvas.getByRole('link', { name: 'See more' });
    await expect(seeMore).toBeVisible();
    await expect(seeMore).toHaveAttribute('href', '/activity?page=1');
  },
};

export const SameSizeAtDesktopWidth: Story = {
  name: 'Loading and loaded cards are the same size (desktop column)',
  render: () => <SideBySide width={560} />,
  play: async ({ canvasElement }) => expectNoShift(canvasElement),
};

export const Dutch: Story = {
  name: 'Loading in Dutch',
  args: { activity: result({ isPending: true }) },
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const canvas = within(canvasElement);
      await expect(await canvas.findByRole('heading', { name: 'Recente activiteit' })).toBeVisible();
      await expect(canvas.getByRole('link', { name: 'Alle activiteit bekijken' })).toBeVisible();
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};
