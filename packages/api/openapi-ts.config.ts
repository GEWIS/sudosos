import { defineConfig } from '@hey-api/openapi-ts';

export default defineConfig({
  input: '../../backend/out/swagger.json',
  output: {
    path: './src/generated',
  },
  plugins: [
    '@hey-api/client-fetch',
    '@hey-api/typescript',
    '@hey-api/sdk',
    '@tanstack/react-query',
    {
      name: 'zod',
      compatibilityVersion: 4,
    },
  ],
});
