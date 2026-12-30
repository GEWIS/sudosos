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

/**
 * Image builds have no `.git`, so they pass GIT_COMMIT_BRANCH and GIT_COMMIT_SHA instead.
 * Only a release passes APP_VERSION.
 */
export function readBuildInfo({ env = process.env, cwd = process.cwd() } = {}) {
  return {
    version: env.APP_VERSION || '',
    branch: env.GIT_COMMIT_BRANCH || git(['branch', '--show-current'], cwd),
    commit: (env.GIT_COMMIT_SHA || git(['rev-parse', 'HEAD'], cwd)).slice(0, 7),
  };
}

/** Writes the meta tags that `packages/ui/src/components/CopyrightNotice.tsx` reads. */
export function buildInfoPlugin(options) {
  return {
    name: 'sudosos-build-info',
    transformIndexHtml() {
      const { version, branch, commit } = readBuildInfo(options);
      const meta = (name, content) => ({ tag: 'meta', attrs: { name, content }, injectTo: 'head' });
      return [
        ...(version ? [meta('build-version', version)] : []),
        meta('build-branch', branch),
        meta('build-commit', commit),
      ];
    },
  };
}
