import { defineConfig } from 'vitest/config';
import { maxTestWorkers } from './vitest.database.mts';

const workers = maxTestWorkers();

export default defineConfig({
  test: {
    globals: true,
    setupFiles: ['./out/test/setup.js'],
    include: ['out/test/**/*.js'],
    exclude: [
      'out/test/setup.js',
      'out/test/reset-modules.js',
      'out/test/root-hooks.js',
      'out/test/vitest.d.js',
      'out/test/seed/**',
      'out/test/helpers/**',
      'out/test/static/**',
      'out/test/pdf-pixel/**',
      'out/test/unit/validators.js',
      'out/test/unit/entity/transformer/test-model.js',
      'node_modules/**',
    ],
    testTimeout: 50000,
    hookTimeout: 50000,
    pool: 'forks',
    fileParallelism: workers > 1,
    maxWorkers: workers,
    // Keep one process per file (the default isolate: true). The compiled tests are CommonJS,
    // so vi.resetModules() cannot clear their require cache; reusing a process would skip
    // root-hooks.js after the first file and leak state between files.
    reporters: ['default'],
    onConsoleLog(log) {
      if (log.includes('ECONNREFUSED') && log.includes('6379')) return false;
      if (log.startsWith('[Config] ENABLE_LDAP is true')) return false;
      return undefined;
    },
  },
});
