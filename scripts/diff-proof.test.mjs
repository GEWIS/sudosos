import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { collectProofScreenshots, comparePngBuffers, diffProofDirs } from './diff-proof.mjs';

function makePng(width, height, fill = [20, 40, 60, 255], paint = null) {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (width * y + x) * 4;
      const rgba = paint ? paint(x, y, fill) : fill;
      png.data[idx] = rgba[0];
      png.data[idx + 1] = rgba[1];
      png.data[idx + 2] = rgba[2];
      png.data[idx + 3] = rgba[3];
    }
  }
  return PNG.sync.write(png);
}

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diff-proof-test-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function writeFile(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, data);
}

test('comparePngBuffers takes the identical-buffer fast path', () => {
  const buf = makePng(16, 12);
  const res = comparePngBuffers(buf, Buffer.from(buf));
  assert.deepEqual(res, {
    changed: false,
    diffPixels: 0,
    totalPixels: 192,
    diffPercent: 0,
    resized: false,
    baseSize: { width: 16, height: 12 },
    currentSize: { width: 16, height: 12 },
    diffPng: null,
  });
});

test('comparePngBuffers detects modified pixels and returns a valid diff PNG', () => {
  const base = makePng(10, 10, [0, 0, 0, 255]);
  // Flip 5 pixels in the top row to bright white (5 / 100 = 5%).
  const curr = makePng(10, 10, [0, 0, 0, 255], (x, y, fill) => (y === 0 && x < 5 ? [255, 255, 255, 255] : fill));
  const res = comparePngBuffers(base, curr);

  assert.equal(res.changed, true);
  assert.equal(res.resized, false);
  assert.equal(res.diffPixels, 5);
  assert.equal(res.totalPixels, 100);
  assert.equal(res.diffPercent, 5);
  assert.deepEqual(res.baseSize, { width: 10, height: 10 });
  assert.deepEqual(res.currentSize, { width: 10, height: 10 });
  assert.ok(Buffer.isBuffer(res.diffPng));

  const decoded = PNG.sync.read(res.diffPng);
  assert.equal(decoded.width, 10);
  assert.equal(decoded.height, 10);
});

test('comparePngBuffers pads resized PNGs and marks them changed and resized', () => {
  const base = makePng(10, 10, [30, 60, 90, 255]);
  const curr = makePng(10, 15, [30, 60, 90, 255]);
  const res = comparePngBuffers(base, curr);

  assert.equal(res.changed, true);
  assert.equal(res.resized, true);
  assert.equal(res.totalPixels, 150);
  assert.equal(res.diffPixels, 50);
  assert.equal(res.diffPercent, 33.33);
  assert.deepEqual(res.baseSize, { width: 10, height: 10 });
  assert.deepEqual(res.currentSize, { width: 10, height: 15 });
  assert.ok(Buffer.isBuffer(res.diffPng));

  const decoded = PNG.sync.read(res.diffPng);
  assert.equal(decoded.width, 10);
  assert.equal(decoded.height, 15);
});

test('collectProofScreenshots merges multiple shards and skips shards without screenshots', () => {
  withTempDir((tmp) => {
    const proofDir = path.join(tmp, 'proof');
    const png = makePng(4, 4);
    writeFile(path.join(proofDir, 'run-1', 'screenshots', 'wallet-home.png'), png);
    writeFile(path.join(proofDir, 'run-2', 'report.json'), JSON.stringify({ stats: {} }));
    writeFile(path.join(proofDir, 'run-3', 'screenshots', 'pos-checkout.png'), png);
    writeFile(path.join(proofDir, 'run-3', 'screenshots', 'notes.txt'), 'ignore');

    const map = collectProofScreenshots(proofDir);
    assert.deepEqual([...map.keys()].sort(), ['pos-checkout.png', 'wallet-home.png']);
    assert.equal(map.get('wallet-home.png'), path.resolve(proofDir, 'run-1', 'screenshots', 'wallet-home.png'));
    assert.equal(map.get('pos-checkout.png'), path.resolve(proofDir, 'run-3', 'screenshots', 'pos-checkout.png'));
  });
});

