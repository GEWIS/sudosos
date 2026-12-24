import { expect, test } from '@playwright/test';
import { TillDriver } from '../../drivers/till-pairing-drivers';

test('POS shell fits the kiosk viewport', async ({ page }, testInfo) => {
  const till = new TillDriver(page);
  await till.openUnpaired();
  await expect(till.heading('Pair this till')).toBeInViewport({ ratio: 1 });
  const viewport = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
  }));
  expect(viewport).toEqual(testInfo.project.use.viewport);
  await till.saveProof(`${testInfo.project.name}-shell`);
});
