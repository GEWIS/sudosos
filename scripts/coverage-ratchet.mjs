#!/usr/bin/env node
/**
 * Fails when a package's coverage drops against the latest `next` run.
 *
 * Usage: node scripts/coverage-ratchet.mjs <coverage-dir> <base-coverage-dir>
 *
 * Compares line and branch coverage per `apps/<name>` and `packages/<name>`. A drop of more than
 * TOLERANCE points fails. New packages and a missing baseline pass. Set ALLOW_COVERAGE_DROP=true
 * (the `allow-coverage-drop` PR label in CI) to report drops without failing.
 */
import { fileURLToPath } from 'node:url';
import { byPackage, pct, readSummary } from './coverage-summary.mjs';

export const TOLERANCE = 0.5;
const RATCHETED = ['lines', 'branches'];

/** Lists every ratcheted metric that dropped more than `tolerance` points, per package. */
export function coverageDrops(current, base, tolerance = TOLERANCE) {
  const now = byPackage(current);
  const before = byPackage(base);
  const drops = [];
  for (const [pkg, metrics] of now) {
    const old = before.get(pkg);
    if (!old) continue;
    for (const metric of RATCHETED) {
      if (old[metric].total === 0) continue;
      const from = pct(old[metric]);
      const to = pct(metrics[metric]);
      if (from - to > tolerance) drops.push({ pkg, metric, from, to });
    }
  }
  return drops;
}

function main([currentDir, baseDir]) {
  if (!currentDir) throw new Error('Usage: coverage-ratchet.mjs <coverage-dir> <base-coverage-dir>');
  const current = readSummary(currentDir);
  if (!current) throw new Error(`No coverage-summary.json in ${currentDir}`);
  const base = readSummary(baseDir);
  if (!base) {
    process.stdout.write('[coverage] no next baseline; skipping the ratchet\n');
    return 0;
  }
  const drops = coverageDrops(current, base);
  if (drops.length === 0) {
    process.stdout.write(`[coverage] no package dropped more than ${TOLERANCE} points\n`);
    return 0;
  }
  for (const { pkg, metric, from, to } of drops) {
    process.stdout.write(`[coverage] ${pkg} ${metric}: ${from.toFixed(1)}% -> ${to.toFixed(1)}%\n`);
  }
  if (process.env.ALLOW_COVERAGE_DROP === 'true') {
    process.stdout.write('[coverage] allowed by the allow-coverage-drop label\n');
    return 0;
  }
  process.stdout.write(
    `[coverage] coverage dropped more than ${TOLERANCE} points. Add tests, or add the allow-coverage-drop label if the drop is intended.\n`,
  );
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
