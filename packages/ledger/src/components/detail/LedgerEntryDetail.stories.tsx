import { expect, userEvent, within } from 'storybook/test';
import { PURCHASE_NAME, alex, hang, json, money, purchase, transfer } from './detail.fixtures';
import { detailMeta, type DetailMeta, i18n, renderDialog, type Story, type StoryParameters } from './story-kit';

const meta: DetailMeta = { ...detailMeta, title: 'Ledger/Entry detail/Shell' };
export default meta;

export const Unreadable: Story = {
  args: { entryKey: 'transfer-121' },
  parameters: { routes: { '/transfers/121': () => json(transfer(121, { amountInclVat: { ...money(10), currency: 'USD' } })) } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText('Its amount is in an unsupported format.')).toBeVisible();
    expect(canvas.queryByTestId('detail-amount')).toBeNull();
  },
};

export const OpenedFromLink: Story = {
  name: 'loads the transfer when opened without an entry',
  render: renderDialog,
  args: { entryKey: 'transfer-120' },
  parameters: {
    routes: { '/transfers/120': () => json(transfer(120, { deposit: { id: 1 } as never })) },
  } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    expect(await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Top-up' })).toBeVisible();
  },
};

export const Loading: Story = {
  name: 'loading shows a placeholder',
  args: { entryKey: 'transaction-55' },
  render: renderDialog,
  parameters: { routes: { '/transactions/55': hang } } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Loading entry' });
    expect(within(dialog).getByRole('status')).toBeVisible();
  },
};

export const NotFound: Story = {
  name: 'not found',
  render: renderDialog,
  args: { entryKey: 'transfer-404' },
  parameters: { routes: { '/transfers/404': () => json({}, 404) } } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    expect(await within(canvasElement.ownerDocument.body).findByRole('dialog', {
      name: "This entry no longer exists or isn't yours",
    })).toBeVisible();
  },
};

export const ActorOnlyPurchase: Story = {
  args: { entryKey: 'transaction-55' },
  parameters: { routes: { '/transactions/55': () => json({ ...purchase, from: alex }) } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(await canvas.findByText("This entry no longer exists or isn't yours")).toBeVisible();
    expect(canvas.queryByTestId('detail-amount')).toBeNull();
    expect(canvas.queryByText(new RegExp(PURCHASE_NAME))).toBeNull();
    expect(canvas.queryByTestId('line-total')).toBeNull();
  },
};

export const NotOwnEntry: Story = {
  name: 'someone else\'s transfer reads as not found without showing data',
  args: { entryKey: 'transfer-130' },
  parameters: {
    routes: { '/transfers/130': () => json(transfer(130, { to: alex, description: 'Secret' })) },
  } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    expect(await canvas.findByText("This entry no longer exists or isn't yours")).toBeVisible();
    expect(canvas.queryByText('Secret')).toBeNull();
  },
};

let attempts = 0;
export const DetailError: Story = {
  name: 'detail error offers retry',
  render: renderDialog,
  args: { entryKey: 'transfer-140' },
  loaders: [
    () => {
      attempts = 0;
    },
  ],
  parameters: {
    routes: {
      '/transfers/140': () => {
        attempts += 1;
        return attempts === 1 ? json({ message: 'boom' }, 500) : json(transfer(140, { deposit: { id: 1 } as never }));
      },
    },
  } satisfies StoryParameters,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole('dialog', { name: 'Could not load this entry' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
    expect(await body.findByRole('dialog', { name: 'Top-up' })).toBeVisible();
  },
};
