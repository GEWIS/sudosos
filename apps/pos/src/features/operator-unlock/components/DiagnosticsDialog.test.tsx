// @vitest-environment happy-dom
import type {
  HomeTillInfo,
  LiveRoomState,
  PointOfSaleWithContainersResponse,
  PosSession,
  TillPerson,
} from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { useLongPress, type ColorMode, type GewisTheme } from '@sudosos/ui';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TillWorkspaceProps } from '../../../layouts/workspace';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { TillHomeView } from '../views/TillHomeView';
import { DiagnosticsDialog, type DiagnosticsDialogProps } from './DiagnosticsDialog';
import { TillDiagnostics } from './TillDiagnostics';

const mocks = vi.hoisted(() => ({
  posSession: vi.fn<() => PosSession>(),
  pointOfSale: vi.fn<() => PointOfSaleWithContainersResponse | null>(),
  person: vi.fn<() => TillPerson | null>(),
  homeTill: vi.fn<() => HomeTillInfo | null>(),
  setCurrentAsHomeTill: vi.fn<() => boolean>(),
  clearHomeTill: vi.fn<() => void>(),
  returnToHomeTill: vi.fn<() => Promise<boolean>>(),
  token: vi.fn<() => string | null>(),
  liveRoom: vi.fn<() => LiveRoomState>(),
  reconnectLive: vi.fn<() => void>(),
  refreshToken: vi.fn<() => Promise<boolean>>(),
  reloadPos: vi.fn<() => Promise<PointOfSaleWithContainersResponse | null>>(),
  colorMode: vi.fn<() => ColorMode>(),
  setColorMode: vi.fn<(mode: ColorMode) => void>(),
  theme: vi.fn<() => GewisTheme>(),
}));

vi.mock('@sudosos/api', async (original) => {
  const actual = await original<typeof import('@sudosos/api')>();
  return {
    ...actual,
    useTill: () => ({
      posSession: mocks.posSession(),
      pointOfSale: mocks.pointOfSale(),
      person: mocks.person(),
      homeTill: mocks.homeTill(),
      setCurrentAsHomeTill: mocks.setCurrentAsHomeTill,
      clearHomeTill: mocks.clearHomeTill,
      returnToHomeTill: mocks.returnToHomeTill,
      visitId: 'visit-1',
      enter: vi.fn(),
      leave: vi.fn(),
      unpair: vi.fn(),
      work: 'none' as const,
    }),
    useSession: () => ({ token: mocks.token() }),
    useAlcoholTime: () => ({ startsAt: '16:30', answer: null }),
    useLiveRoom: () => mocks.liveRoom(),
    useLiveReconnect: () => mocks.reconnectLive,
    useRefreshTillToken: () => mocks.refreshToken,
    useReloadPointOfSale: () => mocks.reloadPos,
    usePublicBanners: () => ({ data: undefined }),
  };
});

vi.mock('@sudosos/ui', async (original) => {
  const actual = await original<typeof import('@sudosos/ui')>();
  return {
    ...actual,
    useColorMode: () => mocks.colorMode(),
    setColorMode: (mode: ColorMode) => mocks.setColorMode(mode),
    useTheme: () => mocks.theme(),
  };
});

const i18n = createSudososI18n({
  en: { 'operator-unlock': en },
  nl: { 'operator-unlock': nl },
});

const NOW = new Date('2026-12-24T12:00:00Z');
const NOW_SEC = Math.floor(NOW.getTime() / 1000);
const HOUR = 3600;
const DAY = 24 * HOUR;

