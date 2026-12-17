// @vitest-environment happy-dom
import { createSudososQueryClient, SudososApiProvider } from '@sudosos/api';
import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { button, host, render } from '../../../../test/activity-harness';
import { WalletFooter } from '../../../layouts/WalletFooter';
import { AppearanceCard } from './AppearanceCard';

afterEach(() => {
  document.cookie = 'X-Beta-Enabled=; Max-Age=0; Path=/';
  localStorage.removeItem('sudosos_theme');
  delete document.documentElement.dataset.theme;
  vi.unstubAllEnvs();
});

it.each([
  ['true', 'true', 'Disable beta'],
  ['true', '', 'Enable beta'],
  ['false', 'true', undefined],
] as const)('offers the appropriate switch for build %s and cookie %s', (build, cookie, label) => {
  vi.stubEnv('VITE_WALLET_TRIAL', build);
  document.cookie = `X-Beta-Enabled=${cookie}; Path=/`;
  render(<SudososApiProvider><AppearanceCard userId={1} /></SudososApiProvider>);
  const beta = [...host.querySelectorAll('button')].find((item) => /beta/.test(item.textContent ?? ''));
  expect(beta?.textContent).toBe(label);
});

it('blocks both controls during a save and completes the account update before navigating', async () => {
  vi.stubEnv('VITE_WALLET_TRIAL', 'true');
  document.cookie = 'X-Beta-Enabled=true; Path=/';
  const client = createSudososQueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const navigate = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
  let finishSave!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => { finishSave = resolve; });
  const fetchSettings = vi.fn((_request: Request) => response);
  vi.stubGlobal('fetch', fetchSettings);
  render(
    <SudososApiProvider queryClient={client} baseUrl="http://api.test">
      <AppearanceCard userId={1} />
      <WalletFooter />
    </SudososApiProvider>,
  );
  try {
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
  }
});

it('applies a picked colour theme at once and remembers it on this device', async () => {
  render(<SudososApiProvider><AppearanceCard userId={1} /></SudososApiProvider>);
  const mango = host.querySelector<HTMLButtonElement>('[role=radio][aria-label="Boom mango"]');
  expect(host.querySelectorAll('[role=radio]')).toHaveLength(8);
  act(() => mango?.click());
  expect(document.documentElement.dataset.theme).toBe('boom-mango');
  expect(localStorage.getItem('sudosos_theme')).toBe('boom-mango');
  await vi.waitFor(() => expect(mango?.getAttribute('aria-checked')).toBe('true'));
});
