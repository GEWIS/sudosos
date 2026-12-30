import type { PointOfSaleResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { emptyKeypad } from '../hooks/keypad.pure';
import type { Unlock } from '../hooks/useUnlock';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import {
  DiagnosticsDialog,
  type DiagnosticsAction,
  type DiagnosticsDialogProps,
} from './DiagnosticsDialog';
import { LinkCardDialog } from './LinkCardDialog';
import {
  SettingsDialog,
  SettingsSignInDialog,
  type SettingsDialogProps,
} from './SettingsDialog';

const i18n = createSudososI18n({
  en: { 'operator-unlock': en },
  nl: { 'operator-unlock': nl },
});

const noop = fn();
const borrel = { id: 1, firstName: 'Borrelcommissie', lastName: '' };
const activities = { id: 2, firstName: 'Activiteitencommissie', lastName: '' };
const tills = [
  { id: 5, name: 'Bar', useAuthentication: true, owner: borrel },
  { id: 7, name: 'Terrace', useAuthentication: false, owner: borrel },
  { id: 9, name: 'Boardroom', useAuthentication: true, owner: activities },
] as PointOfSaleResponse[];
const manyTills = [
  ...tills,
  { id: 11, name: 'Borrel by the pond with a long name', useAuthentication: false, owner: borrel },
  { id: 12, name: 'Kiosk', useAuthentication: true, owner: borrel },
  { id: 13, name: 'Lunch', useAuthentication: false, owner: activities },
  { id: 14, name: 'Trip', useAuthentication: false, owner: activities },
  { id: 15, name: 'Gala', useAuthentication: false, owner: activities },
  { id: 16, name: 'Barbecue', useAuthentication: false, owner: activities },
  { id: 17, name: 'Pub quiz', useAuthentication: true, owner: activities },
  { id: 18, name: 'Sports day', useAuthentication: false, owner: activities },
  { id: 19, name: 'Movie night', useAuthentication: true, owner: activities },
  { id: 20, name: 'Ski trip', useAuthentication: false, owner: activities },
  { id: 21, name: 'Karaoke', useAuthentication: true, owner: activities },
  { id: 22, name: 'Game night', useAuthentication: false, owner: activities },
] as PointOfSaleResponse[];

const baseSettings: SettingsDialogProps = {
  open: true,
  onOpenChange: noop,
  currentTillId: 5,
  inOrgan: true,
  tills,
  isError: false,
  onRetry: noop,
  switchingId: null,
  switchFailed: false,
  onSwitch: noop,
  canUnpair: true,
  confirmingUnpair: false,
  onRequestUnpair: noop,
  onCancelUnpair: noop,
  onConfirmUnpair: noop,
};

const sampleUnlock: Unlock = {
  keypad: emptyKeypad,
  status: 'typing',
  refusal: null,
  press: noop,
  selectField: noop,
  closeRefusal: noop,
  submitCard: noop,
};

const nowSeconds = Math.floor(Date.now() / 1000);

const baseDiagnostics: DiagnosticsDialogProps = {
  open: true,
  onOpenChange: noop,
  posId: 5,
  posName: 'Bar',
  posRevision: 12,
  selfService: false,
  ownerName: 'Borrelcommissie',
  theme: 'grolsch-green',
  version: '20270101',
  tokenExpSeconds: nowSeconds + 14 * 24 * 3600 + 23 * 3600,
  liveStatus: 'live',
  liveJoins: 3,
  viewport: '1280 x 1024',
  online: true,
  colorMode: 'light',
  onColorModeChange: noop,
  onReconnectLive: noop,
  onRefreshToken: noop,
  onReloadCatalog: noop,
  refreshState: 'idle',
  reloadState: 'idle',
  reconnectState: 'idle',
  onActionDoneShown: noop,
  alcoholTime: { startsAt: '16:00', answer: { askedAt: Date.now(), status: 200, body: '16:00', error: null, time: '16:00' } },
  homeTill: null,
  homeReturnState: 'idle',
  onSetHomeTill: noop,
  onClearHomeTill: noop,
  onReturnToHomeTill: noop,
};

const meta: Meta = {
  title: 'POS/Till dialogs',
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'till' } },
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
};

