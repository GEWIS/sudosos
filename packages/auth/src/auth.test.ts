import { ApiError, MaintenanceModeError, SudososApiProvider, TermsVersionChangedError } from '@sudosos/api';
import { collectLeafKeys, createSudososI18n, diffLocaleKeys } from '@sudosos/i18n';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import {
  acceptTermsErrorKey,
  authLocales,
  buildGewiswebLoginUrl,
  buildLoginRedirectUrl,
  clearGewiswebLogin,
  createNonce,
  CredentialHandoff,
  GewisLdapLoginForm,
  gewisLdapLoginSchema,
  isStrongPassword,
  localLoginSchema,
  loginErrorKey,
  MaintenanceNotice,
  passwordResetErrorKey,
  passwordResetRequestSchema,
  passwordResetSchema,
  qrErrorKey,
  qrStatusView,
  readGewiswebCallbackToken,
  readGewiswebLogin,
  sanitizeNextPath,
  storeGewiswebLogin,
  type GewisLdapLoginFormProps,
} from './index';
import en from './locales/en.json';
import nl from './locales/nl.json';

const messageKeys = new Set(collectLeafKeys(en));

describe('@sudosos/auth redirect helpers', () => {
  it('preserves safe same-origin paths and supports custom login paths', () => {
    expect(sanitizeNextPath('/backoffice/invoices?page=2')).toBe('/backoffice/invoices?page=2');
    expect(buildLoginRedirectUrl('/backoffice/users')).toBe(
      '/login?next=%2Fbackoffice%2Fusers',
    );
    expect(buildLoginRedirectUrl('/backoffice/users', '/backoffice/login')).toBe(
      '/backoffice/login?next=%2Fbackoffice%2Fusers',
    );
    expect(buildLoginRedirectUrl('/backoffice/users', 'https://evil.example')).toBe(
      '/login?next=%2Fbackoffice%2Fusers',
    );
  });

  it('rejects external, protocol-relative, backslash and control-character redirect targets', () => {
    expect(sanitizeNextPath('https://evil.example/steal')).toBe('/');
    expect(sanitizeNextPath('//evil.example/steal')).toBe('/');
    expect(sanitizeNextPath('')).toBe('/');
    expect(sanitizeNextPath('/\\evil.example')).toBe('/');
    expect(sanitizeNextPath('/a\\b')).toBe('/');
    expect(sanitizeNextPath('/\t/evil.example')).toBe('/');
    expect(sanitizeNextPath('/\n/evil.example')).toBe('/');
    expect(sanitizeNextPath('/\r/evil.example')).toBe('/');
    expect(sanitizeNextPath('/path\u0000/evil')).toBe('/');
    expect(sanitizeNextPath('/path\u001f/evil')).toBe('/');
    expect(sanitizeNextPath('/path\u007f/evil')).toBe('/');
  });
});

