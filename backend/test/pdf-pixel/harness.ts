/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */

import { promises as fs } from 'fs';
import path from 'path';
// eslint-disable-next-line import/extensions -- pdfjs-dist only ships the Node legacy build under its .mjs filename.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import pixelmatch from 'pixelmatch';

export const PAGE_SCALE = 2;
export const PIXEL_THRESHOLD = 0.1;
export const REFERENCE_DIR = path.join(__dirname, 'reference');
export const ARTIFACT_DIR = path.resolve(__dirname, '../../reports/pdf-pixel');

export interface RasterPage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface PageComparison {
  page: number;
  actual: RasterPage | null;
  expected: RasterPage | null;
  diffPixels: number | null;
  diffData: Uint8ClampedArray | null;
}

export interface PdfComparison {
  ok: boolean;
  actualPages: number;
  expectedPages: number;
  pages: PageComparison[];
}

/**
 * Render every page of a PDF to an RGBA raster at {@link PAGE_SCALE}.
 */
export async function rasterizePdf(pdf: Buffer): Promise<RasterPage[]> {
  const loadingTask = getDocument({ data: new Uint8Array(pdf) });
  try {
    const document = await loadingTask.promise;
    const pages: RasterPage[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const viewport = page.getViewport({ scale: PAGE_SCALE });
      const width = Math.ceil(viewport.width);
      const height = Math.ceil(viewport.height);
      const canvas = createCanvas(width, height);
      // pdf.js types expect a DOM canvas; its Node adapter accepts the @napi-rs/canvas canvas here.
      await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;

      const context = canvas.getContext('2d');
      const imageData = context.getImageData(0, 0, width, height);
      pages.push({ width, height, data: imageData.data });
    }
    return pages;
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Compare two PDFs page by page and pixel by pixel.
 */
export async function comparePdfs(actual: Buffer, expected: Buffer): Promise<PdfComparison> {
  const [actualPages, expectedPages] = await Promise.all([rasterizePdf(actual), rasterizePdf(expected)]);
  let ok = actualPages.length === expectedPages.length;
  const pages: PageComparison[] = [];
  const pageCount = Math.max(actualPages.length, expectedPages.length);

  for (let index = 0; index < pageCount; index++) {
    const actualPage = actualPages[index] ?? null;
    const expectedPage = expectedPages[index] ?? null;
    const pageNumber = index + 1;

    if (!actualPage || !expectedPage) {
      ok = false;
      pages.push({ page: pageNumber, actual: actualPage, expected: expectedPage, diffPixels: null, diffData: null });
      continue;
    }

    if (actualPage.width !== expectedPage.width || actualPage.height !== expectedPage.height) {
      ok = false;
      pages.push({ page: pageNumber, actual: actualPage, expected: expectedPage, diffPixels: null, diffData: null });
      continue;
    }

    const { width, height } = actualPage;
    const diffData = new Uint8ClampedArray(width * height * 4);
    const diffPixels = pixelmatch(actualPage.data, expectedPage.data, diffData, width, height, {
      threshold: PIXEL_THRESHOLD,
    });
    if (diffPixels !== 0) ok = false;
    pages.push({ page: pageNumber, actual: actualPage, expected: expectedPage, diffPixels, diffData });
  }

  return { ok, actualPages: actualPages.length, expectedPages: expectedPages.length, pages };
}

function encodePng(data: Uint8ClampedArray, width: number, height: number): Buffer {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  return canvas.toBuffer('image/png');
}

async function writeArtifacts(comparison: PdfComparison, referenceName: string, actualPdf: Buffer): Promise<string> {
  const directory = path.join(ARTIFACT_DIR, referenceName);
  await fs.mkdir(directory, { recursive: true });

  const writes: Promise<void>[] = [];
  for (const page of comparison.pages) {
    if (page.actual) {
      const png = encodePng(page.actual.data, page.actual.width, page.actual.height);
      writes.push(fs.writeFile(path.join(directory, `page-${page.page}-actual.png`), png));
    }
    if (page.expected) {
      const png = encodePng(page.expected.data, page.expected.width, page.expected.height);
      writes.push(fs.writeFile(path.join(directory, `page-${page.page}-expected.png`), png));
    }
    if (page.diffData && page.actual) {
      const png = encodePng(page.diffData, page.actual.width, page.actual.height);
      writes.push(fs.writeFile(path.join(directory, `page-${page.page}-diff.png`), png));
    }
  }

  writes.push(fs.writeFile(path.join(directory, 'actual.pdf'), actualPdf));

  const summary = {
    reference: referenceName,
    actualPages: comparison.actualPages,
    expectedPages: comparison.expectedPages,
    pages: comparison.pages.map((page) => ({
      page: page.page,
      actualWidth: page.actual?.width ?? null,
      actualHeight: page.actual?.height ?? null,
      expectedWidth: page.expected?.width ?? null,
      expectedHeight: page.expected?.height ?? null,
      diffPixels: page.diffPixels,
    })),
  };
  writes.push(fs.writeFile(path.join(directory, 'summary.json'), JSON.stringify(summary, null, 2)));

  await Promise.all(writes);
  return directory;
}

function buildMismatchMessage(comparison: PdfComparison, referenceName: string, artifactDirectory: string): string {
  const lines: string[] = [`PDF pixel comparison failed for "${referenceName}".`];

  if (comparison.actualPages !== comparison.expectedPages) {
    lines.push(`Page count mismatch: actual ${comparison.actualPages}, expected ${comparison.expectedPages}.`);
  }

  for (const page of comparison.pages) {
    if (!page.actual || !page.expected) {
      lines.push(`Page ${page.page} is missing from the ${page.actual ? 'expected' : 'actual'} PDF.`);
    } else if (page.actual.width !== page.expected.width || page.actual.height !== page.expected.height) {
      lines.push(
        `Page ${page.page} size mismatch: actual ${page.actual.width}x${page.actual.height}, ` +
        `expected ${page.expected.width}x${page.expected.height}.`,
      );
    }
  }

  const totalDiffPixels = comparison.pages.reduce((sum, page) => sum + (page.diffPixels ?? 0), 0);
  lines.push(`Total differing pixels: ${totalDiffPixels}.`);
  for (const page of comparison.pages) {
    if (page.diffPixels !== null) {
      lines.push(`Page ${page.page}: ${page.diffPixels} differing pixels.`);
    }
  }

  lines.push(`Artifacts written to ${artifactDirectory}.`);
  lines.push('If this layout change is intentional, update the reference with `pnpm pdf:reference`.');

  return lines.join('\n');
}

/**
 * Assert that `actualPdf` matches the stored reference pixel for pixel.
 * Set `PDF_PIXEL_UPDATE=1` (via `pnpm pdf:reference`) to store a new reference instead.
 */
export async function assertPdfMatchesReference(actualPdf: Buffer, referenceName: string): Promise<void> {
  const referencePath = path.join(REFERENCE_DIR, `${referenceName}.pdf`);

  if (process.env.PDF_PIXEL_UPDATE === '1') {
    await rasterizePdf(actualPdf);
    await fs.mkdir(REFERENCE_DIR, { recursive: true });
    await fs.writeFile(referencePath, actualPdf);
    return;
  }

  let expectedPdf: Buffer;
  try {
    expectedPdf = await fs.readFile(referencePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`Missing PDF reference "${referencePath}". Run \`pnpm pdf:reference\` to generate it.`);
    }
    throw error;
  }

  const comparison = await comparePdfs(actualPdf, expectedPdf);
  if (comparison.ok) return;

  const artifactDirectory = await writeArtifacts(comparison, referenceName, actualPdf);
  throw new Error(buildMismatchMessage(comparison, referenceName, artifactDirectory));
}
