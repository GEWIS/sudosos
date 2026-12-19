import {
  clearGewiswebLogin,
  gewiswebErrorKey,
  readGewiswebCallbackToken,
  readGewiswebLogin,
  type AuthMessageKey,
} from '@sudosos/auth';
import { pingQueryOptions, sessionStatus, signInWithGewisweb, type SessionState } from '@sudosos/api';
import { createRoute, lazyRouteComponent, redirect } from '@tanstack/react-router';
import type { CredentialHandoff } from '@sudosos/auth';
import { redirectTo } from '../../layouts/guards';
import { postSignInTarget, safeNext } from '../../layouts/route-access.pure';
import type { FeatureRouter, FeatureRoutes, WalletRouteTrees } from '../../route-trees';
import { readResetLink } from './hooks/credentials.pure';
import { GewiswebCallbackPending } from './views/GewiswebCallbackPending';

const LoginView = lazyRouteComponent(() => import('./views/LoginView'), 'LoginView');
const PasswordResetView = lazyRouteComponent(() => import('./views/PasswordResetView'), 'PasswordResetView');
const GewiswebCallbackView = lazyRouteComponent(() => import('./views/GewiswebCallbackView'), 'GewiswebCallbackView');
const TermsView = lazyRouteComponent(() => import('./views/TermsView'), 'TermsView');
const TosGateView = lazyRouteComponent(() => import('./views/TosGateView'), 'TosGateView');
const QrConfirmView = lazyRouteComponent(() => import('./views/QrConfirmView'), 'QrConfirmView');

function handOverGewiswebToken(token: string, credentials: CredentialHandoff): never {
  const pending = readGewiswebLogin();
  credentials.holdGewiswebCallback({
    token,
    nonce: pending?.nonce ?? null,
    next: safeNext(pending?.next),
  });
  throw redirect({ to: '/auth/gewisweb/callback', replace: true });
}

export function registerRoutes(trees: WalletRouteTrees) {
  const login = createRoute({
    getParentRoute: () => trees.guest,
    path: '/login',
    beforeLoad: ({ location, context }) => {
      const token = readGewiswebCallbackToken(location.searchStr);
      if (token) handOverGewiswebToken(token, context.credentials);
    },
    component: LoginView,
  });

  const passwordReset = createRoute({
    getParentRoute: () => trees.public,
    path: '/passwordreset',
    beforeLoad: ({ location, context }) => {
      const link = readResetLink(location.searchStr);
      if (!link) return;
      context.credentials.holdResetLink(link);
      throw redirect({ to: '/passwordreset', replace: true });
    },
    loader: ({ context }) => context.credentials.resetLink(),
    gcTime: 0,
    onLeave: ({ context }) => context.credentials.clearResetLink(),
    component: PasswordResetView,
  });

  const gewiswebCallback = createRoute({
    getParentRoute: () => trees.public,
    path: '/auth/gewisweb/callback',
    beforeLoad: ({ location, context }) => {
      const token = readGewiswebCallbackToken(location.hash);
      if (token) handOverGewiswebToken(token, context.credentials);
    },
    loader: async ({ context }): Promise<{ failure: AuthMessageKey; next: string }> => {
      const pendingNext = safeNext(readGewiswebLogin()?.next);
      try {
        const status = await context.queryClient.fetchQuery(pingQueryOptions());
        if (status.maintenanceMode) {
          context.credentials.clearGewiswebCallback();
          clearGewiswebLogin();
          return { failure: 'maintenance.body', next: pendingNext };
        }
      } catch {}
      const signIn = context.credentials.signInWithGewisweb((body) =>
        signInWithGewisweb(context.session, body, context.queryClient),
      );
      clearGewiswebLogin();
      if (!signIn) return { failure: 'gewisweb.failed', next: pendingNext };
      let session: SessionState;
      try {
        session = await signIn.attempt;
      } catch (error) {
        return { failure: gewiswebErrorKey(error), next: signIn.next };
      }
      context.credentials.clearGewiswebCallback();
      return redirectTo(postSignInTarget(sessionStatus(session), signIn.next));
    },
    gcTime: 0,
    pendingMs: 0,
    pendingComponent: GewiswebCallbackPending,
    onLeave: ({ context }) => context.credentials.clearGewiswebCallback(),
    component: GewiswebCallbackView,
  });

  const terms = createRoute({
    getParentRoute: () => trees.public,
    path: '/terms',
    component: TermsView,
  });

  const tos = createRoute({
    getParentRoute: () => trees.preTos,
    path: '/tos',
    component: TosGateView,
  });

  const qrConfirm = createRoute({
    getParentRoute: () => trees.authenticated,
    path: '/auth/qr/confirm',
    validateSearch: (search: Record<string, unknown>) => ({
      sessionId: typeof search.sessionId === 'string' ? search.sessionId : '',
    }),
    component: QrConfirmView,
  });

  return {
    guest: [login],
    public: [passwordReset, gewiswebCallback, terms],
    preTos: [tos],
    authenticated: [qrConfirm],
  } as const satisfies FeatureRoutes;
}

export type SessionRouter = FeatureRouter<ReturnType<typeof registerRoutes>>;
