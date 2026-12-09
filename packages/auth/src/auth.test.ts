import { describe, expect, it } from 'vitest';
import { buildLoginRedirectUrl, sanitizeNextPath } from './index';

describe('@sudosos/auth redirect helpers', () => {
  it('preserves safe same-origin paths', () => {
    expect(sanitizeNextPath('/backoffice/invoices?page=2')).toBe('/backoffice/invoices?page=2');
    expect(buildLoginRedirectUrl('/backoffice/users')).toBe(
      '/login?next=%2Fbackoffice%2Fusers',
    );
  });

  it('rejects external and protocol-relative redirect targets', () => {
    expect(sanitizeNextPath('https://evil.example/steal')).toBe('/');
    expect(sanitizeNextPath('//evil.example/steal')).toBe('/');
    expect(sanitizeNextPath('')).toBe('/');
  });
});
