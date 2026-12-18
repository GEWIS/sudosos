import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const apiTarget = process.env.VITE_API_TARGET ?? 'http://localhost:3000';
const staticTarget = process.env.VITE_STATIC_TARGET ?? apiTarget;

export default defineConfig({
  base: '/backoffice/',
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5275,
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      '/static': {
        target: staticTarget,
        changeOrigin: true,
      },
    },
  },
});