function makeJwt(exp: number): string {
  const encode = (value: string) =>
    btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${encode('{"alg":"none"}')}.${encode(JSON.stringify({ exp }))}.sig`;
}

const samplePos = {
  id: 5,
  name: 'Bar',
  revision: 12,
  useAuthentication: false,
  owner: { id: 1, firstName: 'Borrelcommissie', lastName: '' },
  user: { id: 90, firstName: 'Bar', lastName: '' },
  cashierRoles: [],
  theme: 'grolsch-green',
  containerCount: 2,
  containers: [],
} as unknown as PointOfSaleWithContainersResponse;

const samplePerson = {
  token: 'person-token',
  user: { id: 9, firstName: 'Anna', lastName: 'Member', active: true },
  organs: [],
  permissions: [],
  acceptedToS: 'ACCEPTED',
  endsAt: NOW.getTime() + 3_600_000,
} as unknown as TillPerson;

let host: HTMLDivElement;
let root: Root;

function render(node: ReactNode) {
  act(() => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
}

function buttonByText(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find((btn) =>
    btn.textContent?.includes(text),
  );
  if (!found) throw new Error(`No button with text "${text}"`);
  return found;
}

function finishFade(text: string) {
  const label = [...document.querySelectorAll('button span')].find(
    (span) => span.textContent === text,
  );
  if (!label) throw new Error(`No label with text "${text}"`);
  act(() => {
    label.dispatchEvent(new Event('animationend', { bubbles: true }));
  });
}

function baseProps(overrides: Partial<DiagnosticsDialogProps> = {}): DiagnosticsDialogProps {
  return {
    open: true,
    onOpenChange: vi.fn(),
    posId: 5,
    posName: 'Bar',
    posRevision: 12,
    selfService: false,
    ownerName: 'Borrelcommissie',
    theme: 'grolsch-green',
    version: '20270101',
    tokenExpSeconds: NOW_SEC + 14 * DAY + 23 * HOUR,
    liveStatus: 'live',
    liveJoins: 3,
    viewport: '1280 x 1024',
    online: true,
    colorMode: 'light',
    onColorModeChange: vi.fn(),
    onReconnectLive: vi.fn(),
    onRefreshToken: vi.fn(),
    onReloadCatalog: vi.fn(),
    refreshState: 'idle',
    reloadState: 'idle',
    reconnectState: 'idle',
    onActionDoneShown: vi.fn(),
    alcoholTime: { startsAt: '16:00', answer: { askedAt: NOW.getTime(), status: 200, body: '16:00', error: null, time: '16:00' } },
    homeTill: null,
    homeReturnState: 'idle',
    onSetHomeTill: vi.fn(),
    onClearHomeTill: vi.fn(),
    onReturnToHomeTill: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.resetAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.posSession.mockReturnValue({ state: 'paired', pointOfSale: samplePos });
  mocks.pointOfSale.mockReturnValue(samplePos);
  mocks.person.mockReturnValue(samplePerson);
  mocks.homeTill.mockReturnValue(null);
  mocks.setCurrentAsHomeTill.mockReturnValue(true);
  mocks.returnToHomeTill.mockResolvedValue(true);
  mocks.token.mockReturnValue(makeJwt(NOW_SEC + 14 * DAY + 23 * HOUR + 300));
  mocks.liveRoom.mockReturnValue({ status: 'live', joins: 2 });
  mocks.refreshToken.mockResolvedValue(true);
  mocks.reloadPos.mockResolvedValue(samplePos);
  mocks.colorMode.mockReturnValue('light');
  mocks.theme.mockReturnValue('grolsch-green');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('DiagnosticsDialog', () => {
  it('renders till info, valid token countdown, live WebSocket state, and appearance controls', () => {
    const onColorModeChange = vi.fn();
    render(<DiagnosticsDialog {...baseProps({ onColorModeChange })} />);

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('Developer options');
    expect(dialog.textContent).toContain('Bar (#5)');
    expect(dialog.textContent).toContain('#5 (rev 12)');
    expect(dialog.textContent).toContain('Staffed');
    expect(dialog.textContent).toContain('Borrelcommissie');
    expect(dialog.textContent).toContain('14d 23h');
    expect(dialog.textContent).toContain('Live');
    expect(dialog.textContent).toContain('(joins: 3)');
    expect(dialog.textContent).toContain('POS version20270101');
    expect(dialog.textContent).toContain('grolsch-green, 1280 x 1024');
    expect(dialog.textContent).not.toContain('Offline');
    expect(document.querySelector('[data-testid="diagnostics-live-dot"]')!.className).toContain(
      'bg-success',
    );

    const lightBtn = buttonByText('Light');
    const darkBtn = buttonByText('Dark');
    expect(lightBtn.getAttribute('aria-pressed')).toBe('true');
    expect(darkBtn.getAttribute('aria-pressed')).toBe('false');

    act(() => darkBtn.click());
    expect(onColorModeChange).toHaveBeenCalledWith('dark');
    act(() => lightBtn.click());
    expect(onColorModeChange).toHaveBeenCalledWith('light');
  });

  it('highlights expiring and expired tokens, handles unknown tokens, and renders all socket states and offline mode', () => {
    render(
      <DiagnosticsDialog
        {...baseProps({
          selfService: true,
          tokenExpSeconds: NOW_SEC + 2 * HOUR + 15 * 60,
          liveStatus: 'joining',
          liveJoins: 0,
          online: false,
          colorMode: 'dark',
        })}
      />,
    );
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Self-service');
    expect(dialog.textContent).toContain('2h 15m');
    expect(dialog.textContent).toContain('Connecting');
    expect(dialog.textContent).toContain('Offline');
    expect(document.querySelector('[data-testid="diagnostics-live-dot"]')!.className).toContain(
      'bg-warning',
    );
    expect(buttonByText('Dark').getAttribute('aria-pressed')).toBe('true');

    render(
      <DiagnosticsDialog
        {...baseProps({
          tokenExpSeconds: NOW_SEC - 60,
          liveStatus: 'lost',
          liveJoins: 4,
        })}
      />,
    );
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain('Expired');
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain('Not live');
    expect(document.querySelector('[data-testid="diagnostics-live-dot"]')!.className).toContain(
      'bg-destructive',
    );

    render(<DiagnosticsDialog {...baseProps({ tokenExpSeconds: undefined })} />);
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain('Unknown');
  });

  it('shows what infoscherm answered, or that the default time is used', () => {
    const askedAt = new Date(2026, 11, 24, 14, 5).getTime();
    const row = () =>
      document.querySelector('[data-testid="diagnostics-alcohol-time"]')!.textContent;
    const show = (alcoholTime: DiagnosticsDialogProps['alcoholTime']) =>
      render(<DiagnosticsDialog {...baseProps({ alcoholTime })} />);
    const answer = { askedAt, status: 200, body: '15:00', error: null, time: '15:00' };

    show({ startsAt: '15:00', answer });
    expect(row()).toBe('15:00Infoscherm answered 200 at 14:05: "15:00"');

    show({ startsAt: '16:30', answer: { ...answer, status: 500, body: 'Oops <b>', time: null } });
    expect(row()).toBe('16:30DefaultInfoscherm answered 500 at 14:05: "Oops <b>"');

    show({ startsAt: '16:30', answer: { ...answer, body: '', time: null } });
    expect(row()).toBe('16:30DefaultInfoscherm answered 200 at 14:05: nothing');

    show({
      startsAt: '16:30',
      answer: { ...answer, status: null, body: null, error: 'Failed to fetch', time: null },
    });
    expect(row()).toBe('16:30DefaultNo answer from infoscherm at 14:05: Failed to fetch');

    show({ startsAt: '16:30', answer: null });
    expect(row()).toBe('16:30DefaultWaiting for infoscherm');
  });

  it('displays action feedback states and disables buttons while pending', () => {
    render(
      <DiagnosticsDialog
        {...baseProps({
          reconnectState: 'pending',
          refreshState: 'pending',
          reloadState: 'pending',
        })}
      />,
    );
    expect(buttonByText('Reconnect WebSocket').disabled).toBe(true);
    expect(buttonByText('Refresh POS token').disabled).toBe(true);
    expect(buttonByText('Reload products').disabled).toBe(true);

    render(
      <DiagnosticsDialog
        {...baseProps({
          reconnectState: 'done',
          refreshState: 'done',
          reloadState: 'done',
        })}
      />,
    );
    expect(buttonByText('Reconnect WebSocket').textContent).toContain('Reconnected');
    expect(buttonByText('Refresh POS token').textContent).toContain('Refreshed');
    expect(buttonByText('Reload products').textContent).toContain('Reloaded');

    render(<DiagnosticsDialog {...baseProps({ refreshState: 'failed' })} />);
    expect(buttonByText('Refresh POS token').textContent).toContain('Failed');
  });

  it('renders all three home POS states and wires set, clear, and return actions', () => {
    const onSetHomeTill = vi.fn();
    const onClearHomeTill = vi.fn();
    const onReturnToHomeTill = vi.fn();

    render(
      <DiagnosticsDialog
        {...baseProps({
          homeTill: null,
          onSetHomeTill,
          onClearHomeTill,
          onReturnToHomeTill,
        })}
      />,
    );
    const homeCard = () => document.querySelector('[data-testid="diagnostics-home-till"]')!;
    expect(homeCard().textContent).toContain('Home POS');
    expect(homeCard().textContent).toContain('Not set');
    expect(homeCard().textContent).toContain('05:00 (Amsterdam)');
    act(() => buttonByText('Set Bar as home POS').click());
    expect(onSetHomeTill).toHaveBeenCalledTimes(1);

    const activeHome: HomeTillInfo = {
      id: 5,
      name: 'Bar',
      expiresAtSeconds: NOW_SEC + 14 * DAY,
      isActive: true,
      nextResetAtMs: null,
    };
    render(
      <DiagnosticsDialog
        {...baseProps({
          homeTill: activeHome,
          onSetHomeTill,
          onClearHomeTill,
          onReturnToHomeTill,
        })}
      />,
    );
    expect(homeCard().textContent).toContain('This POS');
    expect(homeCard().textContent).toContain('return here at 05:00');
    act(() => buttonByText('Clear home POS').click());
    expect(onClearHomeTill).toHaveBeenCalledTimes(1);

    const overriddenHome: HomeTillInfo = {
      id: 5,
      name: 'Bar',
      expiresAtSeconds: NOW_SEC + 14 * DAY,
      isActive: false,
      nextResetAtMs: NOW.getTime() + 12 * HOUR * 1000,
    };
    render(
      <DiagnosticsDialog
        {...baseProps({
          posId: 7,
          posName: 'Borrel',
          homeTill: overriddenHome,
          homeReturnState: 'idle',
          onSetHomeTill,
          onClearHomeTill,
          onReturnToHomeTill,
        })}
      />,
    );
    expect(homeCard().textContent).toContain('Bar (#5)');
    expect(homeCard().textContent).toContain('Returns to Bar automatically at 05:00');
    act(() => buttonByText('Return to Bar').click());
    expect(onReturnToHomeTill).toHaveBeenCalledTimes(1);
    act(() => buttonByText('Set Borrel as home').click());
    expect(onSetHomeTill).toHaveBeenCalledTimes(2);
    act(() => buttonByText('Clear').click());
    expect(onClearHomeTill).toHaveBeenCalledTimes(2);

    render(
      <DiagnosticsDialog
        {...baseProps({
          posId: 7,
          posName: 'Borrel',
          homeTill: overriddenHome,
          homeReturnState: 'pending',
        })}
      />,
    );
    expect(buttonByText('Return to Bar').disabled).toBe(true);
    expect(buttonByText('Set Borrel as home').disabled).toBe(true);
    expect(buttonByText('Clear').disabled).toBe(true);

    render(
      <DiagnosticsDialog
        {...baseProps({
          posId: 7,
          posName: 'Borrel',
          homeTill: overriddenHome,
          homeReturnState: 'failed',
        })}
      />,
    );
    expect(homeCard().textContent).toContain('Home POS pairing expired or was removed.');
  });
});

describe('TillDiagnostics and TillHomeView long-press wiring', () => {
  function LongPressSettingsWorkspace({ openSettings, openDiagnostics }: TillWorkspaceProps) {
    const press = useLongPress({
      onClick: openSettings,
      onLongPress: () => openDiagnostics?.(),
    });
    return (
      <main>
        <button aria-label="Settings" type="button" {...press} />
      </main>
    );
  }

  it('renders nothing when closed or when no point of sale is loaded', () => {
    render(<TillDiagnostics onOpenChange={vi.fn()} open={false} />);
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    mocks.pointOfSale.mockReturnValue(null);
    render(<TillDiagnostics onOpenChange={vi.fn()} open />);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('opens Developer options on a 700 ms long-press on Settings without opening Settings or asking for a PIN, and runs all actions', async () => {
    let finishRefresh!: (ok: boolean) => void;
    let finishReload!: () => void;
    mocks.refreshToken
      .mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          finishRefresh = resolve;
        }),
      )
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('network'));
    mocks.reloadPos.mockReturnValue(
      new Promise<PointOfSaleWithContainersResponse | null>((resolve) => {
        finishReload = () => resolve(samplePos);
      }),
    );

    render(<TillHomeView Workspace={LongPressSettingsWorkspace} />);

    const gear = document.querySelector<HTMLButtonElement>('button[aria-label="Settings"]')!;
    act(() => {
      gear.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }),
      );
    });
    act(() => {
      vi.advanceTimersByTime(700);
    });
    act(() => {
      gear.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
      gear.click();
    });

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('Developer options');
    expect(dialog.textContent).not.toContain('Sign in for settings');
    expect(dialog.textContent).toContain('POS versiondev');
    expect(dialog.textContent).toContain('14d 23h');

    act(() => buttonByText('Dark').click());
    expect(mocks.setColorMode).toHaveBeenCalledWith('dark');

    act(() => buttonByText('Reconnect WebSocket').click());
    expect(mocks.reconnectLive).toHaveBeenCalledTimes(1);

    const refreshBtn = buttonByText('Refresh POS token');
    act(() => {
      refreshBtn.click();
      refreshBtn.click();
    });
    expect(mocks.refreshToken).toHaveBeenCalledTimes(1);
    await act(async () => {
      finishRefresh(true);
    });
    expect(buttonByText('Refresh POS token').textContent).toContain('Refreshed');

    act(() => buttonByText('Refresh POS token').click());
    await act(async () => {
      await Promise.resolve();
    });
    expect(buttonByText('Refresh POS token').textContent).toContain('Failed');

    act(() => buttonByText('Refresh POS token').click());
    await act(async () => {
      await Promise.resolve();
    });
    expect(buttonByText('Refresh POS token').textContent).toContain('Failed');

    const reloadBtn = buttonByText('Reload products');
    act(() => {
      reloadBtn.click();
      reloadBtn.click();
    });
    expect(mocks.reloadPos).toHaveBeenCalledTimes(1);
    await act(async () => {
      finishReload();
    });
    expect(buttonByText('Reload products').textContent).toContain('Reloaded');

    act(() => {
      document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('reports a reconnect only after the room is joined again, and clears it after the fade', () => {
    const show = (live: LiveRoomState) => {
      mocks.liveRoom.mockReturnValue(live);
      render(<TillDiagnostics onOpenChange={vi.fn()} open />);
    };
    const reconnect = () => buttonByText('Reconnect WebSocket');
    mocks.reconnectLive.mockImplementation(() => {
      mocks.liveRoom.mockReturnValue({ status: 'joining', joins: 2 });
    });

    show({ status: 'live', joins: 2 });
    act(() => reconnect().click());
    expect(reconnect().disabled).toBe(true);
    expect(reconnect().textContent).toBe('Reconnect WebSocket');

    show({ status: 'live', joins: 3 });
    expect(reconnect().disabled).toBe(false);
    expect(reconnect().textContent).toContain('Reconnected');

    finishFade('Reconnected');
    expect(reconnect().textContent).toBe('Reconnect WebSocket');

    show({ status: 'lost', joins: 3 });
    expect(reconnect().textContent).toBe('Reconnect WebSocket');
  });

  it('shows a failed reconnect until the room is joined after all', () => {
    const show = (live: LiveRoomState) => {
      mocks.liveRoom.mockReturnValue(live);
      render(<TillDiagnostics onOpenChange={vi.fn()} open />);
    };
    mocks.reconnectLive.mockImplementation(() => {
      mocks.liveRoom.mockReturnValue({ status: 'joining', joins: 2 });
    });

    show({ status: 'live', joins: 2 });
    act(() => buttonByText('Reconnect WebSocket').click());
    show({ status: 'lost', joins: 2 });
    expect(buttonByText('Reconnect WebSocket').textContent).toContain('Failed');
    expect(buttonByText('Reconnect WebSocket').disabled).toBe(false);

    show({ status: 'live', joins: 3 });
    expect(buttonByText('Reconnect WebSocket').textContent).toContain('Reconnected');
  });

  it('clears "Refreshed" and "Reloaded" after the fade', async () => {
    render(<TillDiagnostics onOpenChange={vi.fn()} open />);
    await act(async () => {
      buttonByText('Refresh POS token').click();
      buttonByText('Reload products').click();
    });

    finishFade('Refreshed');
    expect(buttonByText('Refresh POS token').textContent).toBe('Refresh POS token');
    expect(buttonByText('Reload products').textContent).toContain('Reloaded');

    finishFade('Reloaded');
    expect(buttonByText('Reload products').textContent).toBe('Reload products');
  });

  it('shows a failed product reload until a retry succeeds', async () => {
    mocks.reloadPos.mockResolvedValueOnce(null);
    render(<TillDiagnostics onOpenChange={vi.fn()} open />);

    await act(async () => buttonByText('Reload products').click());
    expect(buttonByText('Reload products').textContent).toContain('Failed');
    expect(buttonByText('Reload products').textContent).not.toContain('Reloaded');

    await act(async () => buttonByText('Reload products').click());
    expect(buttonByText('Reload products').textContent).toContain('Reloaded');
    expect(buttonByText('Reload products').textContent).not.toContain('Failed');
  });

  it('prevents concurrent refresh and reload calls while a request is already in flight', async () => {
    let finishRefresh!: (ok: boolean) => void;
    let finishReload!: () => void;
    mocks.refreshToken.mockReturnValue(
      new Promise<boolean>((resolve) => {
        finishRefresh = resolve;
      }),
    );
    mocks.reloadPos.mockReturnValue(
      new Promise<PointOfSaleWithContainersResponse | null>((resolve) => {
        finishReload = () => resolve(samplePos);
      }),
    );

    render(<TillDiagnostics onOpenChange={vi.fn()} open />);

    const refreshBtn = buttonByText('Refresh POS token');
    const reloadBtn = buttonByText('Reload products');
    act(() => {
      refreshBtn.click();
      reloadBtn.click();
    });
    refreshBtn.disabled = false;
    reloadBtn.disabled = false;
    act(() => {
      refreshBtn.click();
      reloadBtn.click();
    });
    expect(mocks.refreshToken).toHaveBeenCalledTimes(1);
    expect(mocks.reloadPos).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishRefresh(true);
      finishReload();
    });
  });

  it('wires home POS set, clear, return success, return failure, and concurrency guard in TillDiagnostics', async () => {
    const onOpenChange = vi.fn();
    mocks.homeTill.mockReturnValue(null);
    render(<TillDiagnostics onOpenChange={onOpenChange} open />);

    act(() => buttonByText('Set Bar as home POS').click());
    expect(mocks.setCurrentAsHomeTill).toHaveBeenCalledTimes(1);

    mocks.homeTill.mockReturnValue({
      id: 5,
      name: 'Bar',
      expiresAtSeconds: NOW_SEC + 14 * DAY,
      isActive: true,
      nextResetAtMs: null,
    });
    render(<TillDiagnostics onOpenChange={onOpenChange} open />);
    act(() => buttonByText('Clear home POS').click());
    expect(mocks.clearHomeTill).toHaveBeenCalledTimes(1);

    const borrelPos = {
      ...samplePos,
      id: 7,
      name: 'Borrel',
    } as unknown as PointOfSaleWithContainersResponse;
    mocks.pointOfSale.mockReturnValue(borrelPos);
    mocks.homeTill.mockReturnValue({
      id: 5,
      name: 'Bar',
      expiresAtSeconds: NOW_SEC + 14 * DAY,
      isActive: false,
      nextResetAtMs: NOW.getTime() + 10 * HOUR * 1000,
    });

    let finishReturn!: (ok: boolean) => void;
    mocks.returnToHomeTill
      .mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          finishReturn = resolve;
        }),
      )
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('network'));

    render(<TillDiagnostics onOpenChange={onOpenChange} open />);

    const returnBtn = buttonByText('Return to Bar');
    act(() => {
      returnBtn.click();
      returnBtn.click();
    });
    expect(mocks.returnToHomeTill).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishReturn(true);
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    act(() => buttonByText('Return to Bar').click());
    await act(async () => {
      await Promise.resolve();
    });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="diagnostics-home-till"]')!.textContent).toContain(
      'Home POS pairing expired or was removed.',
    );

    act(() => buttonByText('Return to Bar').click());
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.querySelector('[data-testid="diagnostics-home-till"]')!.textContent).toContain(
      'Home POS pairing expired or was removed.',
    );
  });
});
