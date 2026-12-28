import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { receiptsSetting, type ReceiptsAnswer } from '../hooks/receipts.pure';
import type { EmailSwitch } from '../hooks/email-switches.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { SecurityPanel, type SecurityPanelProps } from './SecurityPanel';
import { SettingsCard, type SettingsCardProps } from './SettingsCard';

const i18n = createSudososI18n({ en: { profile: en }, nl: { profile: nl } });
const onChoose = fn();
const onChooseTheme = fn();
const onUseAutomaticTheme = fn();
const onRetry = fn();
const onRetryTheme = fn();
const onRetryTerms = fn();
const onDownloadData = fn();

const switches = (own: boolean, chargedByOther: boolean, extra: Partial<EmailSwitch> = {}): EmailSwitch[] => [
  { type: 'own', checked: own, pending: false, failed: false, ...extra },
  { type: 'chargedByOther', checked: chargedByOther, pending: false, failed: false },
];

const consentOn = {
  state: 'ready' as const,
  checked: true,
  pending: false,
  failed: false,
  confirming: false,
  onCheckedChange: fn(),
  onKeep: fn(),
  onStop: fn(),
};

const unlockedTheme = {
  state: 'ready' as const,
  theme: 'gepwnage-yellow' as const,
  themes: ['sudosos-red', 'gepwnage-yellow', 'grolsch-green'] as const,
  autoTheme: 'gepwnage-yellow' as const,
  isAuto: true,
  editable: true,
  pending: false,
  failed: false,
  onChoose: onChooseTheme,
  onUseAutomatic: onUseAutomaticTheme,
};

const exportReady = {
  state: 'ready' as const,
  pending: false,
  failed: false,
  downloaded: false,
  onDownload: onDownloadData,
};

const control = () => ({ open: false, onOpenChange: fn(), pending: false, failed: false });
const memberSecurity: SecurityPanelProps = {
  loading: false,
  pin: { ...control(), onSubmit: fn() },
  unlink: { ...control(), onConfirm: fn() },
  password: null,
  email: null,
  notice: null,
  passwordChanged: false,
  emailChangedTo: null,
};
const localSecurity: SecurityPanelProps = {
  ...memberSecurity,
  password: { ...control(), onSubmit: fn() },
  email: { ...control(), problem: null, onSubmit: fn() },
};

const memberSettings: SettingsCardProps = {
  receipts: { state: 'ready', setting: receiptsSetting(switches(true, false)), editable: true, onChoose },
  dataUse: {
    consent: consentOn,
    dataExport: exportReady,
    payouts: true,
    terms: { state: 'ready', acceptance: { versionNumber: '1.0', acceptedAt: '2026-09-02T10:00:00Z' } },
    onRetryTerms,
  },
  security: memberSecurity,
  theme: unlockedTheme,
  version: null,
};

const localSettings: SettingsCardProps = {
  ...memberSettings,
  security: localSecurity,
  version: { userId: 42, betaEnabled: true },
};

