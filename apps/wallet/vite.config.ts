import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { purchaseReportRecipient } from './src/features/activity/components/purchase-report.pure.ts';

const apiTarget = process.env.VITE_API_TARGET ?? 'http://localhost:3000';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['FINANCIAL_RESPONSIBLE', 'VITE_APP_TREASURER_EMAIL']);
  const configuredEmail = env.FINANCIAL_RESPONSIBLE?.trim() || env.VITE_APP_TREASURER_EMAIL;
  const email = purchaseReportRecipient(configuredEmail);

  return {
    plugins: [react(), tailwindcss()],
    define: {
      'import.meta.env.WALLET_FINANCIAL_RESPONSIBLE': JSON.stringify(email ?? ''),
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
      },
    },
  };
});
