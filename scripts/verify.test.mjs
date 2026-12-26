import assert from 'node:assert/strict';
import test from 'node:test';
import { getFreePort, needsBackendWithoutStripe, resolveWorkerCount } from './verify.mjs';

test('getFreePort never hands out a port twice or one that listen(0) could take', async () => {
  const ports = await Promise.all(Array.from({ length: 200 }, () => getFreePort()));
  assert.equal(new Set(ports).size, ports.length);
  assert.ok(ports.every((port) => port >= 1024 && port < 32_768));
});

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

test('needsBackendWithoutStripe starts the extra backend only for slices that prove it', () => {
  const needs = (targetArgs, doctorOnly = false) => needsBackendWithoutStripe({ doctorOnly, targetArgs });
  assert.equal(needs([]), true);
  assert.equal(needs([], true), false);
  assert.equal(needs(['e2e/specs/wallet/public-pay.spec.ts']), true);
  assert.equal(needs(['wallet/balance-and-topup']), true);
  assert.equal(needs(['backoffice/payment-requests']), true);
  assert.equal(needs(['wallet/profile']), false);
});
