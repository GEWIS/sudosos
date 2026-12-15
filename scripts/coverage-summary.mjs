/**
 * Reads the `coverage-summary.json` that `pnpm test:apps` writes, for the coverage scripts.
 */
import fs from 'node:fs';
import path from 'node:path';

export const METRICS = ['lines', 'statements', 'branches', 'functions'];

/** Parses a summary and keys its files by repo path (`apps/wallet/src/...`), whatever the runner path was. */
export function parseSummary(raw) {
  const files = new Map();
  for (const [key, value] of Object.entries(raw)) {
    const match = key.match(/(?:^|\/)((?:apps|packages)\/[^/]+\/src\/.+)$/);
    if (match) files.set(match[1], value);
  }
  return { total: raw.total, files };
}

/** Reads `<dir>/coverage-summary.json`, or returns undefined when there is none. */
export function readSummary(dir) {
  const file = dir && path.join(dir, 'coverage-summary.json');
  if (!file || !fs.existsSync(file)) return undefined;
  return parseSummary(JSON.parse(fs.readFileSync(file, 'utf8')));
}

export function pct(metric) {
  return metric.total === 0 ? 100 : (100 * metric.covered) / metric.total;
}

function add(a, b) {
  return { total: a.total + b.total, covered: a.covered + b.covered };
}

/** Sums each metric per `apps/<name>` or `packages/<name>`. */
export function byPackage(summary) {
  const out = new Map();
  for (const [file, value] of summary.files) {
    const pkg = file.split('/').slice(0, 2).join('/');
    const entry = out.get(pkg) ?? Object.fromEntries(METRICS.map((m) => [m, { total: 0, covered: 0 }]));
    for (const m of METRICS) entry[m] = add(entry[m], value[m]);
    out.set(pkg, entry);
  }
  return out;
}
