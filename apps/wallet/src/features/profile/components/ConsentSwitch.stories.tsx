import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { ConsentControl } from '../hooks/useConsentSwitch';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import type { ConsentSwitchProps } from './ConsentSwitch';
import { DataUsePanel } from './DataUsePanel';

const i18n = createSudososI18n({ en: { profile: en }, nl: { profile: nl } });
const onCheckedChange = fn();
const onKeep = fn();
const onStop = fn();
const LABEL = /^Allow SudoSOS to use my purchase history/;

const on: ConsentSwitchProps = {
  state: 'ready',
  checked: true,
  pending: false,
  failed: false,
  confirming: false,
  onCheckedChange,
  onKeep,
  onStop,
};

function ConsentInDataUsePanel(props: ConsentSwitchProps) {
  return <DataUsePanel consent={props} dataExport={null} payouts={false} terms={null} onRetryTerms={fn()} />;
}

const meta: Meta<typeof ConsentInDataUsePanel> = {
  title: 'Wallet/Profile/ConsentSwitch',
  component: ConsentInDataUsePanel,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <div className="max-w-3xl">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  args: on,
  beforeEach: async () => {
    onCheckedChange.mockClear();
    onKeep.mockClear();
    onStop.mockClear();
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof ConsentInDataUsePanel>;

const consentSwitch = (canvasElement: HTMLElement) => within(canvasElement).getByRole('switch', { name: LABEL });
const confirmDialog = (canvasElement: HTMLElement) =>
  within(canvasElement.ownerDocument.body).getByRole('dialog', { name: 'Stop using your purchase history?' });

export const On: Story = {
  play: async ({ canvasElement }) => {
    const item = consentSwitch(canvasElement);
    await expect(item).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(item);
    await expect(onCheckedChange).toHaveBeenCalledWith(false);
  },
};

export const Off: Story = {
  args: { ...on, checked: false },
  play: async ({ canvasElement }) => {
    const item = consentSwitch(canvasElement);
    await expect(item).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(item);
    await expect(onCheckedChange).toHaveBeenCalledWith(true);
  },
};

export const ConfirmOpen: Story = {
  name: 'Asking before withdrawing',
  args: { ...on, confirming: true },
  play: async ({ canvasElement }) => {
    const dialog = confirmDialog(canvasElement);
    await expect(dialog).toHaveAccessibleDescription(
      'Your SudoSOS Wrapped and your usual products at the till will be deleted. You can turn this on again later.',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep' }));
    await expect(onKeep).toHaveBeenCalled();
    await expect(onStop).not.toHaveBeenCalled();
  },
};

export const ConfirmOpenOnPhone: Story = {
  name: 'Asking before withdrawing, as a sheet on a phone',
  globals: { viewport: { value: 'phone' } },
  args: { ...on, confirming: true },
  play: async ({ canvasElement }) => {
    const view = canvasElement.ownerDocument.defaultView!;
    const dialog = confirmDialog(canvasElement);
    await waitFor(() => expect(dialog.getBoundingClientRect().bottom).toBeCloseTo(view.innerHeight, 0));
    const stop = within(dialog).getByRole('button', { name: 'Stop' });
    await expect(stop.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await userEvent.click(stop);
    await expect(onStop).toHaveBeenCalled();
  },
};

export const Pending: Story = {
  args: { ...on, checked: false, pending: true },
  play: async ({ canvasElement }) => {
    const item = consentSwitch(canvasElement);
    await expect(item).toHaveAttribute('aria-busy', 'true');
    await expect(item).toHaveAttribute('aria-disabled', 'true');
    item.focus();
    await userEvent.keyboard(' ');
    await expect(onCheckedChange).not.toHaveBeenCalled();
    await expect(item).toHaveFocus();
  },
};

export const Failed: Story = {
  name: 'Save failed and rolled back',
  args: { ...on, failed: true },
  play: async ({ canvasElement }) => {
    const item = consentSwitch(canvasElement);
    await expect(item).toHaveAttribute('aria-checked', 'true');
    await expect(item).toHaveAccessibleDescription('That did not save. Check your connection and try again.');
  },
};

export const Loading: Story = {
  args: { state: 'loading' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(LABEL)).toBeVisible();
    await expect(canvas.queryByRole('switch')).toBeNull();
  },
};

function Interactive() {
  const [checked, setChecked] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const control: ConsentControl = {
    checked,
    pending: false,
    failed: false,
    confirming,
    onCheckedChange: (next) => (next ? setChecked(true) : setConfirming(true)),
    onKeep: () => setConfirming(false),
    onStop: () => {
      setConfirming(false);
      setChecked(false);
    },
  };
  return <ConsentInDataUsePanel state="ready" {...control} />;
}

export const KeepReturnsFocus: Story = {
  name: 'Keep leaves it on and returns focus to the switch',
  render: () => <Interactive />,
  play: async ({ canvasElement }) => {
    const item = consentSwitch(canvasElement);
    await userEvent.click(item);
    await userEvent.click(within(confirmDialog(canvasElement)).getByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(item).toHaveFocus());
    await expect(item).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(item);
    await userEvent.click(within(confirmDialog(canvasElement)).getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(item).toHaveFocus());
    await expect(item).toHaveAttribute('aria-checked', 'false');
  },
};

export const LongDutch: Story = {
  name: 'Asking in Dutch at phone width',
  globals: { viewport: { value: 'phone' } },
  args: { ...on, confirming: true },
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', {
        name: 'Je aankoopgeschiedenis niet meer gebruiken?',
      });
      await expect(within(dialog).getByRole('button', { name: 'Aanlaten' })).toBeVisible();
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

function LoadingBesideLoaded({ width }: { width: number }) {
  return (
    <div className="grid gap-10" style={{ width }}>
      <div data-testid="loading-frame">
        <ConsentInDataUsePanel state="loading" />
      </div>
      <div data-testid="loaded-frame">
        <ConsentInDataUsePanel {...on} />
      </div>
    </div>
  );
}

async function expectSameHeight(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const height = async (id: string) => (await canvas.findByTestId(id)).getBoundingClientRect().height;
  await expect(await height('loading-frame')).toBe(await height('loaded-frame'));
}

export const SameSizeAtPhoneWidth: Story = {
  name: 'Loading and loaded take the same height (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  parameters: { a11y: { test: 'off' } },
  render: () => <LoadingBesideLoaded width={342} />,
  play: async ({ canvasElement }) => expectSameHeight(canvasElement),
};

export const SameSizeAtDesktopWidth: Story = {
  name: 'Loading and loaded take the same height (desktop column)',
  globals: { viewport: { value: 'desktop' } },
  parameters: { a11y: { test: 'off' } },
  render: () => <LoadingBesideLoaded width={768} />,
  play: async ({ canvasElement }) => expectSameHeight(canvasElement),
};