function Routed({ children }: { children: ReactNode }) {
  const [router] = useState(() => {
    const root = createRootRoute({ component: Outlet });
    const home = createRoute({ getParentRoute: () => root, path: '/', component: () => children });
    const terms = createRoute({ getParentRoute: () => root, path: '/terms', component: () => null });
    const payouts = createRoute({ getParentRoute: () => root, path: '/payouts', component: () => null });
    return createRouter({
      routeTree: root.addChildren([home, terms, payouts]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
  });
  return <RouterProvider router={router} />;
}

const meta: Meta<typeof SettingsCard> = {
  title: 'Wallet/Profile/SettingsCard',
  component: SettingsCard,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Routed>
          <div className="max-w-4xl">
            <Story />
          </div>
        </Routed>
      </I18nextProvider>
    ),
  ],
  args: memberSettings,
  beforeEach: async () => {
    onChoose.mockClear();
    onChooseTheme.mockClear();
    onUseAutomaticTheme.mockClear();
    onRetry.mockClear();
    onRetryTheme.mockClear();
    onRetryTerms.mockClear();
    onDownloadData.mockClear();
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof SettingsCard>;

const row = (canvasElement: HTMLElement, name: string) =>
  within(canvasElement).getByRole('button', { name: new RegExp(`^${name}`) });

export const Collapsed: Story = {
  name: 'Member: every row collapsed, each answer readable (laptop)',
  globals: { viewport: { value: 'desktop' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(row(canvasElement, 'Email receipts')).toHaveAccessibleName('Email receipts Only for my own purchases');
    await expect(row(canvasElement, 'Data use')).toHaveAccessibleName('Data use Wrapped, statistics and suggestions on');
    await expect(row(canvasElement, 'Security')).toHaveAccessibleName('Security PIN and NFC card');
    await expect(row(canvasElement, 'Colour theme')).toHaveAccessibleName('Colour theme GEPWNAGE yellow');
    for (const button of canvas.getAllByRole('button')) await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(canvas.queryByRole('button', { name: /^Password/ })).toBeNull();
    await waitFor(() => expect(canvas.queryByRole('radiogroup')).toBeNull());
    for (const button of canvas.getAllByRole('button')) {
      await expect(button.getBoundingClientRect().height).toBe(56);
    }
  },
};

export const LocalCollapsed: Story = {
  name: 'Local account in the trial build: Security and App version rows (laptop)',
  globals: { viewport: { value: 'desktop' } },
  args: localSettings,
  play: async ({ canvasElement }) => {
    await expect(row(canvasElement, 'Security')).toHaveAccessibleName('Security PIN, password, email and NFC card');
    await expect(row(canvasElement, 'Security')).toHaveAttribute('aria-expanded', 'false');
    await expect(row(canvasElement, 'App version')).toHaveAccessibleName('App version Beta enabled');
  },
};

export const SecurityExpanded: Story = {
  name: 'Security expanded with the local account actions (laptop)',
  globals: { viewport: { value: 'desktop' } },
  args: localSettings,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const security = row(canvasElement, 'Security');
    await userEvent.click(security);
    await expect(security).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Change PIN' })).toBeVisible());
    await expect(canvas.getByRole('button', { name: 'Change password' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Unlink card' })).toBeVisible();
  },
};

export const SecuritySheetOnPhone: Story = {
  name: 'Security opens as a sheet (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  args: localSettings,
  play: async ({ canvasElement }) => {
    const security = row(canvasElement, 'Security');
    await expect(security).toHaveAttribute('aria-haspopup', 'dialog');
    await userEvent.click(security);
    const sheet = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Security' });
    await expect(within(sheet).getByRole('button', { name: 'Change PIN' })).toBeVisible();
    await expect(within(sheet).getByRole('button', { name: 'Change password' })).toBeVisible();
    await expect(within(sheet).getByRole('button', { name: 'Change email' })).toBeVisible();
    await expect(within(sheet).getByRole('button', { name: 'Unlink card' })).toBeVisible();
  },
};

export const SecurityPanelActions: Story = {
  name: 'Security panel without the row wrapper',
  render: () => <SecurityPanel {...localSecurity} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Change PIN' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Change password' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Change email' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Unlink card' })).toBeVisible();
  },
};

export const ReceiptsExpanded: Story = {
  name: 'Email receipts expanded in place (laptop)',
  globals: { viewport: { value: 'desktop' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const receipts = row(canvasElement, 'Email receipts');
    await userEvent.click(receipts);
    await expect(receipts).toHaveAttribute('aria-expanded', 'true');
    const group = canvas.getByRole('radiogroup', { name: 'Email receipts' });
    await expect(within(group).getByRole('radio', { name: 'Only for my own purchases' })).toBeChecked();
    await waitFor(() => expect(canvas.getByText(/We always email you about debt/)).toBeVisible());
    await userEvent.click(within(group).getByText('Always'));
    await expect(onChoose).toHaveBeenCalledWith('always');
    await userEvent.click(row(canvasElement, 'Data use'));
    await waitFor(() => expect(canvas.queryByRole('radiogroup')).toBeNull());
    await expect(canvas.getByRole('switch', { name: /purchase history/ })).toBeChecked();
    await waitFor(() => expect(canvas.getByRole('button', { name: 'Download my data' })).toBeVisible());
    await waitFor(() => expect(canvas.getByRole('link', { name: 'Terms of Service 1.0, accepted on September 2, 2026' })).toBeVisible());
    await expect(canvas.getByRole('link', { name: 'Request a payout' })).toHaveAttribute('href', '/payouts');
  },
};

export const ReceiptsSheetOnPhone: Story = {
  name: 'Email receipts open as a sheet (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  play: async ({ canvasElement }) => {
    const receipts = row(canvasElement, 'Email receipts');
    await expect(receipts.getBoundingClientRect().height).toBe(64);
    await userEvent.click(receipts);
    const sheet = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Email receipts' });
    const view = canvasElement.ownerDocument.defaultView!;
    await waitFor(() => expect(sheet.getBoundingClientRect().bottom).toBeCloseTo(view.innerHeight, 0));
    await expect(within(sheet).getByRole('radio', { name: 'Only for my own purchases' })).toBeChecked();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(receipts).toHaveFocus());
  },
};

function LiveReceipts() {
  const [answer, setAnswer] = useState<ReceiptsAnswer>('never');
  const own = answer === 'own' || answer === 'always';
  const other = answer === 'chargedByOther' || answer === 'always';
  return (
    <SettingsCard
      {...memberSettings}
      receipts={{ state: 'ready', setting: receiptsSetting(switches(own, other)), editable: true, onChoose: setAnswer }}
    />
  );
}

export const SummaryFollowsTheChoice: Story = {
  name: 'The summary changes as the member chooses (laptop)',
  globals: { viewport: { value: 'desktop' } },
  render: () => <LiveReceipts />,
  play: async ({ canvasElement }) => {
    const receipts = row(canvasElement, 'Email receipts');
    await expect(receipts).toHaveAccessibleName('Email receipts Never');
    await userEvent.click(receipts);
    await userEvent.click(within(canvasElement).getByText('Only when someone else charges me'));
    await expect(receipts).toHaveAccessibleName('Email receipts Only when someone else charges me');
  },
};

export const ReceiptsSaving: Story = {
  name: 'Email receipts while a choice saves',
  globals: { viewport: { value: 'desktop' } },
  args: {
    receipts: {
      state: 'ready',
      setting: receiptsSetting(switches(true, true, { pending: true })),
      editable: true,
      onChoose,
    },
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(row(canvasElement, 'Email receipts'));
    const group = within(canvasElement).getByRole('radiogroup');
    await expect(group).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(within(group).getByText('Never'));
    await expect(onChoose).not.toHaveBeenCalled();
  },
};

export const ReceiptsPartlySaved: Story = {
  name: 'Email receipts after a choice only partly saved',
  globals: { viewport: { value: 'desktop' } },
  args: {
    receipts: {
      state: 'ready',
      setting: { ...receiptsSetting(switches(true, false)), failed: true },
      editable: true,
      onChoose,
    },
  },
  play: async ({ canvasElement }) => {
    const receipts = row(canvasElement, 'Email receipts');
    await expect(receipts).toHaveAccessibleName('Email receipts Only for my own purchases');
    await userEvent.click(receipts);
    const group = within(canvasElement).getByRole('radiogroup');
    await expect(within(group).getByRole('radio', { name: 'Only for my own purchases' })).toBeChecked();
    await expect(group).toHaveAccessibleDescription('That did not save. Check your connection and try again.');
  },
};

export const ReceiptsReadOnly: Story = {
  name: 'Email receipts without the grant to change them',
  globals: { viewport: { value: 'desktop' } },
  args: { receipts: { state: 'ready', setting: receiptsSetting(switches(false, true)), editable: false, onChoose } },
  play: async ({ canvasElement }) => {
    await userEvent.click(row(canvasElement, 'Email receipts'));
    for (const radio of within(canvasElement).getAllByRole('radio')) await expect(radio).toBeDisabled();
  },
};

export const ReceiptsLoading: Story = {
  name: 'Email receipts while the preferences load',
  globals: { viewport: { value: 'desktop' } },
  args: { receipts: { state: 'loading' } },
  play: async ({ canvasElement }) => {
    await expect(row(canvasElement, 'Email receipts')).toBeDisabled();
  },
};

export const ReceiptsFailed: Story = {
  name: 'Email receipts could not be loaded',
  globals: { viewport: { value: 'desktop' } },
  args: { receipts: { state: 'failed', onRetry } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Could not load')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalled();
  },
};

export const PrivacyOnly: Story = {
  name: 'Privacy row for an account without consent or export (laptop)',
  globals: { viewport: { value: 'desktop' } },
  args: {
    receipts: memberSettings.receipts,
    dataUse: { consent: null, dataExport: null, payouts: false, terms: null, onRetryTerms },
  },
  play: async ({ canvasElement }) => {
    const privacy = row(canvasElement, 'Privacy');
    await expect(privacy).toHaveAccessibleName('Privacy Request your data or close your account');
    await userEvent.click(privacy);
    await waitFor(() => expect(within(canvasElement).getByText(/Want a copy of your data/)).toBeVisible());
    await expect(within(canvasElement).queryByRole('switch')).toBeNull();
    await expect(within(canvasElement).queryByRole('button', { name: 'Download my data' })).toBeNull();
    await expect(within(canvasElement).queryByRole('link', { name: 'Request a payout' })).toBeNull();
  },
};

export const PrivacyWithExport: Story = {
  name: 'Privacy row with personal data export and no consent switch (laptop)',
  globals: { viewport: { value: 'desktop' } },
  args: {
    receipts: memberSettings.receipts,
    dataUse: { consent: null, dataExport: exportReady, payouts: false, terms: null, onRetryTerms },
  },
  play: async ({ canvasElement }) => {
    const privacy = row(canvasElement, 'Privacy');
    await expect(privacy).toHaveAccessibleName('Privacy Download your data or close your account');
    await userEvent.click(privacy);
    const button = await within(canvasElement).findByRole('button', { name: 'Download my data' });
    await waitFor(() => expect(button).toBeVisible());
    await expect(within(canvasElement).queryByRole('switch')).toBeNull();
    await userEvent.click(button);
    await expect(onDownloadData).toHaveBeenCalledOnce();
  },
};

export const DataExportDownloading: Story = {
  name: 'Data use while personal data export is downloading',
  globals: { viewport: { value: 'desktop' } },
  args: { dataUse: { ...memberSettings.dataUse, dataExport: { ...exportReady, pending: true } } },
  play: async ({ canvasElement }) => {
    await userEvent.click(row(canvasElement, 'Data use'));
    const button = await within(canvasElement).findByRole('button', { name: 'Download my data' });
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await expect(onDownloadData).not.toHaveBeenCalled();
  },
};

export const DataExportDownloaded: Story = {
  name: 'Data use right after personal data export finished',
  globals: { viewport: { value: 'desktop' } },
  args: { dataUse: { ...memberSettings.dataUse, dataExport: { ...exportReady, downloaded: true } } },
  play: async ({ canvasElement }) => {
    await userEvent.click(row(canvasElement, 'Data use'));
    await waitFor(() =>
      expect(within(canvasElement).getByRole('status')).toHaveTextContent('Your data has been downloaded.'),
    );
  },
};

export const DataExportFailed: Story = {
  name: 'Data use when personal data export fails',
  globals: { viewport: { value: 'desktop' } },
  args: { dataUse: { ...memberSettings.dataUse, dataExport: { ...exportReady, failed: true } } },
  play: async ({ canvasElement }) => {
    await userEvent.click(row(canvasElement, 'Data use'));
    await waitFor(() =>
      expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
        'Your data could not be downloaded. Check your connection and try again.',
      ),
    );
  },
};

