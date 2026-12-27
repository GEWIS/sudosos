import { defineConfig } from 'vitest/config';
import swc from 'unplugin-swc';

export default defineConfig({
  plugins: [
    swc.vite({
      jsc: {
        parser: {
          syntax: 'typescript',
          decorators: true,
          dynamicImport: true,
        },
        target: 'es2023',
        transform: {
          legacyDecorator: true,
          decoratorMetadata: true,
          useDefineForClassFields: false,
        },
        keepClassNames: true,
      },
      sourceMaps: true,
    }),
  ],
  test: {
    globals: true,
    setupFiles: ['./test/setup.ts'],
    include: ['test/pdf-pixel/**/*.test.ts'],
    exclude: ['node_modules/**', 'out/**'],
    testTimeout: 120000,
    hookTimeout: 120000,
    pool: 'forks',
    fileParallelism: false,
    maxWorkers: 1,
    isolate: true,
    env: { TZ: 'Europe/Amsterdam' },
    reporters: ['default'],
  },
});
