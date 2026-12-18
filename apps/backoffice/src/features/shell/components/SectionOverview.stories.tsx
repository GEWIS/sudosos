import { useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { I18nextProvider } from 'react-i18next';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { Banknote, Megaphone, Users } from 'lucide-react';
import { createSudososI18n } from '@sudosos/i18n';
import type { DomainGroup } from '../../../layouts/sections.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { SectionOverview } from './SectionOverview';

const i18n = createSudososI18n({
  en: { shell: en, sample: { users: 'Users', overview: 'Financial overview', banners: 'Banners' } },
  nl: { shell: nl, sample: { users: 'Gebruikers', overview: 'Financieel overzicht', banners: 'Banners' } },
});

const visible = () => true;
const groups: DomainGroup[] = [
  {
    domain: 'people',
    sections: [{ id: 'users', domain: 'people', to: '/users', labelKey: 'sample.users', icon: Users, isVisible: visible }],
  },
  {
    domain: 'ledger',
    sections: [
      {
        id: 'overview',
        domain: 'ledger',
        to: '/financial-overview',
        labelKey: 'sample.overview',
        icon: Banknote,
        isVisible: visible,
      },
    ],
  },
  {
    domain: 'operations',
    sections: [
      { id: 'banners', domain: 'operations', to: '/banners', labelKey: 'sample.banners', icon: Megaphone, isVisible: visible },
    ],
  },
];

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

const meta: Meta<typeof SectionOverview> = {
  title: 'Backoffice/Shell/SectionOverview',
  component: SectionOverview,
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
  args: { groups },
};
export default meta;
type Story = StoryObj<typeof SectionOverview>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { name: 'Backoffice', level: 1 })).toBeVisible();
    await expect(canvas.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'People & Access',
      'Ledger & Accounting',
      'Operations',
    ]);
    await expect(canvas.getByRole('link', { name: 'Financial overview' })).toHaveAttribute(
      'href',
      '/financial-overview',
    );
  },
};

export const NoSectionsYet: Story = {
  args: { groups: [] },
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No sections yet')).toBeVisible();
    await expect(canvas.queryByRole('link')).toBeNull();
  },
};

export const LoadedDutch: Story = {
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('nl');
    await expect(await within(canvasElement).findByRole('heading', { name: 'Grootboek & boekhouding' })).toBeVisible();
    await i18n.changeLanguage('en');
  },
};
