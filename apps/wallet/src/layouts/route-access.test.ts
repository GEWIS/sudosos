import { describe, expect, it } from 'vitest';
import {
  canOpenPayouts,
  cleanPaymentReturn,
  isGewiswebCallbackPath,
  isWalletSession,
  isOtherAppPath,
  postSignInTarget,
  publicPaymentReturn,
  readNextParam,
  routeRedirect,
  safeNext,
} from './route-access.pure';

const at = (href: string) => ({ href, searchStr: href.includes('?') ? href.slice(href.indexOf('?')) : '' });

describe('session route trees', () => {
  it('sends anonymous visitors of authenticated routes to /login with next', () => {
    expect(routeRedirect('authenticated', 'anonymous', at('/'))).toBe('/login?next=%2F');
    expect(routeRedirect('authenticated', 'anonymous', at('/auth/qr/confirm?sessionId=a-b'))).toBe(
      '/login?next=%2Fauth%2Fqr%2Fconfirm%3FsessionId%3Da-b',
    );
  });

  it('locks pre-ToS sessions to /tos and keeps next', () => {
    expect(routeRedirect('authenticated', 'pre-tos', at('/'))).toBe('/tos?next=%2F');
    expect(routeRedirect('pre-tos', 'pre-tos', at('/tos?next=%2F'))).toBeNull();
  });

  it('lets accepted sessions in, whatever user.active says', () => {
    expect(routeRedirect('authenticated', 'authenticated', at('/'))).toBeNull();
  });

  it('moves sessions out of /tos once accepted, and anonymous visitors to /login', () => {
    expect(routeRedirect('pre-tos', 'authenticated', at('/tos?next=%2Fauth%2Fqr%2Fconfirm%3FsessionId%3Dx'))).toBe(
      '/auth/qr/confirm?sessionId=x',
    );
    expect(routeRedirect('pre-tos', 'anonymous', at('/tos?next=%2F'))).toBe('/login?next=%2F');
  });

  it('sends signed-in users past /login to next, and pre-ToS users always to /tos', () => {
    expect(routeRedirect('guest', 'authenticated', at('/login?next=%2Fauth%2Fqr%2Fconfirm%3FsessionId%3Dx'))).toBe(
      '/auth/qr/confirm?sessionId=x',
    );
    expect(routeRedirect('guest', 'pre-tos', at('/login'))).toBe('/tos?next=%2F');
    expect(routeRedirect('guest', 'pre-tos', at('/login?next=%2Fbackoffice%2Ffoo'))).toBe(
      '/tos?next=%2Fbackoffice%2Ffoo',
    );
    expect(routeRedirect('guest', 'pre-tos', at('/login?next=%2Fterms'))).toBe(
      '/tos?next=%2Fterms',
    );
    expect(routeRedirect('guest', 'anonymous', at('/login'))).toBeNull();
    expect(routeRedirect('public', 'authenticated', at('/terms'))).toBeNull();
  });

  it('always routes pre-ToS sessions through /tos after sign-in, never directly to next', () => {
    expect(postSignInTarget('pre-tos', '/backoffice/foo')).toBe('/tos?next=%2Fbackoffice%2Ffoo');
    expect(postSignInTarget('pre-tos', '/terms')).toBe('/tos?next=%2Fterms');
    expect(postSignInTarget('authenticated', '/backoffice/foo')).toBe('/backoffice/foo');
    expect(postSignInTarget('authenticated', '/terms')).toBe('/terms');
  });
});

