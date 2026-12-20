const srcFromTest = {
  target: './src',
  from: './test',
  message: 'src/ must not import from test/. Test seeders, fixtures and helpers do not ship in the '
    + 'production build. Move the shared code into src/, or put the script that needs test code in cli/.',
};

// Services must not depend on the HTTP layer (decision D6 in BACKEND_CONSISTENCY_PLAN.md).
// Request/response DTOs are still allowed.
const serviceToHttp = [{
  target: './src/service',
  from: './src/middleware',
  message: 'Services must not depend on HTTP middleware. Parse the request in the controller and pass plain values.',
}, {
  target: './src/service',
  from: './src/controller',
  except: ['./request', './response'],
  message: 'Services must not import controllers.',
}];

// Services that still parse `req` themselves. Remove a file once it is fixed; `pnpm ratchet` keeps this from growing.
const servicesParsingRequests = [
  'audit-service', 'container-service', 'inactive-administrative-cost-service', 'invoice-service',
  'payment-request-service', 'payout-request-service', 'product-service', 'seller-payout-service',
  'transaction-service', 'transfer-service', 'user-notification-preference-service', 'user-service',
  'vat-group-service', 'write-off-service',
].map((name) => `src/service/${name}.ts`);

module.exports = {
  root: true,
  env: {
    node: true,
    mocha: true,
  },
  overrides: [
    {
      files: ['package.json'],
      parser: 'jsonc-eslint-parser',
      plugins: ['github-commit-hash'],
      extends: [],
      rules: {
        'github-commit-hash/check-git-commit-hash': 'error',
      },
    },
    {
      files: ['*.ts'],
      parser: '@typescript-eslint/parser',
      parserOptions: {
        project: './tsconfig.json',
        tsconfigRootDir: __dirname,
        ecmaVersion: 2020,
        sourceType: 'module',
      },
      rules: {
        'no-console': process.env.NODE_ENV === 'production' ? 'error' : 'off',
        'no-debugger': process.env.NODE_ENV === 'production' ? 'error' : 'off',
        'linebreak-style': process.env.NODE_ENV === 'production' ? ['error', 'windows'] : ['off', 'windows'],
        '@typescript-eslint/no-empty-function': ['error', { allow: ['constructors'] }],
        '@typescript-eslint/no-unused-expressions': 'off',
        'chai-friendly/no-unused-expressions': 'error',
        '@typescript-eslint/no-floating-promises': 'error',
        '@typescript-eslint/await-thenable': 'warn',
        'header/header': [2, 'NOTICE'],
        'class-methods-use-this': 'off',
        'import/no-restricted-paths': ['error', {
          basePath: __dirname,
          zones: [srcFromTest, ...serviceToHttp],
        }],
        'no-restricted-syntax': ['error', {
          selector: 'ThrowStatement > CallExpression[callee.name=/Error$/]',
          message: 'Use `throw new ...Error(...)`.',
        }],
      },
      plugins: [
        'chai-friendly',
        'header',
        'import',
      ],
      extends: [
        'airbnb-typescript/base',
        'plugin:chai-expect/recommended',
      ],
    },
    {
      files: servicesParsingRequests,
      rules: {
        'import/no-restricted-paths': ['error', { basePath: __dirname, zones: [srcFromTest] }],
      },
    },
    {
      files: ['src/service/**/*.ts'],
      rules: {
        'no-restricted-imports': ['error', {
          paths: [{ name: 'express', message: 'Services must not depend on Express. Keep HTTP handling in controllers.' }],
        }],
      },
    },
  ],
};
