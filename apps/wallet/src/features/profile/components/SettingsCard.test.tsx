// @vitest-environment happy-dom
import { createSudososQueryClient, SudososApiProvider } from '@sudosos/api';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { button, host, render } from '../../../../test/activity-harness';
import { WalletFooter } from '../../../layouts/WalletFooter';
import { SettingsCard, type SettingsCardProps } from './SettingsCard';

const settings = (betaEnabled: boolean | null): SettingsCardProps => ({
  receipts: null,
  dataUse: { consent: null, terms: null, onRetryTerms: vi.fn() },
  password: null,
  version: betaEnabled === null ? null : { userId: 1, betaEnabled },
});

const versionRow = () =>
  [...host.querySelectorAll('button[aria-expanded]')].find((item) => item.textContent?.startsWith('App version'));

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  localStorage.removeItem('sudosos_theme');
  delete document.documentElement.dataset.theme;
  vi.unstubAllEnvs();
});

it.each([
  [true, 'Beta enabled', 'Disable beta'],
  [false, 'Beta disabled', 'Enable beta'],
] as const)('reads the app version and offers the opposite switch when beta is %s', (betaEnabled, value, action) => {
  render(<SudososApiProvider><SettingsCard {...settings(betaEnabled)} /></SudososApiProvider>);
  expect(versionRow()?.textContent).toBe(`App version${value}`);
  act(() => (versionRow() as HTMLButtonElement).click());
  expect(button(action)).toBeDefined();
});

it('has no App version row outside the trial build', () => {
  render(<SudososApiProvider><SettingsCard {...settings(null)} /></SudososApiProvider>);
  expect(versionRow()).toBeUndefined();
});

it('blocks both beta controls during a save and completes the account update before navigating', async () => {
  const client = createSudososQueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const navigate = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
  let finishSave!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => { finishSave = resolve; });
  const fetchSettings = vi.fn((_request: Request) => response);
  vi.stubGlobal('fetch', fetchSettings);
  vi.stubEnv('VITE_WALLET_TRIAL', 'true');
  document.cookie = 'X-Beta-Enabled=true; Path=/';
  render(
    <SudososApiProvider queryClient={client} baseUrl="http://api.test">
      <SettingsCard {...settings(true)} />
      <WalletFooter />
    </SudososApiProvider>,
  );
  try {
    act(() => (versionRow() as HTMLButtonElement).click());
    await act(async () => { button('Disable beta').click(); });
    await vi.waitFor(() => expect(button('Return to classic SudoSOS').disabled).toBe(true));
    expect(button('Disable beta').disabled).toBe(true);
    const request = fetchSettings.mock.calls[0]?.[0];
    expect(request?.url).toBe('http://api.test/users/1/settings');
    expect(request?.method).toBe('PATCH');
    expect(await request?.json()).toEqual({ betaEnabled: false });
    expect(navigate).not.toHaveBeenCalled();
    await act(async () => { finishSave(Response.json({ betaEnabled: false })); });
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('/disable-beta'));
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: [expect.objectContaining({ _id: 'getUserSettings', path: { id: 1 } })],
    });
  } finally {
    navigate.mockRestore();
    document.cookie = 'X-Beta-Enabled=; Max-Age=0; Path=/';
  }
});
