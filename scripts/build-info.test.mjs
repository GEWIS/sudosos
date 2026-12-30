import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { buildInfoPlugin, readBuildInfo } from './build-info.mjs';

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-info-test-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('reads the checked-out branch and commit, and no branch on a detached HEAD', () => {
  withTempDir((cwd) => {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
    );
    const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
    git('init', '--quiet', '--initial-branch=feat/build-info');
    git(
      '-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false',
      'commit', '--quiet', '--allow-empty', '--no-verify', '-m', 'initial',
    );
    const commit = git('rev-parse', 'HEAD').slice(0, 7);

    assert.deepEqual(readBuildInfo({ env: {}, cwd }), { version: '', branch: 'feat/build-info', commit });
    git('checkout', '--quiet', '--detach');
    assert.deepEqual(readBuildInfo({ env: {}, cwd }), { version: '', branch: '', commit });
  });
});

test('uses the image build arguments without a git checkout', () => {
  withTempDir((cwd) => {
    const env = {
      APP_VERSION: '20270101',
      GIT_COMMIT_BRANCH: 'main',
      GIT_COMMIT_SHA: '0123456789abcdef0123456789abcdef01234567',
    };
    assert.deepEqual(readBuildInfo({ env, cwd }), {
      version: '20270101',
      branch: 'main',
      commit: '0123456',
    });
    assert.deepEqual(readBuildInfo({ env: {}, cwd }), { version: '', branch: '', commit: '' });
  });
});

test('writes the version tag only for a release', () => {
  const names = (env) =>
    buildInfoPlugin({ env })
      .transformIndexHtml()
      .map((tag) => tag.attrs.name);
  const build = { GIT_COMMIT_BRANCH: 'main', GIT_COMMIT_SHA: '0123456' };
  assert.deepEqual(names(build), ['build-branch', 'build-commit']);
  assert.deepEqual(names({ ...build, APP_VERSION: '20270101' }), [
    'build-version',
    'build-branch',
    'build-commit',
  ]);
});
