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
import { collectFeatureLocales, createSudososI18n, type LocaleTree } from '@sudosos/i18n';
import { AccessUnknownView, CheckingAccess, NoAccessToPage, NoAccessView } from './AccessViews';

const i18n = createSudososI18n(
  collectFeatureLocales(import.meta.glob<{ default: LocaleTree }>('../features/*/locales/*.json', { eager: true })),
);

function Routed({ children }: { children: ReactNode }) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const home = createRoute({ getParentRoute: () => root, path: '/', component: () => children });
    return createRouter({
      routeTree: root.addChildren([home]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
  });
  return <RouterProvider router={router} />;
}

const meta: Meta = {
  title: 'Backoffice/Shell/Access',
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Routed>
          <Story />
        </Routed>
      </I18nextProvider>
    ),
  ],
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const NoAccess: Story = {
  render: () => <NoAccessView />,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('region', { name: 'You have no access to the backoffice' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Go to Wallet' })).toHaveAttribute('href', '/');
  },
};

export const NoAccessToThisPage: Story = {
  render: () => <NoAccessToPage />,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('region', { name: 'You have no access to this page' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Go to the backoffice home' })).toBeVisible();
  },
};

const retry = fn();

export const AccessUnknown: Story = {
  render: () => <AccessUnknownView onRetry={retry} />,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('region', { name: "We couldn't check your access" })).toBeVisible();
    await expect(canvas.queryByText('You have no access to the backoffice')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(retry).toHaveBeenCalledOnce();
  },
};

export const Checking: Story = {
  render: () => <CheckingAccess />,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    await expect(await within(canvasElement).findByRole('status')).toHaveTextContent('Checking your access...');
  },
};

export const NoAccessDutch: Story = {
  render: () => <NoAccessView />,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('nl');
    await expect(await within(canvasElement).findByRole('link', { name: 'Naar Wallet' })).toBeVisible();
    await i18n.changeLanguage('en');
  },
};
