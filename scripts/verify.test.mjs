import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveWorkerCount } from './verify.mjs';

test('resolveWorkerCount respects doctor mode, CLI flags, env var, CI, and CPU defaults', () => {
  assert.equal(resolveWorkerCount({ doctorOnly: true, pwArgs: ['--workers=4'], env: {}, cpuCount: 16 }), 1);
  assert.equal(resolveWorkerCount({ doctorOnly: false, pwArgs: ['--workers=3'], env: {}, cpuCount: 16 }), 3);
  assert.equal(resolveWorkerCount({ doctorOnly: false, pwArgs: ['--workers', '5'], env: {}, cpuCount: 16 }), 5);
  assert.equal(resolveWorkerCount({ doctorOnly: false, pwArgs: ['-j', '2'], env: {}, cpuCount: 16 }), 2);
  assert.equal(resolveWorkerCount({ doctorOnly: false, pwArgs: ['-j=6'], env: {}, cpuCount: 16 }), 6);
  assert.equal(
    resolveWorkerCount({ doctorOnly: false, pwArgs: [], env: { VERIFY_WORKERS: '3' }, cpuCount: 16 }),
    3,
  );
  assert.equal(
    resolveWorkerCount({ doctorOnly: false, pwArgs: [], env: { CI: 'true' }, cpuCount: 16 }),
    2,
  );
  assert.equal(resolveWorkerCount({ doctorOnly: false, pwArgs: [], env: {}, cpuCount: 16 }), 4);
  assert.equal(resolveWorkerCount({ doctorOnly: false, pwArgs: [], env: {}, cpuCount: 2 }), 1);
});
