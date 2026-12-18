import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedFiles, decide, tail, touchesCheckedPaths } from './check-changed.mjs';

test('reads both sides of a rename from porcelain -z output', () => {
  const porcelain = ' M apps/wallet/a.ts\0R  docs/new.md\0apps/old.ts\0?? specs/wallet/x.md\0';
  assert.deepEqual(changedFiles(porcelain), ['apps/wallet/a.ts', 'docs/new.md', 'apps/old.ts', 'specs/wallet/x.md']);
});

test('matches the paths Apps CI checks', () => {
  for (const file of [
    'apps/wallet/src/main.tsx',
    'packages/ui/src/button.tsx',
    'e2e/specs/wallet/session.spec.ts',
    'specs/BACKEND_ISSUES.md',
    'scripts/check-changed.mjs',
    'backend/cli/scenario.ts',
    'backend/cli/scenario/wallet-session.ts',
    'package.json',
    'pnpm-lock.yaml',
  ]) {
    assert.equal(touchesCheckedPaths([file]), true, file);
  }
});

test('ignores paths outside Apps CI', () => {
  for (const file of [
    'backend/src/index.ts',
    'frontend/apps/dashboard/src/main.ts',
    'docs/frontend-decisions.md',
    'AGENTS.md',
    'backend/package.json',
    'scripts/setup-dev.sh',
  ]) {
    assert.equal(touchesCheckedPaths([file]), false, file);
  }
});

const base = { files: ['apps/wallet/a.ts'], fingerprint: 'b', lastPass: 'a', lastFail: undefined, stopHookActive: false };

test('skips a tree that touches no checked path', () => {
  assert.equal(decide({ ...base, files: ['backend/src/index.ts'] }), 'skip');
});

test('reuses a pass for the same tree', () => {
  assert.equal(decide({ ...base, lastPass: 'b' }), 'cached-pass');
});

test('runs again after a failure when the agent changed something', () => {
  assert.equal(decide({ ...base, lastFail: 'a', stopHookActive: true }), 'run');
});

test('lets the agent stop when it made no change since the last failure', () => {
  assert.equal(decide({ ...base, lastFail: 'b', stopHookActive: true }), 'give-up');
});

test('runs a failed tree again on a fresh stop', () => {
  assert.equal(decide({ ...base, lastFail: 'b', stopHookActive: false }), 'run');
});

test('keeps the last lines of output', () => {
  assert.equal(tail('a\nb\nc\n', 2), 'b\nc');
});
