import type { InvoiceUserResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { UserInvoicingFrame } from './UserInvoicingTab';

const i18n = createSudososI18n({ en: { users: en }, nl: { users: nl } });

const saved: InvoiceUserResponse = {
  user: { id: 55, firstName: 'Acme', lastName: 'BV' },
  street: 'Den Dolech 2',
  postalCode: '5612 AZ',
  city: 'Eindhoven',
  country: 'Nederland',
  automatic: true,
};

const ready = {
  state: 'ready',
  canUpdate: true,
  canDelete: true,
  deleted: false,
  onSave: fn(),
  onClear: fn(),
} as const;

const meta: Meta<typeof UserInvoicingFrame> = {
  title: 'Backoffice/Users/UserInvoicingTab',
  component: UserInvoicingFrame,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <div className="mx-auto max-w-3xl p-6">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  beforeEach: async () => {
    await i18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof UserInvoicingFrame>;

export const Loading: Story = {
  args: { state: 'loading', canUpdate: true, deleted: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Billing details' })).toBeVisible();
    await expect(canvas.queryByRole('textbox')).toBeNull();
  },
};

export const Empty: Story = {
  args: { ...ready, defaults: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Street' })).toHaveValue('');
    await expect(canvas.queryByRole('button', { name: 'Clear billing details' })).toBeNull();
  },
};

export const Failed: Story = {
  args: { state: 'failed', onRetry: fn() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeVisible();
  },
};

export const Loaded: Story = {
  args: { ...ready, defaults: saved },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Street' })).toHaveValue('Den Dolech 2');
    await expect(canvas.getByRole('checkbox', { name: 'Automatic invoicing' })).toBeChecked();
    await expect(canvas.getByRole('button', { name: 'Clear billing details' })).toBeVisible();
  },
};

export const ReadOnly: Story = {
  args: { ...ready, canUpdate: false, canDelete: false, defaults: saved },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Street' })).toBeDisabled();
    await expect(canvas.queryByRole('button', { name: 'Save changes' })).toBeNull();
  },
};

function SizeSwap({ canUpdate }: { canUpdate: boolean }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div>
      <button className="sr-only" onClick={() => setLoaded(true)} type="button">
        Load
      </button>
      {loaded ? (
        <UserInvoicingFrame
          {...ready}
          canDelete={canUpdate}
          canUpdate={canUpdate}
          defaults={saved}
        />
      ) : (
        <UserInvoicingFrame canUpdate={canUpdate} deleted={false} state="loading" />
      )}
    </div>
  );
}

const keepsSize: Story['play'] = async ({ canvasElement, userEvent }) => {
  const canvas = within(canvasElement);
  const card = () => canvas.getByTestId('user-invoicing-card').getBoundingClientRect();
  const loading = card();
  await userEvent.click(canvas.getByRole('button', { name: 'Load' }));
  await expect(card().height).toBeCloseTo(loading.height, 0);
  await expect(card().width).toBeCloseTo(loading.width, 0);
};

export const LoadingKeepsSize: Story = {
  render: () => <SizeSwap canUpdate />,
  play: keepsSize,
};

export const ReadOnlyLoadingKeepsSize: Story = {
  render: () => <SizeSwap canUpdate={false} />,
  play: keepsSize,
};
