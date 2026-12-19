import path from 'node:path';
import type { Page } from '@playwright/test';
import { getVerifyEnv } from './scenario';

export const PROOF_TIME = '2026-03-15T13:00:00.000Z';

export interface ProofOptions {
  fullPage?: boolean;
  phone?: boolean;
  expandViewport?: boolean;
  scale?: 'css' | 'device';
}

export async function settlePage(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== 'running' ||
          animation.effect?.getComputedTiming().iterations === Infinity,
      ),
  );
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      }),
  );
}

export async function saveProof(
  page: Page,
  name: string,
  { fullPage = true, phone = false, expandViewport = false, scale }: ProofOptions = {},
): Promise<string> {
  const base = name.endsWith('.png') ? name.slice(0, -4) : name;
  const screenshots = path.join(getVerifyEnv().proofDir, 'screenshots');
  const target = path.join(screenshots, `${base}.png`);
  const viewport = page.viewportSize();

  await settlePage(page);
  try {
    if (expandViewport && viewport) {
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      if (height > viewport.height) {
        await page.setViewportSize({ width: viewport.width, height });
        await settlePage(page);
      }
    }
    await page.screenshot({ path: target, animations: 'disabled', fullPage, scale });
  } finally {
    if (expandViewport && viewport) {
      await page.setViewportSize(viewport);
    }
  }

  if (phone) {
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      await settlePage(page);
      await page.screenshot({
        path: path.join(screenshots, `${base}-phone.png`),
        animations: 'disabled',
        fullPage,
        scale,
      });
    } finally {
      if (viewport) await page.setViewportSize(viewport);
    }
  }

  return target;
}
