import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const proofDir = process.env.VERIFY_PROOF_DIR ?? path.join(dirname, 'proof', 'latest');

export default defineConfig({
  testDir: path.join(dirname, 'specs'),
  fullyParallel: false,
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
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
