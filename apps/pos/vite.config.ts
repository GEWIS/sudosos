import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { offlinePage } from './offline/plugin.js';

const apiTarget = process.env.VITE_API_TARGET ?? 'http://localhost:3000';
const staticTarget = process.env.VITE_STATIC_TARGET ?? apiTarget;
const wsTarget = process.env.VITE_WS_TARGET ?? 'http://localhost:8080';

export default defineConfig({
  plugins: [react(), tailwindcss(), offlinePage()],
  define: {
    __POS_VERSION__: JSON.stringify(process.env.APP_VERSION || 'dev'),
  },
  server: {
    host: true,
    port: 5274,
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      '/ws': {
        target: wsTarget,
        changeOrigin: true,
        ws: true,
        rewrite: (path) => path.replace(/^\/ws/, ''),
      },
      '/static': {
        target: staticTarget,
        changeOrigin: true,
      },
    },
  },
});
