import type { PayoutRequestResponse, PayoutRequestState } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button, Dialog, DialogContent } from '@sudosos/ui';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, waitFor, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { PayoutDetail, type PayoutDetailProps } from './PayoutDetail';

const i18n = createSudososI18n({ en: { payouts: en }, nl: { payouts: nl } });
const anna = { id: 7, firstName: 'Anna', lastName: 'Jansen' };
const treasurer = { id: 1, firstName: 'Tess', lastName: 'Treasurer' };
const at = (day: number) => `2026-03-0${day}T10:00:00Z`;

function request(status: PayoutRequestState, createdBy = anna): PayoutRequestResponse {
  const statuses: PayoutRequestResponse['statuses'] = [
    { id: 1, state: 'CREATED', createdAt: at(1), changedBy: createdBy },
  ];
  if (status !== 'CREATED') statuses.unshift({ id: 2, state: status, createdAt: at(2), changedBy: treasurer });
  return {
    id: 12,
    status,
    createdAt: at(1),
    updatedAt: at(2),
    requestedBy: anna,
    amount: { amount: 4250, currency: 'EUR', precision: 2 },
    closeAccount: false,
    bankAccountName: 'Anna Jansen',
    bankAccountNumber: 'NL22ABNA0528195913',
    statuses,
  };
}

interface StoryArgs {
  detail: PayoutDetailProps;
}

type ReadyProps = Extract<PayoutDetailProps, { state: 'ready' }>;

const ready = (status: PayoutRequestState, overrides: Partial<ReadyProps> = {}): StoryArgs => ({
  detail: {
    state: 'ready',
    request: request(status),
    userId: anna.id,
    notice: null,
    pdf: { download: fn(), pending: false, error: null },
    cancelButton: <Button className="h-11" variant="outline">{en.cancel.action}</Button>,
    ...overrides,
  },
});

const meta: Meta<StoryArgs> = {
  title: 'Wallet/Payouts/Detail',
  render: ({ detail }) => (
    <I18nextProvider i18n={i18n}>
      <Dialog open>
        <DialogContent aria-describedby={undefined} layout="sheet" closeLabel="Close">
          <PayoutDetail {...detail} />
        </DialogContent>
      </Dialog>
    </I18nextProvider>
  ),
  beforeEach: async () => {
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<StoryArgs>;

const dialog = (canvasElement: HTMLElement) => within(within(canvasElement.ownerDocument.body).getByRole('dialog'));

export const Waiting: Story = {
  args: ready('CREATED'),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(dialog(canvasElement).getByRole('button', { name: 'Cancel request' })).toBeVisible());
    await expect(dialog(canvasElement).queryByRole('button', { name: 'Download PDF' })).toBeNull();
  },
};
export const RequestedByTheTreasurer: Story = {
  args: ready('CREATED', { request: request('CREATED', treasurer) }),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(dialog(canvasElement).getByText('Requested for you by the treasurer')).toBeVisible());
    await expect(dialog(canvasElement).queryByText(/Tess/)).toBeNull();
  },
};
export const Approved: Story = {
  args: ready('APPROVED'),
  play: async ({ canvasElement }) => {
    const steps = dialog(canvasElement).getAllByRole('listitem');
    await expect(steps.map((step) => step.firstElementChild?.textContent)).toEqual(['Waiting', 'Approved']);
    await expect(dialog(canvasElement).queryByRole('button', { name: 'Cancel request' })).toBeNull();
  },
};
export const CancelFailed: Story = { args: ready('CREATED', { notice: 'generic' }) };
export const MakingThePdf: Story = {
  args: ready('APPROVED', { pdf: { download: fn(), pending: true, error: null } }),
};
export const PdfFailed: Story = {
  args: ready('APPROVED', { pdf: { download: fn(), pending: false, error: 'pdfFailed' } }),
};
export const Denied: Story = {
  args: ready('DENIED'),
  play: async ({ canvasElement }) => {
    await expect(dialog(canvasElement).getByRole('link')).toHaveAttribute('href', expect.stringMatching(/^mailto:/));
  },
};
export const Cancelled: Story = { args: ready('CANCELLED') };
export const Loading: Story = { args: { detail: { state: 'loading' } } };
export const NotFound: Story = { args: { detail: { state: 'notFound' } } };
export const Failed: Story = { args: { detail: { state: 'failed', onRetry: fn() } } };
