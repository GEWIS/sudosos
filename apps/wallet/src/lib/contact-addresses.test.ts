import { afterEach, expect, it, vi } from 'vitest';
import { contactAddresses } from './contact-addresses';

afterEach(() => {
  vi.unstubAllEnvs();
});

it('falls back to the GEWIS addresses when the build did not set them', () => {
  vi.stubEnv('WALLET_FINANCIAL_RESPONSIBLE', '');
  vi.stubEnv('WALLET_SECRETARY_EMAIL', '');
  vi.stubEnv('WALLET_PRIVACY_EMAIL', '');
  expect(contactAddresses()).toEqual({
    financial: 'bacpm@gewis.nl',
    secretary: 'secretary@gewis.nl',
    privacy: 'privacy@gewis.nl',
  });
});

it('uses the addresses configured at build time', () => {
  vi.stubEnv('WALLET_FINANCIAL_RESPONSIBLE', 'f@example.test');
  vi.stubEnv('WALLET_SECRETARY_EMAIL', 's@example.test');
  vi.stubEnv('WALLET_PRIVACY_EMAIL', 'p@example.test');
  expect(contactAddresses()).toEqual({ financial: 'f@example.test', secretary: 's@example.test', privacy: 'p@example.test' });
});
