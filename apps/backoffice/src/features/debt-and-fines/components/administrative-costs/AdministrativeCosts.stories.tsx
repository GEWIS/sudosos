import {
  createSudososQueryClient,
  SudososApiProvider,
  type InactiveAdministrativeCostResponse,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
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
import { expect, fn, userEvent, within } from 'storybook/test';
import { parseDebtSearch } from '../../hooks/search.pure';
import en from '../../locales/en.json';
import nl from '../../locales/nl.json';
import type { DebtListState } from '../shared/DebtListCard';
import { HandedOutCostsCard } from './HandedOutCostsCard';

const i18n = createSudososI18n(authLocales, {
  en: { 'debt-and-fines': en },
  nl: { 'debt-and-fines': nl },
});

const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });
const FEES = Array.from({ length: 8 }, (_, index) => ({
  id: index + 1,
  createdAt: `2026-03-0${index + 1}T12:00:00.000Z`,
  from: { id: 31 + index, firstName: 'Member', lastName: `Number ${index + 1}` },
  amount: euros(1000 - index * 75),
  reported: false,
})) as InactiveAdministrativeCostResponse[];
const FEES_WITH_REPORTED = FEES.map((fee) => ({ ...fee, reported: fee.id <= 2 }));

const onRetry = fn();
const onDelete = fn();

interface HandedOutStoryProps {
  state: DebtListState;
  empty?: boolean;
  readOnly?: boolean;
  reported?: boolean;
}

function HandedOutStory({ state, empty, readOnly, reported }: HandedOutStoryProps) {
  const show = state === 'loaded' && !empty;
  return (
    <HandedOutCostsCard
      canDelete={!readOnly}
      fees={show ? (reported ? FEES_WITH_REPORTED : FEES) : []}
      linkUsers
      onDelete={onDelete}
      onRetry={onRetry}
      onSearchChange={fn()}
      search={parseDebtSearch({ tab: 'handed-out' })}
      state={state}
      trail={[]}
    />
  );
}

function StabilityHarness() {
  const [state, setState] = useState<DebtListState>('loading');
  return (
    <>
      <button
        className="sr-only"
        data-testid="toggle-loaded"
        onClick={() => setState('loaded')}
        type="button"
      >
        Toggle loaded state
      </button>
      <HandedOutStory state={state} />
    </>
  );
}

function RoutedStory({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createSudososQueryClient);
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const tab = createRoute({
      getParentRoute: () => root,
      path: '/administrative-costs',
      component: () => children,
    });
    return createRouter({
      routeTree: root.addChildren([tab]),
      history: createMemoryHistory({ initialEntries: ['/administrative-costs'] }),
    });
  });
  return (
    <I18nextProvider i18n={i18n}>
      <SudososApiProvider queryClient={queryClient}>
        <RouterProvider router={router} />
      </SudososApiProvider>
    </I18nextProvider>
  );
}

const meta: Meta<typeof HandedOutStory> = {
  title: 'Backoffice/DebtAndFines/AdministrativeCosts',
  component: HandedOutStory,
  decorators: [
    (Story) => (
      <RoutedStory>
        <div className="mx-auto flex max-w-[90rem] flex-col p-6 lg:h-dvh lg:min-h-[45rem]">
          <Story />
        </div>
      </RoutedStory>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'desktop' } },
  args: { state: 'loaded' },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Delete costs of €10,00 for Member Number 1' }),
    );
    await expect(onDelete).toHaveBeenCalled();
  },
};

export const Loading: Story = {
  args: { state: 'loading' },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('administrative-costs-handed-out-loading'),
    ).toBeVisible();
  },
};

export const Empty: Story = {
  args: { empty: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('No administrative costs have been handed out yet.'),
    ).toBeVisible();
  },
};

export const Failed: Story = {
  args: { state: 'error' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Could not load the administrative costs.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalled();
  },
};

export const ReadOnly: Story = { args: { readOnly: true } };

export const Reported: Story = {
  args: { reported: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const remove = await canvas.findByRole('button', {
      name: 'Delete costs of €10,00 for Member Number 1',
    });
    await expect(remove).toBeDisabled();
    await expect(remove).toHaveAccessibleDescription(
      'This is in a stored report. Cancel that report first.',
    );
    await expect(canvas.getAllByText('In a report')).toHaveLength(2);
  },
};

export const LoadingToLoadedStability: Story = {
  render: () => <StabilityHarness />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('administrative-costs-handed-out-loading'),
    ).toBeVisible();
    const boxes = () =>
      [
        canvas.getByTestId('administrative-costs-handed-out'),
        canvas.getAllByRole('row')[1]!,
      ].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [left, top, width, height].map(Math.round);
      });
    const before = boxes();
    await userEvent.click(canvas.getByTestId('toggle-loaded'));
    await expect(await canvas.findByRole('link', { name: 'Member Number 1' })).toBeVisible();
    await expect(boxes()).toEqual(before);
  },
};
