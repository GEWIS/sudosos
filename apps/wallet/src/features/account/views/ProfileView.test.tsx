// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { host, render } from '../../../../test/activity-harness';
import { ProfileView } from './ProfileView';

afterEach(() => {
  document.cookie = 'X-Beta-Enabled=; Max-Age=0; Path=/';
  vi.unstubAllEnvs();
});

it.each([
  ['true', 'true', '/disable-beta', 'Disable beta'],
  ['true', '', '/enable-beta', 'Enable beta'],
  ['false', 'true', null, undefined],
] as const)('offers the appropriate switch for build %s and cookie %s', (build, cookie, href, label) => {
  vi.stubEnv('VITE_WALLET_TRIAL', build);
  document.cookie = `X-Beta-Enabled=${cookie}; Path=/`;
  render(<ProfileView />);
  const link = host.querySelector('a');
  expect(link?.getAttribute('href') ?? null).toBe(href);
  expect(link?.textContent).toBe(label);
});
