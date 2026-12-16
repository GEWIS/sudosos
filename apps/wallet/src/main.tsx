import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { RouterProvider } from '@tanstack/react-router';
import {
  createSudososQueryClient,
  restoreSession,
  SudososApiProvider,
  useSession,
  type AuthenticationResponse,
} from '@sudosos/api';
import { authLocales } from '@sudosos/auth';
import { ledgerLocales } from '@sudosos/ledger';
import { collectFeatureLocales, createSudososI18n, type LocaleTree } from '@sudosos/i18n';
import { applyTheme, getStoredColorMode, getStoredTheme } from '@sudosos/ui';
import { cleanPaymentReturn, isGewiswebCallbackPath } from './layouts/route-access.pure';
import { createWalletRouter } from './router';

const clean = cleanPaymentReturn(new URL(window.location.href));
if (clean) window.history.replaceState(null, '', clean);

applyTheme(getStoredTheme(), getStoredColorMode());

const localeModules = import.meta.glob<{ default: LocaleTree }>('./features/*/locales/*.json', {
  eager: true,
});
const i18n = createSudososI18n(authLocales, ledgerLocales, collectFeatureLocales(localeModules));
const queryClient = createSudososQueryClient();
const router = createWalletRouter({ queryClient });

/** Re-run the route guards: they read the stored token. */
function revalidateRoutes() {
  // The GEWIS Web callback loader redirects itself right after entering the session;
  // invalidating here would abort its in-flight redirect before it commits.
  if (isGewiswebCallbackPath(router.latestLocation.pathname)) return;
  void router.invalidate();
}

function App() {
  const session = useSession();
  return <RouterProvider context={{ session }} router={router} />;
}

const container = document.getElementById('root');
if (!container) {
  throw new Error('Missing #root element in index.html');
}
const root = createRoot(container);

function renderApp(initialSession: AuthenticationResponse | null) {
  root.render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <SudososApiProvider
          initialSession={initialSession}
          onSessionChange={revalidateRoutes}
          queryClient={queryClient}
        >
          <App />
        </SudososApiProvider>
      </I18nextProvider>
    </StrictMode>,
  );
}

// Refresh a stored token once, before the first render, so guards see fresh claims and roles.
void restoreSession({ queryClient })
  .catch(() => null)
  .then(renderApp);
