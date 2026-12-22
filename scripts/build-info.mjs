import { execFileSync } from 'node:child_process';

function git(args, cwd) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/** Image builds have no `.git`, so they pass GIT_COMMIT_BRANCH and GIT_COMMIT_SHA instead. */
export function readBuildInfo({ env = process.env, cwd = process.cwd() } = {}) {
  return {
    branch: env.GIT_COMMIT_BRANCH || git(['branch', '--show-current'], cwd),
    commit: (env.GIT_COMMIT_SHA || git(['rev-parse', 'HEAD'], cwd)).slice(0, 7),
  };
}

/** Writes the meta tags that `packages/ui/src/components/CopyrightNotice.tsx` reads. */
export function buildInfoPlugin() {
  return {
    name: 'sudosos-build-info',
    transformIndexHtml() {
      const { branch, commit } = readBuildInfo();
      return [
        { tag: 'meta', attrs: { name: 'build-branch', content: branch }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'build-commit', content: commit }, injectTo: 'head' },
      ];
    },
  };
}