export const TermsFailed: Story = {
  name: 'Data use with a failed terms read',
  globals: { viewport: { value: 'desktop' } },
  args: { dataUse: { ...memberSettings.dataUse, terms: { state: 'failed' } } },
  play: async ({ canvasElement }) => {
    await userEvent.click(row(canvasElement, 'Data use'));
    await waitFor(() => expect(within(canvasElement).getByText('The terms could not be loaded.')).toBeVisible());
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Try again' }));
    await expect(onRetryTerms).toHaveBeenCalled();
  },
};

export const ThemeExpanded: Story = {
  name: 'Colour theme expanded with unlocked organs (laptop)',
  globals: { viewport: { value: 'desktop' } },
  play: async ({ canvasElement }) => {
    await userEvent.click(row(canvasElement, 'Colour theme'));
    await waitFor(() => expect(within(canvasElement).getByText('Picked automatically from your organs.')).toBeVisible());
    await expect(within(canvasElement).getAllByRole('radio')).toHaveLength(3);
  },
};

export const ThemeManual: Story = {
  name: 'Colour theme overridden manually with Use automatic button (laptop)',
  globals: { viewport: { value: 'desktop' } },
  args: {
    theme: {
      ...unlockedTheme,
      theme: 'grolsch-green',
      isAuto: false,
    },
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(row(canvasElement, 'Colour theme'));
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Use automatic (GEPWNAGE yellow)' }));
    await expect(onUseAutomaticTheme).toHaveBeenCalledOnce();
  },
};

