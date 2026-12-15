#!/usr/bin/env node
/**
 * Posts `pnpm verify` proof screenshots inline on a pull request.
 *
 * Usage: node scripts/publish-proof.mjs <proof-dir> [--dry-run]
 *
 * <proof-dir> holds one or more `<runId>/` folders as written by `scripts/verify.mjs`
 * (the downloaded `verify-proof-*` artifact). The newest one with screenshots is used.
 *
 * 1. Stores the screenshots as a single orphan commit on `ci-proof/pr-<number>`
 *    (force-pushed, so old runs leave no history behind).
 * 2. Creates or updates one PR comment that shows them by commit SHA.
 *
 * Env: GITHUB_REPOSITORY, PR_NUMBER, GITHUB_RUN_ID, GITHUB_SERVER_URL, GH_TOKEN (for `gh`).
 * Git must already be authenticated for `origin` (actions/checkout does this).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MARKER = '<!-- sudosos-verify-proof -->';
const [root, ...flags] = process.argv.slice(2);
const dryRun = flags.includes('--dry-run');
const repo = process.env.GITHUB_REPOSITORY ?? 'GEWIS/sudosos';
const pr = process.env.PR_NUMBER;
const runId = process.env.GITHUB_RUN_ID;
const server = process.env.GITHUB_SERVER_URL ?? 'https://github.com';

if (!root) throw new Error('Usage: publish-proof.mjs <proof-dir> [--dry-run]');
if (!dryRun && !/^\d+$/.test(pr ?? '')) throw new Error('PR_NUMBER must be a pull request number');

function git(args, input) {
  return execFileSync('git', args, { input, encoding: 'utf8', env: { ...process.env, ...gitEnv } }).trim();
}
let gitEnv = {};

function latestRun(dir) {
  if (!fs.existsSync(dir)) return undefined;
  return fs
    .readdirSync(dir)
    .filter((name) => fs.existsSync(path.join(dir, name, 'screenshots')))
    .sort()
    .at(-1);
}

const run = latestRun(root);
if (!run) {
  process.stdout.write(`[proof] no screenshots under ${root}; nothing to publish\n`);
  process.exit(0);
}
const runDir = path.join(root, run);
const shots = fs
  .readdirSync(path.join(runDir, 'screenshots'))
  .filter((name) => name.endsWith('.png'))
  .sort();

let stats;
try {
  stats = JSON.parse(fs.readFileSync(path.join(runDir, 'report.json'), 'utf8')).stats;
} catch {
  stats = undefined;
}

// Build the orphan commit with a throwaway index, so the checked-out tree is untouched.
const branch = `ci-proof/pr-${pr ?? 'dry-run'}`;
let sha = 'DRYRUN';
if (!dryRun) {
  gitEnv = { GIT_INDEX_FILE: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'proof-')), 'index') };
  for (const name of shots) {
    const blob = git(['hash-object', '-w', path.join(runDir, 'screenshots', name)]);
    git(['update-index', '--add', '--cacheinfo', `100644,${blob},${name}`]);
  }
  const tree = git(['write-tree']);
  sha = git(
    ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
      'commit-tree', tree, '-m', `Verify proof for #${pr} (run ${runId})`],
  );
  gitEnv = {};
  git(['push', '--force', 'origin', `${sha}:refs/heads/${branch}`]);
}

// Group by the first name segment: wallet-*, session-*, pos-*, backoffice-*.
const groups = new Map();
for (const name of shots) {
  const key = name.split('-')[0];
  groups.set(key, [...(groups.get(key) ?? []), name]);
}

const raw = (name) => `https://raw.githubusercontent.com/${repo}/${sha}/${encodeURIComponent(name)}`;
const runUrl = runId ? `${server}/${repo}/actions/runs/${runId}` : undefined;
const result = stats
  ? `${stats.unexpected ? '❌' : '✅'} ${stats.expected} passed, ${stats.unexpected} failed, ${stats.flaky} flaky, ${stats.skipped} skipped`
  : 'No Playwright report found.';

const lines = [
  MARKER,
  '## Verify proof',
  '',
  `${result} · ${shots.length} screenshots · commit \`${sha.slice(0, 7)}\`${runUrl ? ` · [run and HTML report](${runUrl})` : ''}`,
  '',
];
for (const [group, names] of groups) {
  lines.push(`<details><summary><b>${group}</b> (${names.length})</summary>`, '');
  for (const name of names) {
    lines.push(`<a href="${raw(name)}"><img src="${raw(name)}" width="320" alt="${name}" title="${name}"></a>`);
  }
  lines.push('', '</details>', '');
}
const body = lines.join('\n');

if (dryRun) {
  process.stdout.write(body);
  process.exit(0);
}

function gh(args, input) {
  return execFileSync('gh', args, { input, encoding: 'utf8' });
}
const comments = JSON.parse(
  gh(['api', '--paginate', '--slurp', `repos/${repo}/issues/${pr}/comments?per_page=100`]),
).flat();
const existing = comments.find(
  (c) => c.user?.login === 'github-actions[bot]' && c.body?.startsWith(MARKER),
);
const payload = JSON.stringify({ body });
if (existing) gh(['api', '-X', 'PATCH', `repos/${repo}/issues/comments/${existing.id}`, '--input', '-'], payload);
else gh(['api', '-X', 'POST', `repos/${repo}/issues/${pr}/comments`, '--input', '-'], payload);
process.stdout.write(`[proof] published ${shots.length} screenshots to ${branch} (${sha.slice(0, 7)})\n`);
