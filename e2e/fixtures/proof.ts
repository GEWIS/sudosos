import path from 'node:path';
import type { Page } from '@playwright/test';
import { getVerifyEnv } from './scenario';

export const PROOF_TIME = '2026-03-15T13:00:00.000Z';

const TIMESTAMP_SELECTORS = ['time', '[data-proof-mask]'];
const FIXED_WIDTH_SELECTORS = ['time', '[data-proof-mask="fixed"]'];
const FIXED_WIDTH_STYLE = `${FIXED_WIDTH_SELECTORS.join(', ')} { display: inline-block !important; width: 11rem !important; min-width: 0 !important; max-width: 100% !important; overflow: hidden !important; white-space: nowrap !important; vertical-align: bottom !important; }`;

export interface ProofOptions {
  fullPage?: boolean;
  phone?: boolean;
  expandViewport?: boolean;
  scale?: 'css' | 'device';
  maskTimestamps?: boolean;
  maskSelectors?: readonly string[];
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

async function scrollToTop(page: Page): Promise<void> {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
}

async function relayoutTableHeaders(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const head of document.querySelectorAll('thead')) {
      head.style.display = 'none';
      void head.offsetHeight;
      head.style.display = '';
    }
  });
}

export async function saveProof(
  page: Page,
  name: string,
  {
    fullPage = true,
    phone = false,
    expandViewport = false,
    scale,
    maskTimestamps = false,
    maskSelectors,
  }: ProofOptions = {},
): Promise<string> {
  const base = name.endsWith('.png') ? name.slice(0, -4) : name;
  const screenshots = path.join(getVerifyEnv().proofDir, 'screenshots');
  const target = path.join(screenshots, `${base}.png`);
  const viewport = page.viewportSize();

  if (fullPage) await scrollToTop(page);
  await relayoutTableHeaders(page);
  await settlePage(page);
  const selectors = [
    ...(maskTimestamps ? TIMESTAMP_SELECTORS : []),
    ...(maskSelectors ?? []),
  ];
  const maskStyle =
    selectors.length > 0
      ? await page.evaluate((targetSelectors) => {
          const bg = document.documentElement.classList.contains('dark') ? '#27272a' : '#e4e4e7';
          return `${targetSelectors.join(', ')} { color: transparent !important; background-color: ${bg} !important; border-radius: 4px !important; } ${targetSelectors.map((selector) => `${selector} *`).join(', ')} { visibility: hidden !important; }`;
        }, selectors)
      : undefined;
  const style = [maskStyle, maskTimestamps ? FIXED_WIDTH_STYLE : undefined]
    .filter(Boolean)
    .join('\n');
  try {
    if (expandViewport && viewport) {
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      if (height > viewport.height) {
        await page.setViewportSize({ width: viewport.width, height });
        await settlePage(page);
      }
    }
    await page.screenshot({ path: target, animations: 'disabled', fullPage, scale, style });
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
        style,
      });
    } finally {
      if (viewport) await page.setViewportSize(viewport);
    }
  }

  return target;
}
