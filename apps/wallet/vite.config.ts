import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { buildInfoPlugin } from '../../scripts/build-info.mjs';
import { purchaseReportRecipient } from './src/components/activity/purchase-report.pure.ts';

const apiTarget = process.env.VITE_API_TARGET ?? 'http://localhost:3000';
const staticTarget = process.env.VITE_STATIC_TARGET ?? apiTarget;
const backofficeTarget = process.env.VITE_BACKOFFICE_TARGET ?? 'http://127.0.0.1:5275';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), [
    'FINANCIAL_RESPONSIBLE',
    'VITE_APP_TREASURER_EMAIL',
    'VITE_APP_SECRETARY_EMAIL',
    'VITE_APP_PRIVACY_EMAIL',
  ]);
  const configuredEmail = env.FINANCIAL_RESPONSIBLE?.trim() || env.VITE_APP_TREASURER_EMAIL;
  const email = purchaseReportRecipient(configuredEmail);
  const secretaryEmail = purchaseReportRecipient(env.VITE_APP_SECRETARY_EMAIL);
  const privacyEmail = purchaseReportRecipient(env.VITE_APP_PRIVACY_EMAIL);
  const proxy = {
    '/ws': {
      target: process.env.VITE_WS_TARGET ?? 'http://localhost:8080',
      changeOrigin: true,
      ws: true,
      rewrite: (path: string) => path.replace(/^\/ws/, ''),
    },
    '/api': {
      target: apiTarget,
      changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/api/, ''),
    },
    '/static': {
      target: staticTarget,
      changeOrigin: true,
    },
    '^/backoffice(?:/|\\?|$)': {
      target: backofficeTarget,
      changeOrigin: true,
      ws: true,
      rewrite: (path: string) => path.replace(/^\/backoffice(?=$|\?)/, '/backoffice/'),
    },
  };

  return {
    plugins: [react(), tailwindcss(), buildInfoPlugin()],
    define: {
      'import.meta.env.WALLET_FINANCIAL_RESPONSIBLE': JSON.stringify(email ?? ''),
      'import.meta.env.WALLET_SECRETARY_EMAIL': JSON.stringify(secretaryEmail ?? ''),
      'import.meta.env.WALLET_PRIVACY_EMAIL': JSON.stringify(privacyEmail ?? ''),
    },
    server: {
      host: true,
      port: 5273,
      proxy,
    },
    preview: {
      proxy,
    },
  };
});
