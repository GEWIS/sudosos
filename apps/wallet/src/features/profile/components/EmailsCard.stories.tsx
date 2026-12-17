import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { EmailSwitch } from '../hooks/email-switches.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { EmailsCard, type EmailsCardProps } from './EmailsCard';

const i18n = createSudososI18n({ en: { profile: en }, nl: { profile: nl } });
const onChange = fn();
const onRetry = fn();

const off: EmailSwitch[] = [
  { type: 'own', checked: false, pending: false, failed: false },
  { type: 'chargedByOther', checked: false, pending: false, failed: false },
];

const baseArgs: EmailsCardProps = { state: 'ready', switches: off, editable: true, onChange, onRetry };

const meta: Meta<typeof EmailsCard> = {
  title: 'Wallet/Profile/EmailsCard',
  component: EmailsCard,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <div className="max-w-3xl">
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  args: baseArgs,
  beforeEach: async () => {
    onChange.mockClear();
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof EmailsCard>;

export const Loading: Story = {
  args: { state: 'loading', switches: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Email me a receipt when I buy something')).toBeVisible();
    await expect(canvas.queryAllByRole('switch')).toHaveLength(0);
    await expect(canvas.getByText(/We always email you about debt/)).toBeVisible();
  },
};

export const Loaded: Story = {
  args: { switches: [off[0]!, { ...off[1]!, checked: true }] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const own = canvas.getByRole('switch', { name: 'Email me a receipt when I buy something' });
    await expect(own).toHaveAttribute('aria-checked', 'false');
    await expect(
      canvas.getByRole('switch', { name: 'Email me when someone else puts a purchase on my account' }),
    ).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(own);
    await expect(onChange).toHaveBeenCalledWith('own', true);
  },
};

export const OnlyOneTypePresent: Story = {
  name: 'Loaded with only the own-purchase receipt',
  args: { switches: [off[0]!] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getAllByRole('switch')).toHaveLength(1);
  },
};

export const Pending: Story = {
  args: { switches: [{ ...off[0]!, checked: true, pending: true }, off[1]!] },
  play: async ({ canvasElement }) => {
    const own = within(canvasElement).getByRole('switch', { name: 'Email me a receipt when I buy something' });
    await expect(own).toHaveAttribute('aria-busy', 'true');
    await expect(own).toHaveAttribute('aria-disabled', 'true');
    own.focus();
    await userEvent.keyboard(' ');
    await expect(onChange).not.toHaveBeenCalled();
    await expect(own).toHaveFocus();
  },
};

export const SaveFailed: Story = {
  name: 'Save failed and rolled back',
  args: { switches: [{ ...off[0]!, failed: true }, off[1]!] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const own = canvas.getByRole('switch', { name: 'Email me a receipt when I buy something' });
    await expect(own).toHaveAttribute('aria-checked', 'false');
    await expect(own).toHaveAccessibleDescription('That did not save. Check your connection and try again.');
  },
};

export const Failed: Story = {
  name: 'Could not be loaded',
  args: { state: 'failed', switches: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Your email choices could not be loaded.')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalled();
  },
};

export const ReadOnly: Story = {
  name: 'Read-only without the grant to change',
  args: { editable: false },
  play: async ({ canvasElement }) => {
    for (const item of within(canvasElement).getAllByRole('switch')) await expect(item).toBeDisabled();
  },
};

function Interactive(props: EmailsCardProps) {
  const [switches, setSwitches] = useState(props.switches);
  return (
    <EmailsCard
      {...props}
      switches={switches}
      onChange={(type, checked) =>
        setSwitches((current) => current.map((item) => (item.type === type ? { ...item, checked } : item)))
      }
    />
  );
}

export const LongDutch: Story = {
  name: 'Loaded in Dutch at phone width',
  globals: { viewport: { value: 'phone' } },
  render: (args) => <Interactive {...args} />,
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const canvas = within(canvasElement);
      const own = await canvas.findByRole('switch', { name: 'Mail me een bon als ik iets koop' });
      await userEvent.click(canvas.getByText('Mail me een bon als ik iets koop'));
      await expect(own).toHaveAttribute('aria-checked', 'true');
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

function LoadingBesideFailed({ width }: { width: number }) {
  return (
    <div className="grid gap-10" style={{ width }}>
      <div data-testid="loading-frame">
        <EmailsCard {...baseArgs} state="loading" switches={[]} />
      </div>
      <div data-testid="failed-frame">
        <EmailsCard {...baseArgs} state="failed" switches={[]} />
      </div>
    </div>
  );
}

async function expectSameHeight(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const height = async (id: string) => (await canvas.findByTestId(id)).getBoundingClientRect().height;
  await expect(await height('failed-frame')).toBe(await height('loading-frame'));
}

export const SameSizeAtPhoneWidth: Story = {
  name: 'Loading and failed take the same height (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  parameters: { a11y: { test: 'off' } },
  render: () => <LoadingBesideFailed width={342} />,
  play: async ({ canvasElement }) => expectSameHeight(canvasElement),
};

export const SameSizeAtDesktopWidth: Story = {
  name: 'Loading and failed take the same height (desktop column)',
  globals: { viewport: { value: 'desktop' } },
  parameters: { a11y: { test: 'off' } },
  render: () => <LoadingBesideFailed width={768} />,
  play: async ({ canvasElement }) => expectSameHeight(canvasElement),
};
