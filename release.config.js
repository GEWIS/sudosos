import { releaseConfig } from '@gewis/release-config';

// The v2 apps have calendar versions, so their commits don't count for this version.
const APP_SCOPES = ['auth', 'backoffice', 'e2e', 'i18n', 'ledger', 'pos', 'ui', 'wallet'];

const ANALYZER = '@semantic-release/commit-analyzer';

/**
 * @type {import('semantic-release').GlobalConfig}
 */
export default {
  branches: ['main'],
  ...releaseConfig,
  plugins: releaseConfig.plugins.map((plugin) =>
    plugin === ANALYZER
      ? [ANALYZER, { releaseRules: APP_SCOPES.map((scope) => ({ scope, release: false })) }]
      : plugin,
  ),
};
