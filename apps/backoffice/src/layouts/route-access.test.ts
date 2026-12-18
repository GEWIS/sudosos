import { describe, expect, it } from 'vitest';
import {
  backofficeNext,
  isBackofficeSession,
  routeRedirect,
  toInternalPath,
} from './route-access.pure';

function token(claims: Record<string, unknown>): string {
  return `e30.${btoa(JSON.stringify(claims))}.sig`;
}

describe('backofficeNext', () => {
  it.each([
    ['/backoffice/old/bookmark?from=mail', '/backoffice/old/bookmark?from=mail'],
    ['/backoffice', '/backoffice'],
    ['/backoffice/', '/backoffice/'],
    ['/', '/backoffice/'],
    ['/tos', '/backoffice/'],
    ['/backofficefake', '/backoffice/'],
    ['/backoffice/login?next=%2Fbackoffice%2F', '/backoffice/'],
    ['https://evil.example/backoffice/', '/backoffice/'],
    ['//evil.example/backoffice/', '/backoffice/'],
    ['/backoffice\\..\\x', '/backoffice/'],
    [null, '/backoffice/'],
  ])('keeps %s inside the backoffice as %s', (raw, expected) => {
    expect(backofficeNext(raw)).toBe(expected);
  });
});

describe('toInternalPath', () => {
  it('strips the basepath', () => {
    expect(toInternalPath('/backoffice/old?x=1')).toBe('/old?x=1');
    expect(toInternalPath('/backoffice')).toBe('/');
    expect(toInternalPath('/backoffice?x=1')).toBe('/?x=1');
  });
});

describe('routeRedirect', () => {
  const deepLink = { publicHref: '/backoffice/old/bookmark?from=mail', searchStr: '?from=mail' };
  const login = (next: string) => ({
    publicHref: `/backoffice/login?next=${encodeURIComponent(next)}`,
    searchStr: `?next=${encodeURIComponent(next)}`,
  });

  it('sends a signed-out visitor to the backoffice sign-in, keeping the full link', () => {
    expect(routeRedirect('signed-in', 'anonymous', deepLink)).toEqual({
      href: '/login?next=%2Fbackoffice%2Fold%2Fbookmark%3Ffrom%3Dmail',
      document: false,
    });
  });

  it('sends a user who has not accepted the terms to the wallet with a full page load', () => {
    expect(routeRedirect('signed-in', 'pre-tos', deepLink)).toEqual({
      href: '/tos?next=%2Fbackoffice%2Fold%2Fbookmark%3Ffrom%3Dmail',
      document: true,
    });
    expect(routeRedirect('guest', 'pre-tos', login('/backoffice/x'))).toEqual({
      href: '/tos?next=%2Fbackoffice%2Fx',
      document: true,
    });
  });

  it('lets signed-in users through and sends them from sign-in to next', () => {
    expect(routeRedirect('signed-in', 'authenticated', deepLink)).toBeNull();
    expect(routeRedirect('guest', 'anonymous', login('/backoffice/x'))).toBeNull();
    expect(routeRedirect('guest', 'authenticated', login('/backoffice/old?from=mail'))).toEqual({
      href: '/old?from=mail',
      document: false,
    });
  });

  it('never follows a next outside the backoffice after sign-in', () => {
    expect(routeRedirect('guest', 'authenticated', login('/profile'))).toEqual({ href: '/', document: false });
    expect(routeRedirect('guest', 'authenticated', login('https://evil.example/'))).toEqual({
      href: '/',
      document: false,
    });
  });
});

describe('isBackofficeSession', () => {
  it.each(['LOCAL_ADMIN', 'MEMBER', 'LOCAL_USER', 'ORGAN', 'INVOICE', 'VOUCHER'])('accepts %s', (type) => {
    expect(isBackofficeSession({ type }, token({ user: { id: 1 } }))).toBe(true);
  });

  it.each(['POINT_OF_SALE', 'INTEGRATION'])('refuses %s', (type) => {
    expect(isBackofficeSession({ type }, token({ user: { id: 1 } }))).toBe(false);
  });

  it('refuses a till lesser token and a missing session', () => {
    expect(isBackofficeSession({ type: 'MEMBER' }, token({ user: { id: 1 }, posId: 3 }))).toBe(false);
    expect(isBackofficeSession(null, token({}))).toBe(false);
    expect(isBackofficeSession({ type: 'MEMBER' }, null)).toBe(false);
  });
});