export default meta;
type Story = StoryObj;

export const SettingsLoading: Story = {
  render: () => <SettingsDialog {...baseSettings} tills={undefined} />,
};

export const SettingsLoaded: Story = {
  render: () => <SettingsDialog {...baseSettings} />,
  play: async () => {
    const dialog = within(document.body).getByRole('dialog');
    await expect(within(dialog).getByRole('button', { name: /Bar/ })).toBeDisabled();
    await expect(within(dialog).getByRole('button', { name: 'Terrace' })).toBeEnabled();
  },
};

export const SettingsManyTills: Story = {
  render: () => <SettingsDialog {...baseSettings} tills={manyTills} />,
  play: async () => {
    const dialog = within(document.body).getByRole('dialog');
    await Promise.all(dialog.getAnimations().map(({ finished }) => finished));
    await expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight);
    for (const tile of within(dialog).getAllByRole('button', { name: /Bar|Terrace|Kiosk/ })) {
      await expect(tile.offsetHeight).toBeGreaterThanOrEqual(80);
    }
    await expect(
      within(dialog).getByRole('group', { name: 'Activiteitencommissie' }),
    ).toBeInTheDocument();
  },
};

export const SettingsSearchTills: Story = {
  render: () => <SettingsDialog {...baseSettings} tills={manyTills} />,
  play: async () => {
    const element = within(document.body).getByRole('dialog');
    await Promise.all(element.getAnimations().map(({ finished }) => finished));
    const dialog = within(element);
    const search = dialog.getByRole('searchbox', { name: 'Search POS' });
    await expect(search).not.toHaveFocus();
    await userEvent.type(search, 'kiosk');
    await expect(dialog.getByRole('button', { name: 'Kiosk' })).toBeEnabled();
    await expect(dialog.queryByRole('button', { name: 'Terrace' })).toBeNull();
    await userEvent.type(search, 'x');
    await expect(dialog.getByText('No POS matches "kioskx".')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Clear search' }));
    await expect(dialog.getByRole('button', { name: 'Terrace' })).toBeEnabled();
  },
};

export const SettingsSwitching: Story = {
  render: () => <SettingsDialog {...baseSettings} switchingId={7} />,
};

export const SettingsWithCardReaders: Story = {
  render: () => (
    <SettingsDialog
      {...baseSettings}
      cardReaders={[
        {
          id: 'tmr_bar',
          name: 'Bar reader',
          lastSeenAt: '2026-12-24T20:00:00.000Z',
          available: true,
        },
        {
          id: 'tmr_terrace',
          name: 'Terrace reader',
          lastSeenAt: '2026-12-24T20:00:00.000Z',
          available: true,
        },
      ]}
      onSelectReader={noop}
      selectedReaderId="tmr_bar"
    />
  ),
  play: async () => {
    const dialog = within(document.body).getByRole('dialog');
    await Promise.all(dialog.getAnimations().map(({ finished }) => finished));
    await expect(within(dialog).getByTestId('settings-readers-area')).toBeVisible();
    await expect(within(dialog).getByRole('button', { name: /Bar reader/ })).toHaveTextContent(
      'Selected',
    );
    await expect(within(dialog).getByRole('button', { name: 'Terrace reader' })).toBeEnabled();
  },
};

function SizeCheckDialog({ loadedTills }: { loadedTills: PointOfSaleResponse[] }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <button data-testid="finish-loading" onClick={() => setLoaded(true)} type="button">
        Finish loading
      </button>
      <SettingsDialog {...baseSettings} tills={loaded ? loadedTills : undefined} />
    </>
  );
}

export const SettingsLoadingAndLoadedKeepSameSize: Story = {
  render: () => <SizeCheckDialog loadedTills={manyTills} />,
  play: async () => {
    const body = within(document.body);
    const dialog = body.getByRole('dialog');
    const before = { width: dialog.offsetWidth, height: dialog.offsetHeight };
    (body.getByTestId('finish-loading') as HTMLButtonElement).click();
    await waitFor(async () => {
      await expect(body.getByRole('button', { name: 'Terrace' })).toBeVisible();
    });
    const after = { width: dialog.offsetWidth, height: dialog.offsetHeight };
    await expect(after).toEqual(before);
  },
};

