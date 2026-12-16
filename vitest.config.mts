import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      'packages/{api,auth,eslint-config,i18n,ledger}',
      'packages/ui/vitest.config.ts',
      'apps/{wallet,pos,backoffice}',
    ],
    coverage: {
      provider: 'v8',
      include: ['packages/{api,auth,i18n,ledger,ui}/src/**/*.{ts,tsx}', 'apps/*/src/**/*.{ts,tsx}'],
      exclude: [
        '**/*.test.{ts,tsx}',
        '**/*.stories.{ts,tsx}',
        '**/*.d.ts',
        'packages/api/src/generated/**',
      ],
      reporter: ['text-summary', 'json-summary', 'lcovonly', 'html'],
      reportsDirectory: 'coverage',
    },
  },
});
