import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { purchaseReportRecipient } from './src/components/activity/purchase-report.pure.ts';

const apiTarget = process.env.VITE_API_TARGET ?? 'http://localhost:3000';
const backofficeTarget = process.env.VITE_BACKOFFICE_TARGET ?? 'http://localhost:5275';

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

  return {
    plugins: [react(), tailwindcss()],
    define: {
      'import.meta.env.WALLET_FINANCIAL_RESPONSIBLE': JSON.stringify(email ?? ''),
      'import.meta.env.WALLET_SECRETARY_EMAIL': JSON.stringify(secretaryEmail ?? ''),
      'import.meta.env.WALLET_PRIVACY_EMAIL': JSON.stringify(privacyEmail ?? ''),
    },
    server: {
      host: true,
      port: 5273,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
        '/backoffice': {
          target: backofficeTarget,
          ws: true,
        },
      },
    },
  };
});
