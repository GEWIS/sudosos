#!/usr/bin/env node
/**
 * Diffs `pnpm verify` proof screenshots against the `ci-proof/next` baseline.
 *
 * Usage:
 *   node scripts/diff-proof.mjs <proof-dir> [<baseline-dir>] [--base-sha <sha>] --out <diff-dir>
 *
 * Writes `<diff-dir>/diff-summary.json` and, for every changed screenshot,
 * `<diff-dir>/diffs/<name>.png`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

const BASE_REF = 'ci-proof/next';
const DEFAULT_MATCH_OPTIONS = { threshold: 0.1, includeAA: false };

/**
 * Scans `<proof-dir>/<runId>/screenshots/*.png`, skipping shards with no
 * `screenshots/` directory. Returns a Map of filename -> absolute path.
 */
export function collectProofScreenshots(proofDir) {
  const files = new Map();
  if (!proofDir || !fs.existsSync(proofDir)) return files;
  for (const entry of fs.readdirSync(proofDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const shotsDir = path.join(proofDir, entry.name, 'screenshots');
    if (!fs.existsSync(shotsDir)) continue;
    for (const name of fs.readdirSync(shotsDir)) {
      if (name.endsWith('.png')) files.set(name, path.resolve(shotsDir, name));
    }
  }
  return files;
}

/**
 * Collects baseline screenshots from either a flat directory of `*.png` files
 * (such as a `ci-proof/next` checkout) or a sharded proof directory.
 */
function collectBaselineScreenshots(baselineDir) {
  const files = new Map();
  if (!baselineDir || !fs.existsSync(baselineDir)) return files;
  for (const entry of fs.readdirSync(baselineDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.png')) {
      files.set(entry.name, path.resolve(baselineDir, entry.name));
    }
  }
  if (files.size > 0) return files;
  return collectProofScreenshots(baselineDir);
}

/** Reads width/height directly from the PNG IHDR chunk without inflating pixel data. */
function readPngDimensions(buf) {
  if (buf.length >= 24 && buf.subarray(12, 16).toString('ascii') === 'IHDR') {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  const parsed = PNG.sync.read(buf);
  return { width: parsed.width, height: parsed.height };
}

/** Copies RGBA pixel data to the top-left of a transparent `width x height` canvas. */
function padRgba(img, width, height) {
  if (img.width === width && img.height === height) return img.data;
  const out = Buffer.alloc(width * height * 4);
  const srcRowBytes = img.width * 4;
  const dstRowBytes = width * 4;
  for (let y = 0; y < img.height; y++) {
    img.data.copy(out, y * dstRowBytes, y * srcRowBytes, (y + 1) * srcRowBytes);
  }
  return out;
}

/**
 * Compares two PNG buffers with pixelmatch. Identical buffers skip PNG inflation.
 * Resized images are padded to `max(w1, w2) x max(h1, h2)` and always marked changed.
 */
export function comparePngBuffers(baseBuf, currentBuf, options = {}) {
  if (baseBuf.equals(currentBuf)) {
    const size = readPngDimensions(baseBuf);
    const totalPixels = size.width * size.height;
    return {
      changed: false,
      diffPixels: 0,
      totalPixels,
      diffPercent: 0,
      resized: false,
      baseSize: { width: size.width, height: size.height },
      currentSize: { width: size.width, height: size.height },
      diffPng: null,
    };
  }

  const base = PNG.sync.read(baseBuf);
  const curr = PNG.sync.read(currentBuf);
  const baseSize = { width: base.width, height: base.height };
  const currentSize = { width: curr.width, height: curr.height };
  const resized = base.width !== curr.width || base.height !== curr.height;
  const matchOptions = { ...DEFAULT_MATCH_OPTIONS, ...options };

  const width = Math.max(base.width, curr.width);
  const height = Math.max(base.height, curr.height);
  const baseData = resized ? padRgba(base, width, height) : base.data;
  const currData = resized ? padRgba(curr, width, height) : curr.data;

  const diff = new PNG({ width, height });
  const diffPixels = pixelmatch(baseData, currData, diff.data, width, height, matchOptions);
  const totalPixels = width * height;
  const changed = resized || diffPixels > 0;
  const diffPercent = totalPixels > 0 ? Number(((diffPixels / totalPixels) * 100).toFixed(2)) : 0;

  return {
    changed,
    diffPixels,
    totalPixels,
    diffPercent,
    resized,
    baseSize,
    currentSize,
    diffPng: changed ? PNG.sync.write(diff) : null,
  };
}

/**
 * Diffs all screenshots in `currentDir` against `baselineDir`, writing
 * `<outDir>/diff-summary.json` and `<outDir>/diffs/<name>` for changed shots.
 */
export function diffProofDirs({ currentDir, baselineDir, outDir, baseSha }) {
  const currentFiles = collectProofScreenshots(currentDir);
  const baselineFiles = collectBaselineScreenshots(baselineDir);
  const currentNames = [...currentFiles.keys()].sort();
  const baselineNames = [...baselineFiles.keys()].sort();

  fs.mkdirSync(outDir, { recursive: true });

  if (baselineFiles.size === 0) {
    const summary = {
      hasBaseline: false,
      baseRef: BASE_REF,
      baseSha: null,
      changed: [],
      added: [],
      removed: [],
      unchanged: currentNames,
    };
    fs.writeFileSync(path.join(outDir, 'diff-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
    return summary;
  }

  const changed = [];
  const added = [];
  const removed = [];
  const unchanged = [];
  const diffsDir = path.join(outDir, 'diffs');

  for (const name of currentNames) {
    if (!baselineFiles.has(name)) {
      added.push(name);
      continue;
    }
    const baseBuf = fs.readFileSync(baselineFiles.get(name));
    const currentBuf = fs.readFileSync(currentFiles.get(name));
    const result = comparePngBuffers(baseBuf, currentBuf);
    if (result.changed) {
      fs.mkdirSync(diffsDir, { recursive: true });
      fs.writeFileSync(path.join(diffsDir, name), result.diffPng);
      changed.push({
        name,
        diffPixels: result.diffPixels,
        totalPixels: result.totalPixels,
        diffPercent: result.diffPercent,
        resized: result.resized,
        baseSize: result.baseSize,
        currentSize: result.currentSize,
      });
    } else {
      unchanged.push(name);
    }
  }

  for (const name of baselineNames) {
    if (!currentFiles.has(name)) removed.push(name);
  }

  const summary = {
    hasBaseline: true,
    baseRef: BASE_REF,
    baseSha: baseSha || null,
    changed,
    added,
    removed,
    unchanged,
  };
  fs.writeFileSync(path.join(outDir, 'diff-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}

function parseArgs(argv) {
  const positional = [];
  let outDir;
  let baseSha;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out') {
      outDir = argv[++i];
    } else if (arg.startsWith('--out=')) {
      outDir = arg.slice('--out='.length);
    } else if (arg === '--base-sha') {
      baseSha = argv[++i];
    } else if (arg.startsWith('--base-sha=')) {
      baseSha = arg.slice('--base-sha='.length);
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
  }
  const [currentDir, baselineDir] = positional;
  if (!currentDir || !outDir) {
    throw new Error('Usage: diff-proof.mjs <proof-dir> [<baseline-dir>] [--base-sha <sha>] --out <diff-dir>');
  }
  return { currentDir, baselineDir, outDir, baseSha };
}

function main(argv) {
  const opts = parseArgs(argv);
  const summary = diffProofDirs(opts);
  process.stdout.write(
    `[proof-diff] changed=${summary.changed.length} added=${summary.added.length} removed=${summary.removed.length} unchanged=${summary.unchanged.length}\n`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