export const SettingsEmpty: Story = {
  render: () => <SettingsDialog {...baseSettings} canUnpair={false} inOrgan={false} tills={[]} />,
};

export const SettingsAdminOnlyUnpair: Story = {
  render: () => <SettingsDialog {...baseSettings} canUnpair inOrgan={false} tills={[]} />,
};

export const SettingsFailed: Story = {
  render: () => <SettingsDialog {...baseSettings} isError tills={undefined} />,
};

export const SettingsConfirmUnpair: Story = {
  render: () => <SettingsDialog {...baseSettings} confirmingUnpair />,
};

export const SettingsHomeOverridden: Story = {
  render: () => (
    <SettingsDialog
      {...baseSettings}
      currentTillId={7}
      homeTill={{
        id: 5,
        name: 'Bar',
        expiresAtSeconds: nowSeconds + 14 * 24 * 3600,
        isActive: false,
        nextResetAtMs: (nowSeconds + 12 * 3600) * 1000,
      }}
      onReturnToHomeTill={noop}
    />
  ),
  play: async () => {
    const dialog = within(document.body).getByRole('dialog');
    await Promise.all(dialog.getAnimations().map(({ finished }) => finished));
    await expect(within(dialog).getByTestId('settings-home-till')).toBeVisible();
    await expect(within(dialog).getByText('Home POS: Bar')).toBeVisible();
    await expect(within(dialog).getByRole('button', { name: 'Return to Bar' })).toBeEnabled();
  },
};

export const SettingsStaffedSignIn: Story = {
  render: () => <SettingsSignInDialog onOpenChange={noop} open unlock={sampleUnlock} />,
  play: async () => {
    const body = within(document.body);
    const dialog = body.getByRole('dialog');
    await Promise.all(dialog.getAnimations().map(({ finished }) => finished));
    const box = dialog.getBoundingClientRect();
    await expect(Math.round(box.width)).toBe(420);
    await expect(box.height).toBeLessThan(window.innerHeight);
    await expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
    await expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight);
    await expect(within(dialog).getByRole('button', { name: 'Close' })).toBeVisible();
    await expect(within(dialog).getByRole('button', { name: 'E' })).toBeVisible();
    await expect(within(dialog).getByText('Or tap your card')).toBeVisible();
  },
};

export const SettingsStaffedSignInOnTablet: Story = {
  globals: { viewport: { value: 'tillTablet' } },
  render: () => <SettingsSignInDialog onOpenChange={noop} open unlock={sampleUnlock} />,
  play: async () => {
    const body = within(document.body);
    const dialog = body.getByRole('dialog');
    await Promise.all(dialog.getAnimations().map(({ finished }) => finished));
    const box = dialog.getBoundingClientRect();
    await expect(Math.round(box.width)).toBe(420);
    await expect(box.left).toBeGreaterThanOrEqual(0);
    await expect(box.right).toBeLessThanOrEqual(window.innerWidth);
    await expect(box.top).toBeGreaterThanOrEqual(0);
    await expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
    await expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
    await expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight);
    await expect(within(dialog).getByRole('button', { name: 'Close' })).toBeVisible();
    await expect(within(dialog).getByText('Or tap your card')).toBeVisible();
    const keys = dialog.querySelectorAll<HTMLElement>('[data-key]');
    await expect(keys.length).toBe(12);
    await expect(within(dialog).getByRole('button', { name: 'E' })).toBeVisible();
    for (const key of keys) {
      const rect = key.getBoundingClientRect();
      await expect(rect.left).toBeGreaterThanOrEqual(box.left);
      await expect(rect.right).toBeLessThanOrEqual(box.right);
      await expect(rect.top).toBeGreaterThanOrEqual(box.top);
      await expect(rect.bottom).toBeLessThanOrEqual(box.bottom);
    }
  },
};

export const SettingsStaffedSignInDark: Story = {
  globals: { mode: 'dark' },
  render: () => <SettingsSignInDialog onOpenChange={noop} open unlock={sampleUnlock} />,
};

export const LinkCardWaiting: Story = {
  render: () => <LinkCardDialog onOpenChange={noop} open status="waiting" />,
};

