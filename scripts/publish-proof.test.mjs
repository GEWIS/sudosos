import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { collectProof, renderProofComment } from './publish-proof.mjs';

const ASCII_ONLY = /^[\x09\x0a\x0d\x20-\x7e]*$/;
const REPO = 'GEWIS/sudosos';
const PR_SHA = 'aaaa1111bbbb2222cccc3333dddd4444eeee5555';
const BASE_SHA = '9999888877776666555544443333222211110000';
const RUN_URL = 'https://github.com/GEWIS/sudosos/actions/runs/42';
const PASS_STATS = { expected: 50, unexpected: 0, flaky: 0, skipped: 0 };

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-proof-test-'));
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

test('renderProofComment renders changed, added, removed, and unchanged sections with baseSha vs sha URLs', () => {
  const body = renderProofComment({
    repo: REPO,
    sha: PR_SHA,
    runUrl: RUN_URL,
    stats: PASS_STATS,
    shots: ['pos-added.png', 'wallet-changed.png', 'wallet-same.png'],
    diffSummary: {
      hasBaseline: true,
      baseRef: 'ci-proof/next',
      baseSha: BASE_SHA,
      changed: [
        {
          name: 'wallet-changed.png',
          diffPixels: 46293,
          totalPixels: 921600,
          diffPercent: 5.02,
          resized: false,
          baseSize: { width: 1280, height: 720 },
          currentSize: { width: 1280, height: 720 },
        },
      ],
      added: ['pos-added.png'],
      removed: ['session-old.png'],
      unchanged: ['wallet-same.png'],
    },
  });

  assert.match(body, ASCII_ONLY);
  assert.ok(body.startsWith('<!-- sudosos-verify-proof -->\n## Verify proof\n'));
  assert.ok(
    body.includes(
      'PASS: 50 passed, 0 failed, 0 flaky, 0 skipped | 3 screenshots | 1 changed, 1 added, 1 removed | commit `aaaa111` | [run and HTML report](https://github.com/GEWIS/sudosos/actions/runs/42)',
    ),
  );

  // Changed table uses baseSha for Before, sha for After, and sha/diffs/ for Diff.
  assert.ok(body.includes('<details open><summary><b>Changed (1)</b></summary>'));
  assert.ok(body.includes('| Screenshot | Before (`next`) | After (PR) | Diff |'));
  assert.ok(body.includes('`wallet-changed.png`<br>5.02% (46,293 px)'));
  assert.ok(body.includes(`https://raw.githubusercontent.com/${REPO}/${BASE_SHA}/wallet-changed.png`));
  assert.ok(body.includes(`https://raw.githubusercontent.com/${REPO}/${PR_SHA}/wallet-changed.png`));
  assert.ok(body.includes(`https://raw.githubusercontent.com/${REPO}/${PR_SHA}/diffs/wallet-changed.png`));

  // Added uses PR sha; Removed uses baseSha.
  assert.ok(body.includes('<details open><summary><b>Added (1)</b></summary>'));
  assert.ok(body.includes(`https://raw.githubusercontent.com/${REPO}/${PR_SHA}/pos-added.png`));
  assert.ok(body.includes('<details open><summary><b>Removed (1)</b></summary>'));
  assert.ok(body.includes(`https://raw.githubusercontent.com/${REPO}/${BASE_SHA}/session-old.png`));

  // Unchanged is collapsed and grouped by prefix.
  assert.ok(body.includes('<details><summary><b>Unchanged (1)</b></summary>'));
  assert.ok(body.includes('<details><summary><b>wallet</b> (1)</summary>'));
  assert.ok(body.includes(`https://raw.githubusercontent.com/${REPO}/${PR_SHA}/wallet-same.png`));
});

test('renderProofComment shows all-match message when 0 screenshots changed', () => {
  const body = renderProofComment({
    repo: REPO,
    sha: PR_SHA,
    runUrl: undefined,
    stats: { expected: 10, unexpected: 1, flaky: 2, skipped: 3 },
    shots: ['pos-a.png', 'wallet-b.png'],
    diffSummary: {
      hasBaseline: true,
      baseRef: 'ci-proof/next',
      baseSha: BASE_SHA,
      changed: [],
      added: [],
      removed: [],
      unchanged: ['pos-a.png', 'wallet-b.png'],
    },
  });

  assert.match(body, ASCII_ONLY);
  assert.ok(
    body.includes(
      'FAIL: 10 passed, 1 failed, 2 flaky, 3 skipped | 2 screenshots | 0 changed against next | commit `aaaa111`',
    ),
  );
  assert.ok(body.includes('All 2 screenshots match `next` (`9999888`).'));
  assert.equal(body.includes('Changed ('), false);
  assert.equal(body.includes('Added ('), false);
  assert.equal(body.includes('Removed ('), false);
  assert.ok(body.includes('<details><summary><b>Unchanged (2)</b></summary>'));
});

