import { collectFeatureLocales, createSudososI18n, type LocaleTree } from '@sudosos/i18n';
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
import { BackofficeNotFoundContent } from './BackofficeNotFound';

const localeModules = import.meta.glob<{ default: LocaleTree }>('../features/*/locales/*.json', {
  eager: true,
});
const i18n = createSudososI18n(collectFeatureLocales(localeModules));

function StoryRouter({ children }: { children: ReactNode }) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: () => <Outlet /> });
    const index = createRoute({
      getParentRoute: () => root,
      path: '/',
      component: () => <>{children}</>,
    });
    return createRouter({
      routeTree: root.addChildren([index]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
  });

  return (
    <I18nextProvider i18n={i18n}>
      <div className="mx-auto max-w-5xl p-6">
        <RouterProvider router={router} />
      </div>
    </I18nextProvider>
  );
}

const meta: Meta<typeof BackofficeNotFoundContent> = {
  title: 'Backoffice/Layouts/BackofficeNotFoundContent',
  component: BackofficeNotFoundContent,
  decorators: [
    (Story) => (
      <StoryRouter>
        <Story />
      </StoryRouter>
    ),
  ],
  parameters: { layout: 'fullscreen' },
};

export default meta;

type Story = StoryObj<typeof BackofficeNotFoundContent>;

export const Default: Story = {};
