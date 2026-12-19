#!/usr/bin/env node
/**
 * Posts `pnpm verify` proof screenshots inline on a pull request, or publishes
 * the `next` baseline branch.
 *
 * Usage:
 *   node scripts/publish-proof.mjs <proof-dir> --baseline [--dry-run]
 *   node scripts/publish-proof.mjs <proof-dir> [--diff <diff-dir>] [--dry-run]
 *
 * <proof-dir> holds one `<runId>/` folder per verify shard, as written by `scripts/verify.mjs`
 * (the downloaded `verify-proof-<run>-<shard>` artifacts). Their screenshots and counts are combined.
 *
 * In PR mode:
 * 1. Stores the screenshots (and any diff PNGs under `diffs/`) as a single orphan commit
 *    on `ci-proof/pr-<number>` (force-pushed, so old runs leave no history behind).
 * 2. Creates or updates one PR comment that shows them by commit SHA.
 *
 * In `--baseline` mode:
 * 1. Stores the screenshots as a single orphan commit on `ci-proof/next` (force-pushed).
 * 2. Does not post a PR comment.
 *
 * ZERO external dependencies (Node built-ins only), because this runs in a write-token CI job
 * without `pnpm install`.
 *
 * Env: GITHUB_REPOSITORY, PR_NUMBER, GITHUB_RUN_ID, GITHUB_SERVER_URL, GH_TOKEN (for `gh`).
 * Git must already be authenticated for `origin` (actions/checkout does this).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MARKER = '<!-- sudosos-verify-proof -->';
const BASELINE_BRANCH = 'ci-proof/next';

/** Formats a non-negative integer with ASCII thousands separators. */
function formatInt(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Collects shard directories, screenshots, and merged Playwright stats from `<proof-dir>`. */
export function collectProof(root) {
  const runDirs =
    root && fs.existsSync(root)
      ? fs
          .readdirSync(root, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => path.join(root, entry.name))
          // A shard that took no screenshots has no screenshots/ folder (empty folders are not uploaded).
          .filter(
            (dir) =>
              fs.existsSync(path.join(dir, 'screenshots')) || fs.existsSync(path.join(dir, 'report.json')),
          )
      : [];

  const files = new Map();
  for (const dir of runDirs) {
    const shotsDir = path.join(dir, 'screenshots');
    if (!fs.existsSync(shotsDir)) continue;
    for (const name of fs.readdirSync(shotsDir)) {
      if (name.endsWith('.png')) files.set(name, path.join(shotsDir, name));
    }
  }
  const shots = [...files.keys()].sort();

  let stats;
  for (const dir of runDirs) {
    try {
      const shard = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8')).stats;
      stats ??= { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
      for (const key of Object.keys(stats)) stats[key] += shard[key] ?? 0;
    } catch {
      // A shard that crashed before Playwright wrote its report adds nothing.
    }
  }

  return { runDirs, files, shots, stats };
}

/** Groups screenshot names by their first `-` segment (`wallet-*`, `session-*`, `pos-*`, `backoffice-*`). */
function groupShots(names) {
  const groups = new Map();
  for (const name of names) {
    const key = name.split('-')[0];
    groups.set(key, [...(groups.get(key) ?? []), name]);
  }
  return groups;
}

function appendGroupedThumbnails(lines, names, urlFor) {
  for (const [group, groupNames] of groupShots(names)) {
    lines.push(`<details><summary><b>${group}</b> (${groupNames.length})</summary>`, '');
    for (const name of groupNames) {
      lines.push(
        `<a href="${urlFor(name)}"><img src="${urlFor(name)}" width="320" alt="${name}" title="${name}"></a>`,
      );
    }
    lines.push('', '</details>', '');
  }
}

/** Renders the plain-ASCII PR proof comment markdown. */
export function renderProofComment({ repo, sha, runUrl, stats, shots, diffSummary }) {
  const raw = (name) => `https://raw.githubusercontent.com/${repo}/${sha}/${encodeURIComponent(name)}`;
  const diffRaw = (name) =>
    `https://raw.githubusercontent.com/${repo}/${sha}/diffs/${encodeURIComponent(name)}`;

  const hasValidBaseline = Boolean(diffSummary?.hasBaseline && diffSummary.baseSha);
  const baseSha = hasValidBaseline ? diffSummary.baseSha : null;
  const baseRaw = (name) => `https://raw.githubusercontent.com/${repo}/${baseSha}/${encodeURIComponent(name)}`;

  const changed = hasValidBaseline ? (diffSummary.changed ?? []) : [];
  const added = hasValidBaseline ? (diffSummary.added ?? []) : [];
  const removed = hasValidBaseline ? (diffSummary.removed ?? []) : [];
  const unchanged = hasValidBaseline ? (diffSummary.unchanged ?? []) : [];

  const result = stats
    ? `${stats.unexpected ? 'FAIL' : 'PASS'}: ${stats.expected} passed, ${stats.unexpected} failed, ${stats.flaky} flaky, ${stats.skipped} skipped`
    : 'No Playwright report found.';

  let diffBadge = null;
  if (hasValidBaseline) {
    diffBadge =
      changed.length === 0 && added.length === 0 && removed.length === 0
        ? '0 changed against next'
        : `${changed.length} changed, ${added.length} added, ${removed.length} removed`;
  }

  const summaryParts = [result, `${shots.length} screenshots`];
  if (diffBadge) summaryParts.push(diffBadge);
  summaryParts.push(`commit \`${sha.slice(0, 7)}\``);
  if (runUrl) summaryParts.push(`[run and HTML report](${runUrl})`);

  const lines = [MARKER, '## Verify proof', '', summaryParts.join(' | '), ''];

  if (hasValidBaseline) {
    if (changed.length === 0 && added.length === 0 && removed.length === 0) {
      lines.push(`All ${shots.length} screenshots match \`next\` (\`${baseSha.slice(0, 7)}\`).`, '');
    }

    if (changed.length > 0) {
      lines.push(
        `<details open><summary><b>Changed (${changed.length})</b></summary>`,
        '',
        '| Screenshot | Before (`next`) | After (PR) | Diff |',
        '| --- | --- | --- | --- |',
      );
      for (const c of changed) {
        let meta = `${Number(c.diffPercent).toFixed(2)}% (${formatInt(c.diffPixels)} px)`;
        if (c.resized && c.baseSize && c.currentSize) {
          meta += `<br>resized ${c.baseSize.width}x${c.baseSize.height} -> ${c.currentSize.width}x${c.currentSize.height}`;
        }
        lines.push(
          `| \`${c.name}\`<br>${meta} | <a href="${baseRaw(c.name)}"><img src="${baseRaw(c.name)}" width="240" alt="Before ${c.name}"></a> | <a href="${raw(c.name)}"><img src="${raw(c.name)}" width="240" alt="After ${c.name}"></a> | <a href="${diffRaw(c.name)}"><img src="${diffRaw(c.name)}" width="240" alt="Diff ${c.name}"></a> |`,
        );
      }
      lines.push('', '</details>', '');
    }

    if (added.length > 0) {
      lines.push(`<details open><summary><b>Added (${added.length})</b></summary>`, '');
      for (const name of added) {
        lines.push(
          `<a href="${raw(name)}"><img src="${raw(name)}" width="320" alt="${name}" title="${name}"></a>`,
        );
      }
      lines.push('', '</details>', '');
    }

    if (removed.length > 0) {
      lines.push(`<details open><summary><b>Removed (${removed.length})</b></summary>`, '');
      for (const name of removed) {
        lines.push(
          `<a href="${baseRaw(name)}"><img src="${baseRaw(name)}" width="320" alt="${name}" title="${name}"></a>`,
        );
      }
      lines.push('', '</details>', '');
    }

    if (unchanged.length > 0) {
      lines.push(`<details><summary><b>Unchanged (${unchanged.length})</b></summary>`, '');
      appendGroupedThumbnails(lines, unchanged, raw);
      lines.push('</details>', '');
    }
  } else {
    lines.push('No `next` baseline found yet; showing all screenshots.', '');
    appendGroupedThumbnails(lines, shots, raw);
  }

  return lines.join('\n');
}

function readDiffArtifacts(diffDir) {
  if (!diffDir) return { diffSummary: null, diffFiles: new Map() };
  const summaryPath = path.join(diffDir, 'diff-summary.json');
  if (!fs.existsSync(summaryPath)) return { diffSummary: null, diffFiles: new Map() };
  const diffSummary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
  const diffFiles = new Map();
  const diffsDir = path.join(diffDir, 'diffs');
  if (fs.existsSync(diffsDir)) {
    for (const name of fs.readdirSync(diffsDir)) {
      if (name.endsWith('.png')) diffFiles.set(name, path.join(diffsDir, name));
    }
  }
  return { diffSummary, diffFiles };
}

function publishOrphanCommit({ entries, branch, message }) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-'));
  const git = (args, extraEnv = {}) =>
    execFileSync('git', args, { encoding: 'utf8', env: { ...process.env, ...extraEnv } }).trim();
  const indexEnv = { GIT_INDEX_FILE: path.join(tmpDir, 'index') };
  try {
    for (const { gitPath, filePath } of entries) {
      const blob = git(['hash-object', '-w', filePath], indexEnv);
      git(['update-index', '--add', '--cacheinfo', `100644,${blob},${gitPath}`], indexEnv);
    }
    const tree = git(['write-tree'], indexEnv);
    const sha = git(
      [
        '-c',
        'user.name=github-actions[bot]',
        '-c',
        'user.email=41898282+github-actions[bot]@users.noreply.github.com',
        'commit-tree',
        tree,
        '-m',
        message,
      ],
      indexEnv,
    );
    git(['push', '--force', 'origin', `${sha}:refs/heads/${branch}`]);
    return sha;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  let root;
  let baseline = false;
  let dryRun = false;
  let diffDir;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--baseline') {
      baseline = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--diff') {
      diffDir = argv[++i];
    } else if (arg.startsWith('--diff=')) {
      diffDir = arg.slice('--diff='.length);
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!root) {
      root = arg;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }
  if (!root) {
    throw new Error('Usage: publish-proof.mjs <proof-dir> [--baseline | --diff <diff-dir>] [--dry-run]');
  }
  if (baseline && diffDir) {
    throw new Error('--baseline and --diff cannot be combined');
  }
  return { root, baseline, dryRun, diffDir };
}

function main(argv) {
  const { root, baseline, dryRun, diffDir } = parseArgs(argv);
  const repo = process.env.GITHUB_REPOSITORY ?? 'GEWIS/sudosos';
  const pr = process.env.PR_NUMBER;
  const runId = process.env.GITHUB_RUN_ID;
  const server = process.env.GITHUB_SERVER_URL ?? 'https://github.com';

  if (!baseline && !dryRun && !/^\d+$/.test(pr ?? '')) {
    throw new Error('PR_NUMBER must be a pull request number');
  }

  const { runDirs, files, shots, stats } = collectProof(root);
  if (runDirs.length === 0 || (baseline && shots.length === 0)) {
    process.stdout.write(`[proof] no screenshots under ${root}; nothing to publish\n`);
    return;
  }

  if (baseline) {
    if (dryRun) {
      process.stdout.write(
        `[proof] dry-run: would publish ${shots.length} baseline screenshots to ${BASELINE_BRANCH}:\n`,
      );
      for (const name of shots) process.stdout.write(`  ${name}\n`);
      return;
    }
    const entries = shots.map((name) => ({ gitPath: name, filePath: files.get(name) }));
    const sha = publishOrphanCommit({
      entries,
      branch: BASELINE_BRANCH,
      message: `Verify proof baseline for next (run ${runId})`,
    });
    process.stdout.write(
      `[proof] published ${shots.length} baseline screenshots to ${BASELINE_BRANCH} (${sha.slice(0, 7)})\n`,
    );
    return;
  }

  const { diffSummary, diffFiles } = readDiffArtifacts(diffDir);
  const branch = `ci-proof/pr-${pr ?? 'dry-run'}`;
  let sha = 'DRYRUN';

  if (!dryRun) {
    const entries = [
      ...shots.map((name) => ({ gitPath: name, filePath: files.get(name) })),
      ...[...diffFiles.keys()].sort().map((name) => ({
        gitPath: `diffs/${name}`,
        filePath: diffFiles.get(name),
      })),
    ];
    sha = publishOrphanCommit({
      entries,
      branch,
      message: `Verify proof for #${pr} (run ${runId})`,
    });
  }

  const runUrl = runId ? `${server}/${repo}/actions/runs/${runId}` : undefined;
  const body = renderProofComment({ repo, sha, runUrl, stats, shots, diffSummary });

  if (dryRun) {
    process.stdout.write(body);
    return;
  }

  const gh = (args, input) => execFileSync('gh', args, { input, encoding: 'utf8' });
  const comments = JSON.parse(
    gh(['api', '--paginate', '--slurp', `repos/${repo}/issues/${pr}/comments?per_page=100`]),
  ).flat();
  const existing = comments.find(
    (c) => c.user?.login === 'github-actions[bot]' && c.body?.startsWith(MARKER),
  );
  const payload = JSON.stringify({ body });
  if (existing) {
    gh(['api', '-X', 'PATCH', `repos/${repo}/issues/comments/${existing.id}`, '--input', '-'], payload);
  } else {
    gh(['api', '-X', 'POST', `repos/${repo}/issues/${pr}/comments`, '--input', '-'], payload);
  }
  process.stdout.write(`[proof] published ${shots.length} screenshots to ${branch} (${sha.slice(0, 7)})\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
