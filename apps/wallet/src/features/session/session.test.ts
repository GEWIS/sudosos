import type { AuthMessageKey, CredentialHandoff, ResetLink } from '@sudosos/auth';
import { createMemoryHistory } from '@tanstack/react-router';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { createFeatureRouteApi } from '../../route-trees';
import { createWalletRouter, parseSearch, stringifySearch } from '../../router';
import { readResetLink } from './hooks/credentials.pure';
import type { SessionRouter } from './routes';

describe('reset link', () => {
  it('keeps a + in an encoded email and keeps scientific-notation tokens as raw strings', () => {
    expect(readResetLink('?email=s6%2Breset%40sudosos.test&token=1e5')).toEqual({
      accountMail: 's6+reset@sudosos.test',
      token: '1e5',
    });
  });

  it('preserves strings and repeated keys in wallet search serialization without JSON coercion', () => {
    expect(parseSearch('?email=a%40b.nl&token=1e5&tag=a&tag=b')).toEqual({
      email: 'a@b.nl',
      token: '1e5',
      tag: ['a', 'b'],
    });
    expect(stringifySearch({ email: 'a@b.nl', token: '1e5', tag: ['a', 'b'] })).toBe(
      '?email=a%40b.nl&token=1e5&tag=a&tag=b',
    );
    expect(stringifySearch({})).toBe('');
  });

  it('preserves token=1e5 across SPA router.navigate without coercing to 100000', async () => {
    const router = createWalletRouter({
      history: createMemoryHistory({ initialEntries: ['/login'] }),
      isServer: false,
      origin: 'http://localhost',
    });
    await router.load();
    await router.navigate({ href: '/passwordreset?email=a@b.nl&token=1e5' });

    expect(router.state.location.pathname).toBe('/passwordreset');
    expect(router.state.location.searchStr).toBe('');
    expect(router.options.context.credentials.resetLink()).toEqual({
      accountMail: 'a@b.nl',
      token: '1e5',
    });

    await router.navigate({ href: '/passwordreset?email=s6%2Breset%40sudosos.test&token=1e5' });
    expect(router.state.location.searchStr).toBe('');
    expect(router.options.context.credentials.resetLink()).toEqual({
      accountMail: 's6+reset@sudosos.test',
      token: '1e5',
    });
  });

  it('takes a GEWIS Web token returned to /login into the callback and out of the address bar', async () => {
    const router = createWalletRouter({
      history: createMemoryHistory({ initialEntries: ['/login?token=a.b.c'] }),
      isServer: false,
      origin: 'http://localhost',
    });
    await router.load();

    expect(router.state.location.pathname).toBe('/auth/gewisweb/callback');
    expect(router.state.location.href).not.toContain('a.b.c');
  });

  it('handles the link without a token and no link at all', () => {
    expect(readResetLink('?email=a%40b.nl')).toEqual({ accountMail: 'a@b.nl', token: null });
    expect(readResetLink('')).toBeNull();
  });

  it('registers exact route IDs and binds typed hooks without repeating generics at call sites', () => {
    const router = createWalletRouter({
      history: createMemoryHistory({ initialEntries: ['/login'] }),
      isServer: false,
      origin: 'http://localhost',
    });
    const sessionRouteApi = createFeatureRouteApi<SessionRouter>();
    const passwordResetApi = sessionRouteApi('/public/passwordreset');
    const callbackApi = sessionRouteApi('/public/auth/gewisweb/callback');
    const qrApi = sessionRouteApi('/authenticated/auth/qr/confirm');

    expect(Object.keys(router.routesById)).toEqual(
      expect.arrayContaining([passwordResetApi.id, callbackApi.id, qrApi.id]),
    );
    expectTypeOf<ReturnType<typeof passwordResetApi.useLoaderData>>().toEqualTypeOf<ResetLink | null>();
    expectTypeOf<
      ReturnType<typeof passwordResetApi.useRouteContext>['credentials']
    >().toEqualTypeOf<CredentialHandoff>();
    expectTypeOf<ReturnType<typeof callbackApi.useLoaderData>>().toEqualTypeOf<{
      failure: AuthMessageKey;
      next: string;
    }>();
    expectTypeOf<ReturnType<typeof qrApi.useSearch>>().toEqualTypeOf<{ sessionId: string }>();
  });
});
