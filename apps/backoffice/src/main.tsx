import '@sudosos/ui/styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { RouterProvider } from '@tanstack/react-router';
import { SudososApiProvider } from '@sudosos/api';
import { collectFeatureLocales, createSudososI18n, type LocaleTree } from '@sudosos/i18n';
import { applyTheme, getStoredColorMode, getStoredTheme } from '@sudosos/ui';
import { router } from './router';

applyTheme(getStoredTheme(), getStoredColorMode());

const localeModules = import.meta.glob<{ default: LocaleTree }>('./features/*/locales/*.json', {
  eager: true,
});
const i18n = createSudososI18n(collectFeatureLocales(localeModules));

const container = document.getElementById('root');
if (!container) {
  throw new Error('Missing #root element in index.html');
}

createRoot(container).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <SudososApiProvider>
        <RouterProvider router={router} />
      </SudososApiProvider>
    </I18nextProvider>
  </StrictMode>,
);