test('renderProofComment includes resized dimensions metadata in Changed table', () => {
  const body = renderProofComment({
    repo: REPO,
    sha: PR_SHA,
    runUrl: RUN_URL,
    stats: PASS_STATS,
    shots: ['wallet-profile.png'],
    diffSummary: {
      hasBaseline: true,
      baseRef: 'ci-proof/next',
      baseSha: BASE_SHA,
      changed: [
        {
          name: 'wallet-profile.png',
          diffPixels: 51200,
          totalPixels: 972800,
          diffPercent: 5.26,
          resized: true,
          baseSize: { width: 1280, height: 720 },
          currentSize: { width: 1280, height: 760 },
        },
      ],
      added: [],
      removed: [],
      unchanged: [],
    },
  });

  assert.match(body, ASCII_ONLY);
  assert.ok(body.includes('`wallet-profile.png`<br>5.26% (51,200 px)<br>resized 1280x720 -> 1280x760'));
});

test('renderProofComment falls back to grouped layout when baseline is missing', () => {
  const shots = ['pos-checkout.png', 'wallet-home.png', 'wallet-profile.png'];

  for (const diffSummary of [
    null,
    { hasBaseline: false, baseRef: 'ci-proof/next', baseSha: null, changed: [], added: [], removed: [], unchanged: shots },
    { hasBaseline: true, baseRef: 'ci-proof/next', baseSha: null, changed: [], added: [], removed: [], unchanged: shots },
  ]) {
    const body = renderProofComment({
      repo: REPO,
      sha: PR_SHA,
      runUrl: RUN_URL,
      stats: undefined,
      shots,
      diffSummary,
    });

    assert.match(body, ASCII_ONLY);
    assert.ok(body.includes('No Playwright report found. | 3 screenshots | commit `aaaa111`'));
    assert.ok(body.includes('No `next` baseline found yet; showing all screenshots.'));
    assert.ok(body.includes('<details><summary><b>pos</b> (1)</summary>'));
    assert.ok(body.includes('<details><summary><b>wallet</b> (2)</summary>'));
    assert.equal(body.includes('Changed ('), false);
  }
});

test('collectProof merges screenshots and stats across shards and CLI dry-run works for baseline and PR modes', () => {
  withTempDir((tmp) => {
    const proofDir = path.join(tmp, 'proof');
    writeFile(path.join(proofDir, 'shard-1', 'screenshots', 'wallet-home.png'), 'png1');
    writeFile(
      path.join(proofDir, 'shard-1', 'report.json'),
      JSON.stringify({ stats: { expected: 12, unexpected: 0, flaky: 1, skipped: 0 } }),
    );
    writeFile(path.join(proofDir, 'shard-2', 'screenshots', 'pos-pay.png'), 'png2');
    writeFile(
      path.join(proofDir, 'shard-2', 'report.json'),
      JSON.stringify({ stats: { expected: 8, unexpected: 0, flaky: 0, skipped: 2 } }),
    );

    const collected = collectProof(proofDir);
    assert.deepEqual(collected.shots, ['pos-pay.png', 'wallet-home.png']);
    assert.deepEqual(collected.stats, { expected: 20, unexpected: 0, flaky: 1, skipped: 2 });

    const baselineOut = execFileSync(
      process.execPath,
      [path.resolve('scripts/publish-proof.mjs'), proofDir, '--baseline', '--dry-run'],
      { encoding: 'utf8' },
    );
    assert.match(baselineOut, ASCII_ONLY);
    assert.ok(baselineOut.includes('2 baseline screenshots to ci-proof/next'));
    assert.ok(baselineOut.includes('pos-pay.png'));
    assert.ok(baselineOut.includes('wallet-home.png'));

    const prOut = execFileSync(
      process.execPath,
      [path.resolve('scripts/publish-proof.mjs'), proofDir, '--dry-run'],
      { encoding: 'utf8' },
    );
    assert.match(prOut, ASCII_ONLY);
    assert.ok(prOut.includes('PASS: 20 passed, 0 failed, 1 flaky, 2 skipped | 2 screenshots'));
    assert.ok(prOut.includes('No `next` baseline found yet; showing all screenshots.'));

    const diffDir = path.join(tmp, 'diff');
    writeFile(
      path.join(diffDir, 'diff-summary.json'),
      JSON.stringify({
        hasBaseline: true,
        baseRef: 'ci-proof/next',
        baseSha: BASE_SHA,
        changed: [],
        added: ['pos-pay.png'],
        removed: [],
        unchanged: ['wallet-home.png'],
      }),
    );
    const prDiffOut = execFileSync(
      process.execPath,
      [path.resolve('scripts/publish-proof.mjs'), proofDir, '--diff', diffDir, '--dry-run'],
      { encoding: 'utf8' },
    );
    assert.match(prDiffOut, ASCII_ONLY);
    assert.ok(prDiffOut.includes('0 changed, 1 added, 0 removed'));
    assert.ok(prDiffOut.includes('<details open><summary><b>Added (1)</b></summary>'));
  });
});

test('publish-proof.mjs has zero external dependencies', () => {
  const source = fs.readFileSync(path.resolve('scripts/publish-proof.mjs'), 'utf8');
  const imports = [...source.matchAll(/^\s*import\s+.*?\s+from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
  assert.ok(imports.length > 0);
  for (const specifier of imports) {
    assert.ok(specifier.startsWith('node:'), `Expected node: built-in import, got ${specifier}`);
  }
});
