import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverageDrops } from './coverage-ratchet.mjs';
import { parseSummary } from './coverage-summary.mjs';

const metric = (covered, total = 100) => ({ total, covered, skipped: 0, pct: 0 });
const file = (lines, branches = lines) => ({
  lines: metric(lines),
  statements: metric(lines),
  branches: metric(branches),
  functions: metric(lines),
});
const summary = (files) => parseSummary({ total: file(0), ...files });

test('passes when nothing dropped beyond the tolerance', () => {
  const base = summary({ '/w/sudosos/apps/wallet/src/a.ts': file(60) });
  const current = summary({ '/home/runner/sudosos/apps/wallet/src/a.ts': file(59.6) });
  assert.deepEqual(coverageDrops(current, base), []);
});

test('reports a package whose lines or branches dropped', () => {
  const base = summary({ 'apps/wallet/src/a.ts': file(60, 50), 'packages/ui/src/b.tsx': file(90) });
  const current = summary({ 'apps/wallet/src/a.ts': file(60, 40), 'packages/ui/src/b.tsx': file(80) });
  assert.deepEqual(
    coverageDrops(current, base).map(({ pkg, metric }) => `${pkg} ${metric}`),
    ['apps/wallet branches', 'packages/ui lines', 'packages/ui branches'],
  );
});

test('sums files per package, so new untested files count against it', () => {
  const base = summary({ 'packages/api/src/a.ts': file(80) });
  const current = summary({ 'packages/api/src/a.ts': file(80), 'packages/api/src/new.ts': file(0) });
  assert.equal(coverageDrops(current, base).length, 2);
});

test('skips packages without a baseline', () => {
  const base = summary({ 'apps/wallet/src/a.ts': file(60) });
  const current = summary({ 'apps/wallet/src/a.ts': file(60), 'apps/kiosk/src/a.ts': file(0) });
  assert.deepEqual(coverageDrops(current, base), []);
});
