#!/usr/bin/env node
/**
 * Checks the backend issue keys in `specs/BACKEND_ISSUES.md`.
 *
 * - New keys are descriptive slugs (`BE-deposit-prelink`), never numbers. Parallel slices
 *   would otherwise race for the next free number.
 * - Each key appears in exactly one ledger row.
 * - Every `BE-*` reference in a slice spec (`specs/<app>/.../*.md`) exists in the ledger.
 *
 * Usage: node scripts/check-backend-issues.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Numbered keys from before the slug rule. Do not add to this list. */
export const LEGACY_KEYS = new Set(
  Array.from({ length: 12 }, (_, i) => `BE-${String(i + 1).padStart(2, '0')}`),
);
const SLUG = /^BE-[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/;

/** Keys named in the first cell of each ledger table row. */
export function ledgerKeys(ledger) {
  const keys = [];
  for (const line of ledger.split('\n')) {
    const cell = /^\|([^|]*)\|/.exec(line)?.[1];
    if (cell) keys.push(...[...cell.matchAll(/`(BE-[^`]+)`/g)].map((m) => m[1]));
  }
  return keys;
}

/** Returns every markdown spec file under `dir`, recursively, relative to `root`. */
export function specFiles(root, dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return specFiles(root, full);
    return entry.name.endsWith('.md') ? [path.relative(root, full)] : [];
  });
}

/** Returns a list of problems; empty when the ledger and specs agree. */
export function checkBackendIssues(ledger, specs) {
  const problems = [];
  const seen = new Set();
  for (const key of ledgerKeys(ledger)) {
    if (seen.has(key)) problems.push(`${key} appears in more than one ledger row`);
    seen.add(key);
    if (!LEGACY_KEYS.has(key) && !SLUG.test(key))
      problems.push(`${key} is not a descriptive key; use BE-<lowercase-slug>, e.g. BE-deposit-prelink`);
  }
  for (const [file, text] of specs) {
    for (const [key] of text.matchAll(/\bBE-[A-Za-z0-9-]*[A-Za-z0-9]/g)) {
      if (!seen.has(key)) problems.push(`${file} references ${key}, which is not in specs/BACKEND_ISSUES.md`);
    }
  }
  return [...new Set(problems)];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const specsDir = path.join(root, 'specs');
  const ledger = fs.readFileSync(path.join(specsDir, 'BACKEND_ISSUES.md'), 'utf8');
  const specs = fs
    .readdirSync(specsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((dir) => specFiles(root, path.join(specsDir, dir.name)))
    .map((file) => [file, fs.readFileSync(path.join(root, file), 'utf8')]);
  const problems = checkBackendIssues(ledger, specs);
  if (problems.length) {
    process.stderr.write(`Backend issue ledger check failed:\n${problems.map((p) => `- ${p}`).join('\n')}\n`);
    process.exit(1);
  }
  process.stdout.write(`Checked ${ledgerKeys(ledger).length} ledger keys against ${specs.length} slice specs\n`);
}
