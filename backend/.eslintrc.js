const srcFromTest = {
  target: './src',
  from: './test',
  message: 'src/ must not import from test/. Test seeders, fixtures and helpers do not ship in the '
    + 'production build. Move the shared code into src/, or put the script that needs test code in cli/.',
};

// Services must not depend on the HTTP layer (see 'Services and layers' in docs/decisions.md).
// Only the request/response DTO types are allowed, because services own the `as<Entity>Response` mappers.
// Keep in sync with `isHttpLayerImport` in cli/metric-ratchet.ts.
const serviceToHttp = [{
  target: './src/service',
  from: './src/middleware',
  message: 'Services must not depend on HTTP middleware. Parse the request in the controller and pass plain values.',
}, {
  target: './src/service',
  from: './src/controller',
  except: ['./request', './response'],
  message: 'Services must not import controllers.',
}, {
  target: './src/service',
  from: './src/gewis/controller',
  message: 'Services must not import controllers.',
}, {
  target: './src/service',
  from: ['./src/controller/request/filters', './src/controller/request/validators'],
  message: 'Services must not parse or validate requests. Do it in the controller and pass plain values.',
}, {
  target: './src/service',
  from: ['./src/controller/response/error-response.ts', './src/controller/response/validation-response.ts'],
  message: 'Services must not send HTTP errors. Throw an error from src/errors and map it in the controller.',
}];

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
        // A Zod schema and its inferred type share a name. The compiler reports real redeclarations.
        '@typescript-eslint/no-redeclare': 'off',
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
      files: ['src/service/**/*.ts'],
      rules: {
        'no-restricted-imports': ['error', {
          paths: [
            { name: 'express', message: 'Services must not depend on Express. Keep HTTP handling in controllers.' },
            { name: 'express-fileupload', message: 'Services must not depend on Express. Use `FileUpload` from src/files/storage.' },
          ],
        }],
      },
    },
  ],
};
