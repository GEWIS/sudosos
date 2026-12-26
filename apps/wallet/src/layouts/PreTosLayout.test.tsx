// @vitest-environment happy-dom
import { authLocales } from '@sudosos/auth';
import { createSudososI18n } from '@sudosos/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import walletEn from '../locales/en.json';
import walletNl from '../locales/nl.json';
import { PreTosLayout } from './PreTosLayout';

const hooks = vi.hoisted(() => ({
  session: vi.fn(),
  maintenance: vi.fn(),
  wrappedEnabled: vi.fn((_options: { enabled?: boolean }) => ({ data: undefined })),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  useSession: hooks.session,
  useMaintenance: hooks.maintenance,
  useLogout: () => vi.fn(),
  useWrappedEnabled: hooks.wrappedEnabled,
  useWrappedPreview: () => ({ data: undefined }),
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Link: ({ to, children }: { to: string; children?: ReactNode }) => <a href={to}>{children}</a>,
  Outlet: () => <div data-testid="pre-tos-outlet">ToS outlet</div>,
}));

const i18n = createSudososI18n(authLocales, { en: walletEn, nl: walletNl });

let host: HTMLDivElement;
let root: Root;

function renderLayout() {
  act(() => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <PreTosLayout />
      </I18nextProvider>,
    );
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  hooks.session.mockReturnValue({
    user: { id: 1, type: 'LOCAL_ADMIN', firstName: 'Admin' },
    token: `e30.${btoa('{}')}.sig`,
    status: 'pre-tos',
    hydrated: true,
    can: () => true,
  });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('PreTosLayout', () => {
  it('renders nothing when the session is not in pre-tos status', () => {
    hooks.session.mockReturnValue({
      user: { id: 1, type: 'LOCAL_ADMIN', firstName: 'Admin' },
      token: `e30.${btoa('{}')}.sig`,
      status: 'authenticated',
      hydrated: true,
      can: () => true,
    });
    hooks.maintenance.mockReturnValue({ active: false, blocksSession: false, isPending: false });

    renderLayout();

    expect(host.innerHTML).toBe('');
  });

  it('shows a loading status and omits Outlet while maintenance status is pending', () => {
    hooks.maintenance.mockReturnValue({ active: false, blocksSession: false, isPending: true });

    renderLayout();

    expect(host.querySelector('[role="status"]')?.textContent).toBe('Loading...');
    expect(host.querySelector('[data-testid="pre-tos-outlet"]')).toBeNull();
    expect(host.textContent).not.toContain('SudoSOS is in maintenance');
  });

  it('renders MaintenanceNotice and omits Outlet during maintenance', () => {
    hooks.maintenance.mockReturnValue({ active: true, blocksSession: false, isPending: false });

    renderLayout();

    expect(host.textContent).toContain('SudoSOS is in maintenance');
    expect(host.querySelector('[data-testid="pre-tos-outlet"]')).toBeNull();
    expect(host.textContent).not.toContain('Loading...');
  });

  it('never asks whether Wrapped is on, because a pre-ToS token may not read it', () => {
    hooks.maintenance.mockReturnValue({ active: false, blocksSession: false, isPending: false });
    renderLayout();
    expect(hooks.wrappedEnabled.mock.calls.every(([options]) => options.enabled === false)).toBe(true);
  });

  it('renders Outlet when maintenance is off', () => {
    hooks.maintenance.mockReturnValue({ active: false, blocksSession: false, isPending: false });

    renderLayout();

    expect(host.querySelector('[data-testid="pre-tos-outlet"]')?.textContent).toBe('ToS outlet');
    expect(host.textContent).not.toContain('SudoSOS is in maintenance');
    expect(host.querySelector('[role="status"]')).toBeNull();
  });

  it('pins the footer inside a viewport-height shell and scrolls only main', () => {
    hooks.maintenance.mockReturnValue({ active: false, blocksSession: false, isPending: false });

    renderLayout();

    const shell = host.firstElementChild;
    const main = host.querySelector('main');
    const footer = host.querySelector('footer');
    expect(shell?.className).toContain('h-dvh');
    expect(main?.className).toContain('min-h-0');
    expect(main?.className).toContain('overflow-y-auto');
    expect(footer?.className).toContain('shrink-0');
  });
});