describe('@sudosos/auth schemas', () => {
  it('requires a password without sending anything for an empty one', () => {
    const result = localLoginSchema.safeParse({ accountMail: 'user@sudosos.nl', password: '' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('validation.passwordRequired');
  });

  it('mirrors the backend password strength defaults', () => {
    expect(isStrongPassword('Aa1!aaaa')).toBe(true);
    expect(isStrongPassword('Aa1!aaa')).toBe(false);
    expect(isStrongPassword('aa1!aaaa')).toBe(false);
    expect(isStrongPassword('AA1!AAAA')).toBe(false);
    expect(isStrongPassword('Aa!aaaaa')).toBe(false);
    expect(isStrongPassword('Aa1aaaaa')).toBe(false);
  });

  it('requires both reset passwords to match', () => {
    const result = passwordResetSchema.safeParse({ password: 'Aa1!aaaa', confirmPassword: 'Aa1!aaab' });
    expect(result.error?.issues[0]).toMatchObject({
      message: 'validation.passwordMismatch',
      path: ['confirmPassword'],
    });
  });

  it('only uses message keys as schema messages', () => {
    const messages = [
      localLoginSchema.safeParse({ accountMail: 'x', password: '' }),
      gewisLdapLoginSchema.safeParse({ accountName: ' ', password: '' }),
      passwordResetRequestSchema.safeParse({ accountMail: 'x' }),
      passwordResetSchema.safeParse({ password: 'x', confirmPassword: 'y' }),
    ].flatMap((result) => result.error?.issues.map((issue) => issue.message) ?? []);
    expect(messages.length).toBeGreaterThan(0);
    expect(messages.filter((message) => !messageKeys.has(message))).toEqual([]);
  });
});

describe('@sudosos/auth error mapping', () => {
  it('shows one message for every rejected login', () => {
    expect(loginErrorKey(new ApiError(401, 'Invalid credentials.'))).toBe('local.invalidCredentials');
    expect(loginErrorKey(new ApiError(401, 'Invalid credentials.'), 'ldap')).toBe(
      'ldap.invalidCredentials',
    );
    expect(loginErrorKey(new MaintenanceModeError())).toBe('local.maintenanceBlocked');
    expect(loginErrorKey(new ApiError(0, 'fetch failed'))).toBe('common.network');
    expect(loginErrorKey(new ApiError(500, 'boom'))).toBe('common.unexpected');
  });

  it('tells expired reset links from invalid ones', () => {
    expect(passwordResetErrorKey(new ApiError(401, 'Token expired.'))).toBe('reset.expired');
    expect(passwordResetErrorKey(new ApiError(401, 'Invalid request.'))).toBe('reset.invalid');
    expect(passwordResetErrorKey(new ApiError(503, 'Maintenance'))).toBe('maintenance.body');
  });

  it('re-prompts when a newer ToS replaced the one shown', () => {
    expect(acceptTermsErrorKey(new TermsVersionChangedError('2.0'))).toBe('tos.versionChanged');
    expect(acceptTermsErrorKey(new ApiError(400, 'x'))).toBe('common.unexpected');
  });

  it('only blames a waiting payout request when the server names it', () => {
    const conflict = (details: unknown) => acceptTermsErrorKey(new ApiError(409, 'Conflict', details));
    expect(conflict({ code: 'PAYOUT_REQUEST_OPEN' })).toBe('tos.payoutRequestOpen');
    expect(conflict({ code: 'ALREADY_ACCEPTED' })).toBe('common.unexpected');
    expect(conflict({ message: 'Conflict' })).toBe('common.unexpected');
    expect(conflict('Conflict')).toBe('common.unexpected');
    expect(conflict(null)).toBe('common.unexpected');
    expect(acceptTermsErrorKey(new TypeError('fetch failed'))).toBe('common.unexpected');
  });

  it('maps QR failures that have no view of their own', () => {
    expect(qrErrorKey(new ApiError(503, 'Maintenance'))).toBe('maintenance.body');
    expect(qrErrorKey(new ApiError(0, 'fetch failed'))).toBe('common.network');
    expect(qrErrorKey(new ApiError(500, 'boom'))).toBe('common.unexpected');
  });
});

describe('@sudosos/auth locales', () => {
  it('keeps EN and NL in exact parity', () => {
    expect(diffLocaleKeys(en, nl)).toEqual({ missingInEn: [], missingInNl: [] });
  });
});

describe('@sudosos/auth QR view', () => {
  it('maps backend statuses to views', () => {
    expect(qrStatusView({})).toBe('loading');
    expect(qrStatusView({ status: 'PENDING' })).toBe('confirmable');
    expect(qrStatusView({ status: 'CONFIRMED' })).toBe('used');
    expect(qrStatusView({ status: 'CANCELLED' })).toBe('cancelled');
    expect(qrStatusView({ status: 'EXPIRED' })).toBe('expired');
  });

  it('maps errors and the confirm result', () => {
    expect(qrStatusView({ statusError: new ApiError(404, 'Session not found.') })).toBe('not-found');
    expect(qrStatusView({ statusError: new ApiError(500, 'x') })).toBe('error');
    expect(qrStatusView({ status: 'PENDING', confirmError: new ApiError(410, 'expired') })).toBe(
      'expired',
    );
    expect(qrStatusView({ status: 'PENDING', confirmed: true })).toBe('confirmed');
  });
});

describe('@sudosos/auth GEWIS Web SSO', () => {
  function memoryStorage() {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    };
  }

  it('builds the GEWIS Web login URL with the nonce', () => {
    const url = new URL(buildGewiswebLoginUrl('sudosos', 'abc-_123'));
    expect(url.origin + url.pathname).toBe('https://gewis.nl/user/token/sudosos');
    expect(url.searchParams.get('nonce')).toBe('abc-_123');
  });

  it('creates URL-safe nonces within the GEWIS Web limit', () => {
    const nonce = createNonce();
    expect(nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(createNonce()).not.toBe(nonce);
  });

  it('keeps the stored login when read, until it is cleared', () => {
    const storage = memoryStorage();
    storeGewiswebLogin({ nonce: 'n', next: '/' }, storage);
    expect(readGewiswebLogin(storage)).toEqual({ nonce: 'n', next: '/' });
    expect(readGewiswebLogin(storage)).toEqual({ nonce: 'n', next: '/' });
    clearGewiswebLogin(storage);
    expect(readGewiswebLogin(storage)).toBeNull();
  });

  it('reads the token from the fragment or the query', () => {
    expect(readGewiswebCallbackToken('#token=a.b.c')).toBe('a.b.c');
    expect(readGewiswebCallbackToken('?token=a.b.c&next=%2F')).toBe('a.b.c');
    expect(readGewiswebCallbackToken('token=a.b.c')).toBe('a.b.c');
    expect(readGewiswebCallbackToken('')).toBeNull();
  });
});

describe('@sudosos/auth credential handoff', () => {
  const session = { user: null } as never;

  it('deduplicates in-flight GEWIS Web sign-in and clears it after completion', async () => {
    const handoff = new CredentialHandoff();
    let finish!: (value: never) => void;
    const signIn = vi.fn(
      () =>
        new Promise<never>((resolve) => {
          finish = resolve;
        }),
    );
    handoff.holdGewiswebCallback({ token: 't', nonce: 'n', next: '/x' });
    const first = handoff.signInWithGewisweb(signIn);
    const second = handoff.signInWithGewisweb(signIn);
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(signIn).toHaveBeenCalledWith({ token: 't', nonce: 'n' });
    expect(second).toBe(first);
    expect(first?.next).toBe('/x');

    finish(session);
    await expect(first?.attempt).resolves.toBe(session);
    expect(handoff.signInWithGewisweb(signIn)).toBeNull();
    expect(signIn).toHaveBeenCalledTimes(1);
  });

  it('clears a failed GEWIS Web sign-in so re-runs do not stay stuck on the rejection', async () => {
    const handoff = new CredentialHandoff();
    const signIn = vi.fn(() => Promise.reject(new Error('invalid nonce')));
    handoff.holdGewiswebCallback({ token: 't', nonce: 'n', next: '/x' });
    const first = handoff.signInWithGewisweb(signIn);
    await expect(first?.attempt).rejects.toThrow('invalid nonce');
    expect(handoff.signInWithGewisweb(signIn)).toBeNull();
  });

  it('does not sign in without the nonce of this tab', () => {
    const handoff = new CredentialHandoff();
    const signIn = vi.fn(() => Promise.resolve(session));
    handoff.holdGewiswebCallback({ token: 't', nonce: null, next: '/' });
    expect(handoff.signInWithGewisweb(signIn)).toBeNull();
    expect(signIn).not.toHaveBeenCalled();
  });

  it('forgets a reset link when cleared', () => {
    const handoff = new CredentialHandoff();
    handoff.holdResetLink({ accountMail: 'a@b.nl', token: 'x' });
    expect(handoff.resetLink()).toEqual({ accountMail: 'a@b.nl', token: 'x' });
    handoff.clearResetLink();
    expect(handoff.resetLink()).toBeNull();
  });
});

describe('@sudosos/auth GewisLdapLoginForm', () => {
  async function renderLdapForm(
    props: GewisLdapLoginFormProps = {},
    locale: 'en' | 'nl' = 'en',
  ): Promise<string> {
    const i18n = createSudososI18n(authLocales);
    if (locale !== 'en') {
      await i18n.changeLanguage(locale);
    }
    return renderToStaticMarkup(
      createElement(
        SudososApiProvider,
        null,
        createElement(I18nextProvider, { i18n }, createElement(GewisLdapLoginForm, props)),
      ),
    );
  }

  it('renders fields and submit copy without internal heading or explainer lines', async () => {
    const enHtml = await renderLdapForm({}, 'en');
    expect(enHtml).toContain(en.ldap.accountName);
    expect(enHtml).toContain(en.ldap.password);
    expect(enHtml).toContain(en.ldap.submit);
    expect(enHtml).not.toContain('<h2');
    expect(enHtml).toContain('bg-primary');

    const nlHtml = await renderLdapForm({ submitVariant: 'secondary' }, 'nl');
    expect(nlHtml).toContain(nl.ldap.accountName);
    expect(nlHtml).toContain(nl.ldap.password);
    expect(nlHtml).toContain(nl.ldap.submit);
    expect(nlHtml).not.toContain('<h2');
    expect(nlHtml).toContain('bg-secondary');
  });
});

describe('@sudosos/auth MaintenanceNotice', () => {
  it('renders a rounded card by default and a full-width strip when layout is banner', () => {
    const i18n = createSudososI18n(authLocales);
    const cardHtml = renderToStaticMarkup(
      createElement(I18nextProvider, { i18n }, createElement(MaintenanceNotice)),
    );
    expect(cardHtml).toContain(en.maintenance.title);
    expect(cardHtml).toContain(en.maintenance.body);
    expect(cardHtml).toContain('rounded-xl');

    const bannerHtml = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(MaintenanceNotice, {
          layout: 'banner',
          containerClassName: 'max-w-none',
        }),
      ),
    );
    expect(bannerHtml).toContain(en.maintenance.title);
    expect(bannerHtml).toContain(en.maintenance.body);
    expect(bannerHtml).toContain('border-b');
    expect(bannerHtml).toContain('max-w-none');
    expect(bannerHtml).not.toContain('rounded-xl');
  });
});
