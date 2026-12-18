#!/usr/bin/env node
/**
 * Runs `pnpm check` only when it is needed: for any agent, a git hook, or a person.
 *
 * - Only runs when the working tree changes a path that Apps CI checks (`CHECKED_PATHS`).
 * - Skips a working tree that already passed, so running it again without new edits costs nothing.
 * - On failure, exits 2 and prints the tail of the output to stderr. Agent hooks that block on
 *   exit 2 (such as a Claude Code `Stop` hook) send that output back to the agent to fix.
 * - Reads optional hook input as JSON on stdin. If `stop_hook_active` is true and nothing changed
 *   since the last failure, it exits 0, so an agent that cannot fix the check never loops.
 * - Skips when `pnpm install` has not completed (no `node_modules/.modules.yaml`) or
 *   `SUDOSOS_SKIP_CHECK_HOOK=1` is set.
 *
 * Usage: pnpm check:changed
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Mirrors the `changes` filter in `.github/workflows/apps-ci.yml`. */
export const CHECKED_PATHS = [
  /^apps\//,
  /^packages\//,
  /^e2e\//,
  /^specs\//,
  /^scripts\/.*\.mjs$/,
  /^backend\/cli\/scenario(\.ts|\/)/,
  /^backend\/tsconfig\.verify\.json$/,
  /^vitest\.config\.mts$/,
  /^tsconfig\.react\.json$/,
  /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/,
];

const OUTPUT_TAIL_LINES = 80;

/** Paths from `git status --porcelain=v1 -z`, with both sides of a rename. */
export function changedFiles(porcelain) {
  const entries = porcelain.split('\0').filter(Boolean);
  const files = [];
  for (let i = 0; i < entries.length; i += 1) {
    const status = entries[i].slice(0, 2);
    files.push(entries[i].slice(3));
    if (status.includes('R') || status.includes('C')) {
      i += 1;
      files.push(entries[i]);
    }
  }
  return files;
}

export function touchesCheckedPaths(files) {
  return files.some((file) => CHECKED_PATHS.some((pattern) => pattern.test(file)));
}

/**
 * What to do for this stop.
 * @returns {'skip' | 'cached-pass' | 'give-up' | 'run'}
 */
export function decide({ files, fingerprint, lastPass, lastFail, stopHookActive }) {
  if (!touchesCheckedPaths(files)) return 'skip';
  if (fingerprint === lastPass) return 'cached-pass';
  if (stopHookActive && fingerprint === lastFail) return 'give-up';
  return 'run';
}

export function tail(text, lines) {
  return text.trimEnd().split('\n').slice(-lines).join('\n');
}

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

function fingerprintOf(root, files) {
  const hash = createHash('sha256');
  hash.update(git(root, ['rev-parse', 'HEAD']));
  hash.update(git(root, ['diff', 'HEAD', '--binary']));
  for (const file of git(root, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean)) {
    hash.update(file);
    const full = path.join(root, file);
    if (fs.statSync(full, { throwIfNoEntry: false })?.isFile()) hash.update(fs.readFileSync(full));
  }
  hash.update(files.join('\0'));
  return hash.digest('hex');
}

function readState(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function main() {
  if (process.env.SUDOSOS_SKIP_CHECK_HOOK === '1') return 0;

  let input = {};
  if (!process.stdin.isTTY) {
    try {
      input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
    } catch {
      input = {};
    }
  }

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  if (!fs.existsSync(path.join(root, 'node_modules', '.modules.yaml'))) return 0;

  const files = changedFiles(git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']));
  if (!touchesCheckedPaths(files)) return 0;

  const stateFile = path.resolve(root, git(root, ['rev-parse', '--git-path', 'check-changed.json']).trim());
  const state = readState(stateFile);
  const fingerprint = fingerprintOf(root, files);
  const action = decide({
    files,
    fingerprint,
    lastPass: state.lastPass,
    lastFail: state.lastFail,
    stopHookActive: input.stop_hook_active === true,
  });
  if (action !== 'run') return 0;

  const result = spawnSync('pnpm', ['check'], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const passed = result.status === 0;
  fs.writeFileSync(
    stateFile,
    JSON.stringify(passed ? { lastPass: fingerprint } : { lastPass: state.lastPass, lastFail: fingerprint }),
  );
  if (passed) return 0;

  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}${result.error ? `\n${result.error.message}` : ''}`;
  process.stderr.write(
    `pnpm check failed on your changes. Fix the failures below, or explain why they cannot be fixed.\n\n${tail(output, OUTPUT_TAIL_LINES)}\n`,
  );
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
