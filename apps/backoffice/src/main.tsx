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
import { applySeason, applyTheme, getStoredColorMode, getStoredTheme } from '@sudosos/ui';
import { createBackofficeRouter } from './router';

applyTheme(getStoredTheme(), getStoredColorMode());
applySeason();

const localeModules = import.meta.glob<{ default: LocaleTree }>('./features/*/locales/*.json', {
  eager: true,
});
const i18n = createSudososI18n(authLocales, ledgerLocales, collectFeatureLocales(localeModules));
const queryClient = createSudososQueryClient();
const router = createBackofficeRouter({ queryClient });

function revalidateRoutes() {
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

void restoreSession({ queryClient })
  .catch(() => null)
  .then(renderApp);