export const LinkCardLinked: Story = {
  render: () => <LinkCardDialog onOpenChange={noop} open status="linked" />,
};

export const LinkCardInUse: Story = {
  render: () => <LinkCardDialog onOpenChange={noop} open status="in-use" />,
};

export const DiagnosticsOpen: Story = {
  render: () => <DiagnosticsDialog {...baseDiagnostics} />,
  play: async () => {
    const dialog = within(document.body).getByRole('dialog');
    await Promise.all(dialog.getAnimations().map(({ finished }) => finished));
    await expect(within(dialog).getByText('Developer options')).toBeVisible();
    await expect(within(dialog).getByText('#5 (rev 12)')).toBeVisible();
    await expect(within(dialog).getByText('20270101')).toBeVisible();
    await expect(within(dialog).getByRole('button', { name: 'Light' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  },
};

function DiagnosticsWithInstantActions() {
  const [done, setDone] = useState<readonly DiagnosticsAction[]>([]);
  const finish = (action: DiagnosticsAction) => () => setDone((now) => [...now, action]);
  const stateOf = (action: DiagnosticsAction) => (done.includes(action) ? 'done' : 'idle');
  return (
    <DiagnosticsDialog
      {...baseDiagnostics}
      onActionDoneShown={(action) => setDone((now) => now.filter((other) => other !== action))}
      onReconnectLive={finish('reconnect')}
      onRefreshToken={finish('refresh')}
      onReloadCatalog={finish('reload')}
      reconnectState={stateOf('reconnect')}
      refreshState={stateOf('refresh')}
      reloadState={stateOf('reload')}
    />
  );
}

export const DiagnosticsActionResultFades: Story = {
  render: () => <DiagnosticsWithInstantActions />,
  play: async () => {
    const dialog = within(document.body).getByRole('dialog');
    await Promise.all(dialog.getAnimations().map(({ finished }) => finished));
    for (const [button, result] of [
      ['Reconnect WebSocket', 'Reconnected'],
      ['Refresh POS token', 'Refreshed'],
      ['Reload products', 'Reloaded'],
    ] as const) {
      await userEvent.click(within(dialog).getByRole('button', { name: button }));
      await expect(within(dialog).getByText(result)).toBeVisible();
      await waitFor(() => expect(within(dialog).queryByText(result)).toBeNull(), {
        timeout: 5000,
      });
    }
  },
};

export const DiagnosticsDark: Story = {
  globals: { mode: 'dark' },
  render: () => <DiagnosticsDialog {...baseDiagnostics} colorMode="dark" />,
};

export const DiagnosticsOfflineAndExpiring: Story = {
  render: () => (
    <DiagnosticsDialog
      {...baseDiagnostics}
      liveJoins={2}
      liveStatus="lost"
      online={false}
      refreshState="failed"
      selfService
      tokenExpSeconds={nowSeconds + 45 * 60}
    />
  ),
  play: async () => {
    const dialog = within(document.body).getByRole('dialog');
    await Promise.all(dialog.getAnimations().map(({ finished }) => finished));
    await expect(within(dialog).getByText('Offline')).toBeVisible();
    await expect(within(dialog).getByText('Not live')).toBeVisible();
    await expect(within(dialog).getByText('Failed')).toBeVisible();
  },
};

export const DiagnosticsHomeOverridden: Story = {
  render: () => (
    <DiagnosticsDialog
      {...baseDiagnostics}
      homeTill={{
        id: 5,
        name: 'Bar',
        expiresAtSeconds: nowSeconds + 14 * 24 * 3600,
        isActive: false,
        nextResetAtMs: (nowSeconds + 12 * 3600) * 1000,
      }}
      posId={7}
      posName="Borrel"
    />
  ),
  play: async () => {
    const dialog = within(document.body).getByRole('dialog');
    await Promise.all(dialog.getAnimations().map(({ finished }) => finished));
    await expect(within(dialog).getByTestId('diagnostics-home-till')).toBeVisible();
    await expect(within(dialog).getByText('Bar (#5)')).toBeVisible();
    await expect(within(dialog).getByRole('button', { name: 'Return to Bar' })).toBeEnabled();
  },
};
