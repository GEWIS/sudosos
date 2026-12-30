import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const proofDir = process.env.VERIFY_PROOF_DIR ?? path.join(dirname, 'proof', 'latest');

const posSpecs = ['**/specs/pos/**/*.spec.ts', '**/specs/smoke/harness-pos.spec.ts'];
const posProfiles = [
  { name: 'pos-screen', viewport: { width: 1280, height: 1024 }, testIgnore: [] as string[] },
  {
    name: 'pos-tablet',
    viewport: { width: 1333, height: 800 },
    testIgnore: ['**/specs/pos/layout.spec.ts'],
  },
];

const workers = Math.max(1, Number(process.env.VERIFY_WORKERS) || 1);

export default defineConfig({
  testDir: path.join(dirname, 'specs'),
  fullyParallel: true,
  workers,
  retries: 0,
  timeout: process.env.CI ? 60_000 : 30_000,
  outputDir: path.join(proofDir, 'artifacts'),
  reporter: [
    ['list'],
    ['json', { outputFile: path.join(proofDir, 'report.json') }],
    ['html', { outputFolder: path.join(proofDir, 'html-report'), open: 'never' }],
  ],
  use: {
    timezoneId: 'Europe/Amsterdam',
    launchOptions: { args: ['--disable-lcd-text', '--host-resolver-rules=MAP infoscherm.gewis.nl ~NOTFOUND'] },
    serviceWorkers: 'block',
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
    ...posProfiles.map(({ name, viewport, testIgnore }) => ({
      name,
      testMatch: posSpecs,
      testIgnore,
      use: { ...devices['Desktop Chrome'], viewport, screen: viewport, deviceScaleFactor: 1, hasTouch: true },
    })),
  ],
});
