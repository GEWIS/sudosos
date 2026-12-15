import path from 'node:path';
import { expect, test } from '@playwright/test';
import { AppShellDriver } from '../../drivers/app-drivers';
import { getVerifyEnv } from '../../fixtures/scenario';

test('POS shell fits the kiosk viewport', async ({ page }, testInfo) => {
  const driver = new AppShellDriver(page);
  await driver.openPos();
  await expect(driver.heading('Point of Sale')).toBeInViewport({ ratio: 1 });
  const viewport = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
  }));
  expect(viewport).toEqual(testInfo.project.use.viewport);
  await page.screenshot({
    path: path.join(getVerifyEnv().proofDir, 'screenshots', `${testInfo.project.name}-shell.png`),
    scale: 'css',
  });
});
