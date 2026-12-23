import { defineConfig } from 'eslint/config';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import * as tsParser from '@typescript-eslint/parser';
import stylistic from '@stylistic/eslint-plugin';
import importPlugin from 'eslint-plugin-import';
import chaiExpect from 'eslint-plugin-chai-expect';
import chaiFriendly from 'eslint-plugin-chai-friendly';
import headerPlugin from 'eslint-plugin-header';
import jsdoc from 'eslint-plugin-jsdoc';
import githubCommitHash from 'eslint-plugin-github-commit-hash';
import * as jsoncParser from 'jsonc-eslint-parser';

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

// Comment rules (see docs/content/comment-writing.md). Swagger blocks need types and use `@return`, so the
// rules skip every block with one of these tags. Autofixing those blocks would change the API spec.
const ordinaryBlock = 'JsdocBlock:not(:has(JsdocTag[tag=/^(operationId|typedef)$/]))';
const ordinaryBlocks = { contexts: [{ context: 'any', comment: ordinaryBlock }] };

// ESLint 9 rejects options for a rule without meta.schema.
headerPlugin.rules.header.meta.schema = false;

export default defineConfig([
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
  },
  {
    files: ['package.json'],
    languageOptions: {
      parser: jsoncParser,
    },
    plugins: {
      'github-commit-hash': githubCommitHash,
    },
    rules: {
      'github-commit-hash/check-git-commit-hash': 'error',
    },
  },
  {
    files: ['**/*.ts'],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 2020,
      sourceType: 'module',
      parserOptions: {
        project: './tsconfig.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
      '@stylistic': stylistic,
      'chai-expect': chaiExpect,
      'chai-friendly': chaiFriendly,
      header: headerPlugin,
      import: importPlugin,
    },
    settings: {
      'import/parsers': {
        '@typescript-eslint/parser': ['.ts', '.tsx', '.d.ts'],
      },
      'import/resolver': {
        node: {
          extensions: ['.mjs', '.js', '.json', '.ts', '.d.ts'],
        },
      },
      'import/extensions': ['.js', '.mjs', '.jsx', '.ts', '.tsx', '.d.ts'],
      'import/external-module-folders': ['node_modules', 'node_modules/@types'],
    },
    rules: {
      // Environment-dependent rules.
      'no-console': process.env.NODE_ENV === 'production' ? 'error' : 'off',
      'no-debugger': process.env.NODE_ENV === 'production' ? 'error' : 'off',
      '@stylistic/linebreak-style': process.env.NODE_ENV === 'production' ? ['error', 'windows'] : ['off', 'windows'],

      // Core rules.
      'class-methods-use-this': 'off',
      'no-loss-of-precision': 'error',
      'no-restricted-syntax': ['error', {
        selector: 'ThrowStatement > CallExpression[callee.name=/Error$/]',
        message: 'Use `throw new ...Error(...)`.',
      }],

      // Chai rules.
      'chai-friendly/no-unused-expressions': 'error',
      'chai-expect/no-inner-compare': 'error',
      'chai-expect/no-inner-literal': 'error',
      'chai-expect/missing-assertion': 'error',
      'chai-expect/terminating-properties': 'error',

      // Header rule.
      'header/header': ['error', 'NOTICE'],

      // Import rules.
      'import/extensions': ['error', 'ignorePackages', {
        js: 'never',
        mjs: 'never',
        jsx: 'never',
        ts: 'never',
        tsx: 'never',
      }],
      'import/no-extraneous-dependencies': ['error', {
        devDependencies: [
          'test/**',
          'tests/**',
          'spec/**',
          '**/__tests__/**',
          '**/__mocks__/**',
          'test.{js,jsx}',
          'test.{ts,tsx}',
          'test-*.{js,jsx}',
          'test-*.{ts,tsx}',
          '**/*{.,_}{test,spec}.{js,jsx}',
          '**/*{.,_}{test,spec}.{ts,tsx}',
          '**/jest.config.js',
          '**/jest.config.ts',
          '**/jest.setup.js',
          '**/jest.setup.ts',
          '**/vue.config.js',
          '**/vue.config.ts',
          '**/webpack.config.js',
          '**/webpack.config.ts',
          '**/webpack.config.*.js',
          '**/webpack.config.*.ts',
          '**/rollup.config.js',
          '**/rollup.config.ts',
          '**/rollup.config.*.js',
          '**/rollup.config.*.ts',
          '**/gulpfile.js',
          '**/gulpfile.ts',
          '**/gulpfile.*.js',
          '**/gulpfile.*.ts',
          '**/Gruntfile{,.js}',
          '**/Gruntfile{,.ts}',
          '**/protractor.conf.js',
          '**/protractor.conf.ts',
          '**/protractor.conf.*.js',
          '**/protractor.conf.*.ts',
          '**/karma.conf.js',
          '**/karma.conf.ts',
          '**/.eslintrc.js',
          '**/.eslintrc.ts',
        ],
      }],
      'import/no-restricted-paths': ['error', {
        basePath: import.meta.dirname,
        zones: [srcFromTest, ...serviceToHttp],
      }],

      // TypeScript rules.
      '@typescript-eslint/no-empty-function': ['error', { allow: ['constructors'] }],
      '@typescript-eslint/no-floating-promises': ['error', { checkThenables: true }],
      '@typescript-eslint/await-thenable': ['warn', { allowMixedPromiseArrays: true }],
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-expect-error': 'allow-with-description', 'ts-ignore': true }],
      '@typescript-eslint/naming-convention': ['error', {
        selector: 'variable',
        format: ['camelCase', 'PascalCase', 'UPPER_CASE'],
      }, {
        selector: 'function',
        format: ['camelCase', 'PascalCase'],
      }, {
        selector: 'typeLike',
        format: ['PascalCase'],
      }],
      '@typescript-eslint/default-param-last': 'error',
      '@typescript-eslint/dot-notation': ['error', {
        allowKeywords: true,
        allowPattern: '',
        allowPrivateClassPropertyAccess: false,
        allowProtectedClassPropertyAccess: false,
        allowIndexSignaturePropertyAccess: false,
      }],
      '@typescript-eslint/no-array-constructor': 'error',
      '@typescript-eslint/no-dupe-class-members': 'error',
      '@typescript-eslint/no-implied-eval': 'error',
      '@typescript-eslint/no-loop-func': 'error',
      '@typescript-eslint/no-redeclare': 'error',
      '@typescript-eslint/no-shadow': ['error', { hoist: 'functions' }],
      '@typescript-eslint/only-throw-error': ['error', {
        allowThrowingAny: true,
        allowThrowingUnknown: true,
      }],
      '@typescript-eslint/no-unused-vars': ['error', {
        vars: 'all',
        args: 'after-used',
        ignoreRestSiblings: true,
        caughtErrors: 'none',
      }],
      '@typescript-eslint/no-use-before-define': ['error', {
        functions: true,
        classes: true,
        variables: true,
      }],
      '@typescript-eslint/no-useless-constructor': 'error',
      '@typescript-eslint/return-await': ['error', 'in-try-catch'],

      // Formatting rules moved from @typescript-eslint.
      '@stylistic/brace-style': ['error', '1tbs', { allowSingleLine: true }],
      '@stylistic/comma-dangle': ['error', {
        arrays: 'always-multiline',
        objects: 'always-multiline',
        imports: 'always-multiline',
        exports: 'always-multiline',
        functions: 'always-multiline',
        enums: 'always-multiline',
        generics: 'always-multiline',
        tuples: 'always-multiline',
      }],
      '@stylistic/comma-spacing': ['error', { before: false, after: true }],
      '@stylistic/function-call-spacing': ['error', 'never'],
      '@stylistic/indent': ['error', 2, {
        SwitchCase: 1,
        VariableDeclarator: 1,
        outerIIFEBody: 1,
        FunctionDeclaration: { parameters: 1, body: 1 },
        FunctionExpression: { parameters: 1, body: 1 },
        CallExpression: { arguments: 1 },
        ArrayExpression: 1,
        ObjectExpression: 1,
        ImportDeclaration: 1,
        flatTernaryExpressions: false,
        ignoredNodes: [
          'JSXElement',
          'JSXElement > *',
          'JSXAttribute',
          'JSXIdentifier',
          'JSXNamespacedName',
          'JSXMemberExpression',
          'JSXSpreadAttribute',
          'JSXExpressionContainer',
          'JSXOpeningElement',
          'JSXClosingElement',
          'JSXFragment',
          'JSXOpeningFragment',
          'JSXClosingFragment',
          'JSXText',
          'JSXEmptyExpression',
          'JSXSpreadChild',
        ],
        ignoreComments: false,
        offsetTernaryExpressions: false,
      }],
      '@stylistic/keyword-spacing': ['error', {
        before: true,
        after: true,
        overrides: {
          return: { after: true },
          throw: { after: true },
          case: { after: true },
        },
      }],
      '@stylistic/lines-between-class-members': ['error', 'always', {
        exceptAfterSingleLine: false,
        exceptAfterOverload: true,
      }],
      '@stylistic/no-extra-semi': 'error',
      '@stylistic/space-before-blocks': 'error',
      '@stylistic/quotes': ['error', 'single', { avoidEscape: true }],
      '@stylistic/semi': ['error', 'always'],
      '@stylistic/space-before-function-paren': ['error', {
        anonymous: 'always',
        named: 'never',
        asyncArrow: 'always',
      }],
      '@stylistic/space-infix-ops': 'error',
      '@stylistic/object-curly-spacing': ['error', 'always'],
    },
  },
  {
    files: ['src/**/*.ts', 'test/**/*.ts'],
    plugins: { jsdoc },
    settings: { jsdoc: { mode: 'typescript' } },
    rules: {
      'jsdoc/check-alignment': 'error',
      'jsdoc/no-types': ['error', ordinaryBlocks],
      'jsdoc/require-param-description': ['error', ordinaryBlocks],
      'jsdoc/require-returns-description': ['error', ordinaryBlocks],
      'jsdoc/check-param-names': ['error', { checkDestructured: false, disableMissingParamChecks: true }],
      'jsdoc/no-restricted-syntax': ['error', {
        contexts: [{
          context: 'any',
          comment: `${ordinaryBlock}:has(JsdocTag[tag="return"])`,
          message: 'Use `@returns`.',
        }, {
          context: 'any',
          comment: `${ordinaryBlock}:has(JsdocTag[tag="inheritdoc"])`,
          message: 'Use `@inheritDoc`.',
        }, {
          context: 'any',
          comment: `${ordinaryBlock}:has(JsdocTag[tag="param"][description=/^[^-\\s]/])`,
          message: 'Write `@param name - Description`, with a hyphen.',
        }],
      }],
    },
  },
  {
    // This rule cannot skip single blocks, so it leaves out the files that contain Swagger blocks.
    files: ['src/**/*.ts', 'test/**/*.ts'],
    ignores: [
      'src/**/controller/**', 'src/entity/**', 'src/helpers/pagination.ts',
      'test/unit/entity/transformer/test-model.ts',
    ],
    rules: {
      'jsdoc/informative-docs': 'error',
    },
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
]);
