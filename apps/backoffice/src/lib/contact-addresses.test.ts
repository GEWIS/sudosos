import { afterEach, describe, expect, it, vi } from 'vitest';
import { safeEmailAddress } from './contact-addresses.pure';
import { financialContactEmail } from './contact-addresses';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('safeEmailAddress', () => {
  it('accepts valid email addresses and trims whitespace', () => {
    expect(safeEmailAddress('treasurer@gewis.nl')).toBe('treasurer@gewis.nl');
    expect(safeEmailAddress('  bacpm+test@gewis.nl  ')).toBe('bacpm+test@gewis.nl');
  });

  it('rejects empty, undefined, and malformed values', () => {
    expect(safeEmailAddress(undefined)).toBeUndefined();
    expect(safeEmailAddress('')).toBeUndefined();
    expect(safeEmailAddress('   ')).toBeUndefined();
    expect(safeEmailAddress('not-an-email')).toBeUndefined();
    expect(safeEmailAddress('bad@domain@gewis.nl')).toBeUndefined();
    expect(safeEmailAddress('bad@gewis.nl\nBcc:evil@example.com')).toBeUndefined();
  });
});

describe('financialContactEmail', () => {
  it('falls back to bacpm@gewis.nl when not configured', () => {
    vi.stubEnv('BACKOFFICE_FINANCIAL_RESPONSIBLE', '');
    expect(financialContactEmail()).toBe('bacpm@gewis.nl');
  });

  it('uses the email configured at build time', () => {
    vi.stubEnv('BACKOFFICE_FINANCIAL_RESPONSIBLE', 'treasurer@example.test');
    expect(financialContactEmail()).toBe('treasurer@example.test');
  });
});