export const ThemeHidden: Story = {
  name: 'Member without unlocked organ themes hides Colour theme row',
  globals: { viewport: { value: 'desktop' } },
  args: { theme: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('button', { name: /^Colour theme/ })).toBeNull();
  },
};

export const ThemeFailed: Story = {
  name: 'Colour theme settings could not be loaded',
  globals: { viewport: { value: 'desktop' } },
  args: { theme: { state: 'failed', onRetry: onRetryTheme } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Could not load')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetryTheme).toHaveBeenCalledOnce();
  },
};

export const PasswordChanged: Story = {
  name: 'Security open right after the password changed',
  args: { ...localSettings, security: { ...localSecurity, passwordChanged: true } },
  play: async ({ canvasElement }) => {
    await userEvent.click(row(canvasElement, 'Security'));
    await waitFor(() =>
      expect(within(canvasElement).getByRole('status')).toHaveTextContent('Your password has changed.'),
    );
  },
};

export const DutchOnPhone: Story = {
  name: 'Local account in Dutch (390 px phone)',
  globals: { viewport: { value: 'phone' } },
  args: localSettings,
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      await expect(await within(canvasElement).findByRole('heading', { name: 'Mijn instellingen' })).toBeVisible();
      await expect(row(canvasElement, 'Bonnen per e-mail')).toHaveAccessibleName(
        'Bonnen per e-mail Alleen voor mijn eigen aankopen',
      );
      await expect(row(canvasElement, 'Gegevensgebruik')).toHaveAccessibleName('Gegevensgebruik Wrapped, statistieken en suggesties aan');
      await expect(row(canvasElement, 'Beveiliging')).toHaveAccessibleName(
        'Beveiliging Pincode, wachtwoord, e-mailadres en NFC-pas',
      );
      await expect(row(canvasElement, 'Kleurthema')).toBeVisible();
      await expect(row(canvasElement, 'App-versie')).toHaveAccessibleName('App-versie Bèta ingeschakeld');
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};
