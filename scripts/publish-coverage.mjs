#!/usr/bin/env node
/**
 * Posts unit and Storybook test coverage for `apps/` and `packages/` on a pull request.
 *
 * Usage: node scripts/publish-coverage.mjs <coverage-dir> [<base-coverage-dir>] [--dry-run]
 *
 * Each dir holds the `coverage-summary.json` written by `pnpm test:apps` (the root
 * `vitest.config.mts`). The base dir is the summary of the latest `next` push, if one was found.
 * Creates or updates one PR comment with the totals, a table per package and the changed files.
 *
 * Env: GITHUB_REPOSITORY, PR_NUMBER, GITHUB_RUN_ID, GITHUB_SERVER_URL, GH_TOKEN (for `gh`).
 */
import { execFileSync } from 'node:child_process';
import { TOLERANCE } from './coverage-ratchet.mjs';
import { METRICS, byPackage, pct, readSummary } from './coverage-summary.mjs';

const MARKER = '<!-- sudosos-apps-coverage -->';
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const [currentDir, baseDir] = args.filter((arg) => !arg.startsWith('--'));
const repo = process.env.GITHUB_REPOSITORY ?? 'GEWIS/sudosos';
const pr = process.env.PR_NUMBER;
const runId = process.env.GITHUB_RUN_ID;
const server = process.env.GITHUB_SERVER_URL ?? 'https://github.com';

if (!currentDir) throw new Error('Usage: publish-coverage.mjs <coverage-dir> [<base-coverage-dir>] [--dry-run]');
if (!dryRun && !/^\d+$/.test(pr ?? '')) throw new Error('PR_NUMBER must be a pull request number');

const current = readSummary(currentDir);
if (!current) throw new Error(`No coverage-summary.json in ${currentDir}`);
const base = readSummary(baseDir);

function fmt(value) {
  return `${value.toFixed(1)}%`;
}
function delta(now, before) {
  if (before === undefined) return '';
  const diff = now - before;
  if (Math.abs(diff) < 0.05) return ' (±0)';
  return ` (${diff > 0 ? '+' : ''}${diff.toFixed(1)})`;
}

const runUrl = runId ? `${server}/${repo}/actions/runs/${runId}` : undefined;
const lines = [MARKER, '## Apps coverage', ''];
lines.push(
  METRICS.map((m) => `${m[0].toUpperCase()}${m.slice(1)} **${fmt(pct(current.total[m]))}**${delta(pct(current.total[m]), base && pct(base.total[m]))}`).join(' · '),
  '',
);
lines.push(
  base ? 'Changes are in points against the latest `next` run.' : 'No `next` baseline found yet, so there are no changes to compare.',
  '',
);

const packages = byPackage(current);
const basePackages = base ? byPackage(base) : new Map();
lines.push('| Package | Lines | Branches | Functions |', '|---|---|---|---|');
for (const pkg of [...packages.keys()].sort()) {
  const now = packages.get(pkg);
  const before = basePackages.get(pkg);
  const cells = ['lines', 'branches', 'functions'].map(
    (m) => `${fmt(pct(now[m]))}${delta(pct(now[m]), before && pct(before[m]))}`,
  );
  lines.push(`| \`${pkg}\` | ${cells.join(' | ')} |`);
}
lines.push('');

let changed = [];
if (!dryRun) {
  const files = execFileSync(
    'gh',
    ['api', '--paginate', '--jq', '.[].filename', `repos/${repo}/pulls/${pr}/files?per_page=100`],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
    .split('\n')
    .filter(Boolean);
  changed = files.filter((name) => current.files.has(name)).sort();
}
if (changed.length > 0) {
  lines.push(`<details><summary>Changed files (${changed.length})</summary>`, '');
  lines.push('| File | Lines | Branches |', '|---|---|---|');
  for (const file of changed) {
    const now = current.files.get(file);
    const before = base?.files.get(file);
    lines.push(
      `| \`${file}\` | ${fmt(pct(now.lines))}${delta(pct(now.lines), before && pct(before.lines))} | ${fmt(pct(now.branches))} |`,
    );
  }
  lines.push('', '</details>', '');
}
lines.push(
  `\`check-and-verify\` fails when a package's line or branch coverage drops more than ${TOLERANCE} points; the \`allow-coverage-drop\` label allows it.`,
  '',
);
lines.push(
  `Unit and Storybook tests only; Playwright e2e runs are not counted.${runUrl ? ` Full HTML report: \`apps-coverage\` artifact of [this run](${runUrl}).` : ''}`,
);
const body = lines.join('\n');

if (dryRun) {
  process.stdout.write(`${body}\n`);
  process.exit(0);
}

function gh(ghArgs, input) {
  return execFileSync('gh', ghArgs, { input, encoding: 'utf8' });
}
const comments = JSON.parse(
  gh(['api', '--paginate', '--slurp', `repos/${repo}/issues/${pr}/comments?per_page=100`]),
).flat();
const existing = comments.find((c) => c.user?.login === 'github-actions[bot]' && c.body?.startsWith(MARKER));
const payload = JSON.stringify({ body });
if (existing) gh(['api', '-X', 'PATCH', `repos/${repo}/issues/comments/${existing.id}`, '--input', '-'], payload);
else gh(['api', '-X', 'POST', `repos/${repo}/issues/${pr}/comments`, '--input', '-'], payload);
process.stdout.write(`[coverage] published lines ${fmt(pct(current.total.lines))}\n`);
