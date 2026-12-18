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
import { Banknote, Receipt, Users } from 'lucide-react';
import { collectFeatureLocales, createSudososI18n, mergeLocaleTrees, type LocaleTree } from '@sudosos/i18n';
import type { BackofficeSection } from '../sections';
import { SectionSidebar } from './SectionNav';

const features = collectFeatureLocales(
  import.meta.glob<{ default: LocaleTree }>('../features/*/locales/*.json', { eager: true }),
);
const sample = { sample: { users: 'Users', overview: 'Financial overview', vat: 'VAT groups' } };
const i18n = createSudososI18n({ en: mergeLocaleTrees(features.en, sample), nl: mergeLocaleTrees(features.nl, sample) });

const visible = () => true;
const sections: BackofficeSection[] = [
  { id: 'overview', domain: 'ledger', to: '/financial-overview', labelKey: 'sample.overview', icon: Banknote, isVisible: visible },
  { id: 'vat', domain: 'ledger', to: '/vat-groups', labelKey: 'sample.vat', icon: Receipt, isVisible: visible },
  { id: 'users', domain: 'people', to: '/users', labelKey: 'sample.users', icon: Users, isVisible: visible },
];

function Routed({ children, at }: { children: ReactNode; at: string }) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const any = createRoute({ getParentRoute: () => root, path: '$', component: () => children });
    return createRouter({
      routeTree: root.addChildren([any]),
      history: createMemoryHistory({ initialEntries: [at] }),
    });
  });
  return <RouterProvider router={router} />;
}

const meta: Meta<typeof SectionSidebar> = {
  title: 'Backoffice/Shell/SectionSidebar',
  component: SectionSidebar,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Routed at="/financial-overview/2026">
          <div className="flex h-96">
            <Story />
          </div>
        </Routed>
      </I18nextProvider>
    ),
  ],
  args: { sections },
};
export default meta;
type Story = StoryObj<typeof SectionSidebar>;

export const GroupedByDomain: Story = {
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    const nav = await canvas.findByRole('navigation', { name: 'Backoffice sections' });
    await expect(within(nav).getAllByText(/People & Access|Ledger & Accounting/).map((el) => el.textContent)).toEqual([
      'People & Access',
      'Ledger & Accounting',
    ]);
    await expect(within(nav).getByRole('link', { name: 'Financial overview' })).toHaveAttribute('aria-current', 'page');
    await expect(within(nav).getByRole('link', { name: 'VAT groups' })).not.toHaveAttribute('aria-current');
  },
};
