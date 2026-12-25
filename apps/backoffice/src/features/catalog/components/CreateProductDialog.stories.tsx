import {
  createSudososQueryClient,
  SudososApiProvider,
  type ProductCategoryResponse,
  type VatGroupResponse,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, waitFor, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { CreateProductDialog, type CreateProductDialogProps } from './CreateProductDialog';

const i18n = createSudososI18n({ en: { catalog: en }, nl: { catalog: nl } });

const CATEGORIES: readonly ProductCategoryResponse[] = [
  { id: 1, name: 'Alcohol' },
  { id: 2, name: 'Beer', parent: { id: 1, name: 'Alcohol' } },
];

const VAT_GROUPS: readonly VatGroupResponse[] = [
  { id: 1, name: 'Low', percentage: 9, hidden: false, deleted: false },
  { id: 2, name: 'High', percentage: 21, hidden: false, deleted: false },
];

function DialogStory(props: CreateProductDialogProps) {
  const [queryClient] = useState(() => createSudososQueryClient());
  return (
    <I18nextProvider i18n={i18n}>
      <SudososApiProvider queryClient={queryClient}>
        <CreateProductDialog {...props} />
      </SudososApiProvider>
    </I18nextProvider>
  );
}

async function expectFooterClearOfFields() {
  const dialogElement = await within(document.body).findByRole('dialog');
  await waitFor(() =>
    expect(dialogElement.getAnimations({ subtree: true }).every((a) => a.playState !== 'running')).toBe(
      true,
    ),
  );
  const dialog = within(dialogElement);
  const frame = dialogElement.getBoundingClientRect();
  await expect(frame.top).toBeGreaterThanOrEqual(0);
  await expect(frame.bottom).toBeLessThanOrEqual(window.innerHeight);

  const create = dialog.getByRole('button', { name: 'Create' });
  await expect(create.getBoundingClientRect().bottom).toBeLessThanOrEqual(frame.bottom);

  const body = dialogElement.querySelector<HTMLElement>('[data-dialog-body]')!;
  body.scrollTop = body.scrollHeight;
  const lastField = dialog.getAllByRole('checkbox').at(-1)!;
  const footer = create.parentElement!;
  await expect(lastField.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    footer.getBoundingClientRect().top,
  );
  await expect(frame.bottom - footer.getBoundingClientRect().bottom).toBeLessThanOrEqual(1);
}

const meta: Meta<typeof CreateProductDialog> = {
  title: 'Backoffice/Catalog/CreateProductDialog',
  component: CreateProductDialog,
  render: (args) => <DialogStory {...args} />,
  parameters: {
    viewport: {
      options: {
        shortPhone: {
          name: 'Short phone 390 × 664',
          styles: { width: '390px', height: '664px' },
          type: 'mobile',
        },
        shortDesktop: {
          name: 'Short desktop 1280 × 720',
          styles: { width: '1280px', height: '720px' },
          type: 'desktop',
        },
      },
    },
  },
  args: {
    open: true,
    onOpenChange: fn(),
    onCreated: fn(),
    organs: [{ id: 10, name: 'BAC', productSelfService: true }],
    categories: CATEGORIES,
    vatGroups: VAT_GROUPS,
  },
  beforeEach: async () => {
    await i18n.changeLanguage('en');
  },
};

export default meta;
type Story = StoryObj<typeof CreateProductDialog>;

export const Desktop: Story = {
  globals: { viewport: { value: 'desktop' } },
  play: expectFooterClearOfFields,
};

export const ShortDesktop: Story = {
  globals: { viewport: { value: 'shortDesktop' } },
  play: expectFooterClearOfFields,
};

export const ShortPhone: Story = {
  globals: { viewport: { value: 'shortPhone' } },
  play: expectFooterClearOfFields,
};