test('diffProofDirs classifies changed, resized, added, removed, and unchanged shots', () => {
  withTempDir((tmp) => {
    const currentDir = path.join(tmp, 'proof');
    const baselineDir = path.join(tmp, 'baseline');
    const outDir = path.join(tmp, 'out');

    const same = makePng(8, 8, [10, 20, 30, 255]);
    const modifiedBase = makePng(8, 8, [10, 20, 30, 255]);
    const modifiedCurr = makePng(8, 8, [10, 20, 30, 255], (x, y, f) =>
      x < 4 && y < 2 ? [250, 10, 10, 255] : f,
    );
    const resizedBase = makePng(8, 8, [40, 40, 40, 255]);
    const resizedCurr = makePng(12, 8, [40, 40, 40, 255]);

    // Current proof split across shards (including an empty-screenshots shard).
    writeFile(path.join(currentDir, 'shard-1', 'screenshots', 'wallet-same.png'), same);
    writeFile(path.join(currentDir, 'shard-1', 'screenshots', 'wallet-changed.png'), modifiedCurr);
    writeFile(path.join(currentDir, 'shard-2', 'report.json'), '{}');
    writeFile(path.join(currentDir, 'shard-3', 'screenshots', 'pos-resized.png'), resizedCurr);
    writeFile(path.join(currentDir, 'shard-3', 'screenshots', 'backoffice-added.png'), same);

    // Baseline in flat ci-proof/next layout.
    writeFile(path.join(baselineDir, 'wallet-same.png'), same);
    writeFile(path.join(baselineDir, 'wallet-changed.png'), modifiedBase);
    writeFile(path.join(baselineDir, 'pos-resized.png'), resizedBase);
    writeFile(path.join(baselineDir, 'session-removed.png'), same);

    const summary = diffProofDirs({
      currentDir,
      baselineDir,
      outDir,
      baseSha: '1234567890abcdef',
    });

    assert.equal(summary.hasBaseline, true);
    assert.equal(summary.baseRef, 'ci-proof/next');
    assert.equal(summary.baseSha, '1234567890abcdef');
    assert.deepEqual(summary.added, ['backoffice-added.png']);
    assert.deepEqual(summary.removed, ['session-removed.png']);
    assert.deepEqual(summary.unchanged, ['wallet-same.png']);
    assert.deepEqual(
      summary.changed.map((c) => c.name),
      ['pos-resized.png', 'wallet-changed.png'],
    );

    const changedEntry = summary.changed.find((c) => c.name === 'wallet-changed.png');
    assert.equal(changedEntry.diffPixels, 8);
    assert.equal(changedEntry.totalPixels, 64);
    assert.equal(changedEntry.diffPercent, 12.5);
    assert.equal(changedEntry.resized, false);

    const resizedEntry = summary.changed.find((c) => c.name === 'pos-resized.png');
    assert.equal(resizedEntry.resized, true);
    assert.deepEqual(resizedEntry.baseSize, { width: 8, height: 8 });
    assert.deepEqual(resizedEntry.currentSize, { width: 12, height: 8 });

    // Verify diff PNGs exist and decode cleanly; unchanged shots do not get a diff PNG.
    const diffPngPath = path.join(outDir, 'diffs', 'wallet-changed.png');
    assert.ok(fs.existsSync(diffPngPath));
    const decoded = PNG.sync.read(fs.readFileSync(diffPngPath));
    assert.equal(decoded.width, 8);
    assert.equal(decoded.height, 8);

    const resizedDiffPath = path.join(outDir, 'diffs', 'pos-resized.png');
    assert.ok(fs.existsSync(resizedDiffPath));
    const decodedResized = PNG.sync.read(fs.readFileSync(resizedDiffPath));
    assert.equal(decodedResized.width, 12);
    assert.equal(decodedResized.height, 8);

    assert.equal(fs.existsSync(path.join(outDir, 'diffs', 'wallet-same.png')), false);

    // Verify diff-summary.json matches returned object.
    const written = JSON.parse(fs.readFileSync(path.join(outDir, 'diff-summary.json'), 'utf8'));
    assert.deepEqual(written, summary);
  });
});

test('diffProofDirs handles missing baseline directory gracefully', () => {
  withTempDir((tmp) => {
    const currentDir = path.join(tmp, 'proof');
    const outDir = path.join(tmp, 'out');
    const png = makePng(6, 6);
    writeFile(path.join(currentDir, 'shard-1', 'screenshots', 'wallet-b.png'), png);
    writeFile(path.join(currentDir, 'shard-1', 'screenshots', 'pos-a.png'), png);

    const summary = diffProofDirs({
      currentDir,
      baselineDir: path.join(tmp, 'does-not-exist'),
      outDir,
      baseSha: 'deadbeef',
    });

    assert.deepEqual(summary, {
      hasBaseline: false,
      baseRef: 'ci-proof/next',
      baseSha: null,
      changed: [],
      added: [],
      removed: [],
      unchanged: ['pos-a.png', 'wallet-b.png'],
    });
    const written = JSON.parse(fs.readFileSync(path.join(outDir, 'diff-summary.json'), 'utf8'));
    assert.deepEqual(written, summary);
  });
});

test('CLI prints summary line and writes diff-summary.json', () => {
  withTempDir((tmp) => {
    const currentDir = path.join(tmp, 'proof');
    const baselineDir = path.join(tmp, 'baseline');
    const outDir = path.join(tmp, 'out');
    const png = makePng(4, 4);
    writeFile(path.join(currentDir, 'run-1', 'screenshots', 'wallet-a.png'), png);
    writeFile(path.join(baselineDir, 'wallet-a.png'), png);

    const stdout = execFileSync(
      process.execPath,
      [
        path.resolve('scripts/diff-proof.mjs'),
        currentDir,
        baselineDir,
        '--base-sha',
        'abcdef123456',
        '--out',
        outDir,
      ],
      { encoding: 'utf8' },
    );

    assert.equal(stdout.trim(), '[proof-diff] changed=0 added=0 removed=0 unchanged=1');
    const written = JSON.parse(fs.readFileSync(path.join(outDir, 'diff-summary.json'), 'utf8'));
    assert.equal(written.hasBaseline, true);
    assert.equal(written.baseSha, 'abcdef123456');
  });
});
