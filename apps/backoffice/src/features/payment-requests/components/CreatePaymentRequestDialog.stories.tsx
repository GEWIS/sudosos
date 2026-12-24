import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, spyOn, userEvent, waitFor, within } from 'storybook/test';
import { RoutedStory } from '../story-kit';
import { CreatePaymentRequestDialog } from './CreatePaymentRequestDialog';

const ALUMNUS = {
  id: 7,
  firstName: 'Anna',
  lastName: 'Jansen',
  type: 'MEMBER',
  active: false,
  deleted: false,
  canGoIntoDebt: false,
};

function stubApi(balanceCents: number) {
  return () => {
    const stub = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const request = input as Request;
      if (request.method === 'POST') {
        return Response.json({ code: 'USER_INACTIVE', message: 'Refused.' }, { status: 409 });
      }
      return request.url.includes('/balances/')
        ? Response.json({ id: 7, amount: { amount: balanceCents, currency: 'EUR', precision: 2 } })
        : Response.json({
            _pagination: { take: 15, skip: 0, count: 1 },
            records: [ALUMNUS],
          });
    });
    return () => stub.mockRestore();
  };
}

async function pickAlumnus(canvasElement: HTMLElement) {
  const body = within(canvasElement.ownerDocument.body);
  await userEvent.type(await body.findByRole('combobox', { name: 'Beneficiary' }), 'Anna');
  await userEvent.click(await body.findByRole('option', { name: /Anna Jansen/ }));
  return body;
}

const meta: Meta<typeof CreatePaymentRequestDialog> = {
  title: 'Backoffice/PaymentRequests/CreatePaymentRequestDialog',
  component: CreatePaymentRequestDialog,
  decorators: [
    (Story) => (
      <RoutedStory>
        <Story />
      </RoutedStory>
    ),
  ],
  args: {
    open: true,
    canReadBalance: true,
    listFetchedAt: 0,
    onOpenChange: fn(),
    onUnknownOutcome: fn(),
    onViewList: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof CreatePaymentRequestDialog>;

export const InactiveWithDebt: Story = {
  beforeEach: stubApi(-4275),
  play: async ({ canvasElement }) => {
    const body = await pickAlumnus(canvasElement);
    const amount = body.getByRole('textbox', { name: 'Amount (EUR)' });
    await waitFor(() => expect(amount).toHaveValue('42.75'));
    await expect(amount).toHaveAttribute('readonly');
    await expect(amount).toHaveAccessibleDescription(
      'This account is inactive, so the link can only be for its exact debt.',
    );
  },
};

export const InactiveWithoutDebt: Story = {
  beforeEach: stubApi(300),
  play: async ({ canvasElement }) => {
    const body = await pickAlumnus(canvasElement);
    await waitFor(() =>
      expect(
        body.getByText(
          'This account is inactive and has no debt, so it cannot get a payment link.',
        ),
      ).toBeVisible(),
    );
    await expect(body.getByRole('button', { name: 'Create payment request' })).toBeDisabled();
  },
};

export const InactiveRefused: Story = {
  beforeEach: stubApi(-4275),
  play: async ({ canvasElement }) => {
    const body = await pickAlumnus(canvasElement);
    await waitFor(() =>
      expect(body.getByRole('textbox', { name: 'Amount (EUR)' })).toHaveValue('42.75'),
    );
    await userEvent.click(body.getByRole('button', { name: 'Create payment request' }));
    await expect(await body.findByRole('alert')).toHaveTextContent(
      'A link can only be for its exact debt',
    );
  },
};
