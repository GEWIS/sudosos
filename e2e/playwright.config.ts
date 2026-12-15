import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const proofDir = process.env.VERIFY_PROOF_DIR ?? path.join(dirname, 'proof', 'latest');

const posSpecs = ['**/specs/pos/**/*.spec.ts', '**/specs/smoke/harness-pos.spec.ts'];
const posProfiles = [
  { name: 'pos-screen', viewport: { width: 1280, height: 1024 } },
  { name: 'pos-tablet', viewport: { width: 1333, height: 800 } },
];

export default defineConfig({
  testDir: path.join(dirname, 'specs'),
  // One worker: specs share one backend and some reset its database. fullyParallel only lets
  // `--shard` split files by test, so CI shards stay even.
  fullyParallel: true,
  workers: 1,
  retries: 0,
  timeout: process.env.CI ? 60_000 : 30_000,
  outputDir: path.join(proofDir, 'artifacts'),
  reporter: [
    ['list'],
    ['json', { outputFile: path.join(proofDir, 'report.json') }],
    ['html', { outputFolder: path.join(proofDir, 'html-report'), open: 'never' }],
  ],
  use: {
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: posSpecs,
      use: { ...devices['Desktop Chrome'] },
    },
    ...posProfiles.map(({ name, viewport }) => ({
      name,
      testMatch: posSpecs,
      use: { ...devices['Desktop Chrome'], viewport, screen: viewport, deviceScaleFactor: 1, hasTouch: true },
    })),
  ],
});
