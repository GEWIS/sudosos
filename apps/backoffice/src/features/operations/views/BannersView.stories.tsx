import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { fn } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { BannersAdminView, type BannersAdminViewProps } from './BannersView';

const i18n = createSudososI18n({ en: { operations: en }, nl: { operations: nl } });

const banners: BannersAdminViewProps['banners'] = [
  {
    id: 1,
    name: 'Lunch deal',
    image: 'current.png',
    duration: 10,
    active: true,
    startDate: '2020-01-01T10:00:00.000Z',
    endDate: '2099-01-01T10:00:00.000Z',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 2,
    name: 'Summer announcement',
    duration: 15,
    active: false,
    startDate: '2099-06-01T10:00:00.000Z',
    endDate: '2099-07-01T10:00:00.000Z',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 3,
    name: 'Old promo',
    duration: 20,
    active: true,
    startDate: '2020-01-01T10:00:00.000Z',
    endDate: '2020-02-01T10:00:00.000Z',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
  },
];

const base: BannersAdminViewProps = {
  banners,
  pagination: { take: 25, skip: 0, count: banners.length },
  loading: false,
  fetching: false,
  error: null,
  search: { order: 'DESC', take: 25, skip: 0 },
  onSearchChange: fn(),
  onPageChange: fn(),
  onRetry: fn(),
  onCreate: fn(),
  onEdit: fn(),
  onDelete: fn(),
  onEnlarge: fn(),
  onSignOut: fn(),
  canCreate: true,
};

const meta: Meta<typeof BannersAdminView> = {
  title: 'Backoffice/Operations/Banners',
  component: BannersAdminView,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  args: base,
};

export default meta;
type Story = StoryObj<typeof BannersAdminView>;

export const Loaded: Story = {};

export const Loading: Story = {
  args: {
    banners: [],
    pagination: undefined,
    loading: true,
    fetching: true,
  },
};

export const Empty: Story = {
  args: {
    banners: [],
    pagination: { take: 25, skip: 0, count: 0 },
  },
};

export const Failed: Story = {
  args: {
    banners: [],
    pagination: undefined,
    error: 'Request failed with status 503',
  },
};

export const Stale: Story = {
  args: {
    fetching: true,
  },
};
