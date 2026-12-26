import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { buildInfoPlugin } from '../../scripts/build-info.mjs';
import { safeEmailAddress } from './src/lib/contact-addresses.pure.ts';

const apiTarget = process.env.VITE_API_TARGET ?? 'http://localhost:3000';
const staticTarget = process.env.VITE_STATIC_TARGET ?? apiTarget;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['FINANCIAL_RESPONSIBLE', 'VITE_APP_TREASURER_EMAIL']);
  const configuredEmail = env.FINANCIAL_RESPONSIBLE?.trim() || env.VITE_APP_TREASURER_EMAIL;
  const financialEmail = safeEmailAddress(configuredEmail);

  return {
    base: '/backoffice/',
    plugins: [react(), tailwindcss(), buildInfoPlugin()],
    define: {
      'import.meta.env.BACKOFFICE_FINANCIAL_RESPONSIBLE': JSON.stringify(financialEmail ?? ''),
    },
    server: {
      host: true,
      port: 5275,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
        '/ws': {
          target: process.env.VITE_WS_TARGET ?? 'http://localhost:8080',
          ws: true,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/ws/, ''),
        },
        '/static': {
          target: staticTarget,
          changeOrigin: true,
        },
      },
    },
  };
});