describe('next', () => {
  it('keeps same-origin paths with their query', () => {
    expect(readNextParam('?next=%2Fauth%2Fqr%2Fconfirm%3FsessionId%3Dx')).toBe('/auth/qr/confirm?sessionId=x');
    expect(safeNext('/backoffice')).toBe('/backoffice');
    expect(safeNext('/backoffice/?ref=1')).toBe('/backoffice/?ref=1');
  });

  it('rejects external targets, control chars and loops into the sign-in flow', () => {
    expect(safeNext('https://evil.example')).toBe('/');
    expect(safeNext('//evil.example')).toBe('/');
    expect(safeNext('/login?next=%2F')).toBe('/');
    expect(safeNext('/tos')).toBe('/');
    expect(safeNext('/login/')).toBe('/');
    expect(safeNext('/auth/gewisweb/callback')).toBe('/');
    expect(safeNext('/backoffice/login')).toBe('/');
    expect(safeNext('/backoffice/login/')).toBe('/');
    expect(safeNext('/backoffice/login?next=%2Fbackoffice')).toBe('/');
    expect(safeNext('/backoffice/tos')).toBe('/');
    expect(safeNext('/backoffice/tos?next=%2Fbackoffice')).toBe('/');
    expect(safeNext('/\\evil.example')).toBe('/');
    expect(safeNext('/\t/evil.example')).toBe('/');
    expect(safeNext('/\n/evil.example')).toBe('/');
    expect(safeNext('/\r/evil.example')).toBe('/');
    expect(readNextParam('')).toBe('/');
  });

  it('tells paths of other apps on this origin apart', () => {
    expect(isOtherAppPath('/backoffice')).toBe(true);
    expect(isOtherAppPath('/backoffice/invoices?page=2')).toBe(true);
    expect(isOtherAppPath('/backofficer')).toBe(false);
    expect(isOtherAppPath('/auth/qr/confirm?sessionId=x')).toBe(false);
  });

  it('identifies the GEWIS Web callback path', () => {
    expect(isGewiswebCallbackPath('/auth/gewisweb/callback')).toBe(true);
    expect(isGewiswebCallbackPath('/auth/gewisweb/callback/')).toBe(true);
    expect(isGewiswebCallbackPath('/login')).toBe(false);
  });
});

describe('isWalletSession', () => {
  const jwt = (payload: object) =>
    `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify(payload))}.sig`;

  it('accepts people and refuses tills, integrations and POS tokens', () => {
    const token = jwt({ user: { id: 1 } });
    for (const type of ['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE'])
      expect(isWalletSession({ type }, token)).toBe(true);
    expect(isWalletSession({ type: 'POINT_OF_SALE' }, token)).toBe(false);
    expect(isWalletSession({ type: 'INTEGRATION' }, token)).toBe(false);
    expect(isWalletSession({ type: 'MEMBER' }, jwt({ user: { id: 1 }, posId: 2 }))).toBe(false);
  });
});

describe('canOpenPayouts', () => {
  const token = `e30.${btoa('{}')}.sig`;
  const user = { id: 1, type: 'MEMBER' };
  const without = (denied: string) => (_action: unknown, _relation: unknown, resource: string) => resource !== denied;

  it('needs a person who can be paid out, a full session and both grants', () => {
    expect(canOpenPayouts({ user, token, can: () => true })).toBe(true);
    expect(canOpenPayouts({ user: { ...user, type: 'LOCAL_USER' }, token, can: () => true })).toBe(true);
    for (const type of ['LOCAL_ADMIN', 'ORGAN', 'INVOICE'])
      expect(canOpenPayouts({ user: { ...user, type }, token, can: () => true })).toBe(false);
    expect(canOpenPayouts({ user, token: `e30.${btoa('{"posId":3}')}.sig`, can: () => true })).toBe(false);
    expect(canOpenPayouts({ user, token, can: without('PayoutRequest') })).toBe(false);
    expect(canOpenPayouts({ user, token, can: without('Balance') })).toBe(false);
  });
});

describe('coming back from the bank to a payment link', () => {
  const back = (path: string) => new URL(path, 'https://sudosos.test');
  const query =
    '?payment_intent=pi_1&payment_intent_client_secret=pi_1_secret_x&redirect_status=succeeded&source_type=ideal';

  it('hands over the secret and leaves none of the Stripe parameters in the address', () => {
    expect(publicPaymentReturn(back(`/pay/ab-1${query}`))).toEqual({ uuid: 'ab-1', clientSecret: 'pi_1_secret_x' });
    expect(cleanPaymentReturn(back(`/pay/ab-1${query}`))).toBe('/pay/ab-1');
    expect(cleanPaymentReturn(back('/pay/ab-1?redirect_status=failed'))).toBe('/pay/ab-1');
  });

  it('leaves other addresses alone', () => {
    expect(publicPaymentReturn(back('/pay/ab-1'))).toBeUndefined();
    expect(publicPaymentReturn(back(`/${query}`))).toBeUndefined();
    expect(publicPaymentReturn(back('/pay/%E0%A4%A?payment_intent_client_secret=pi_1_secret_x'))).toBeUndefined();
    expect(cleanPaymentReturn(back('/pay/ab-1'))).toBeUndefined();
    expect(cleanPaymentReturn(back(`/terms${query}`))).toBeUndefined();
  });
});
