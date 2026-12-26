import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import { sudososPlugin } from './plugin.js';

const QUARANTINE_PATTERNS = [
  {
    group: ['**/frontend/**', '../frontend/**', '../../frontend/**', '../../../frontend/**'],
    message:
      'Legacy frontend/ is quarantined. Author code from backend docs, OpenAPI, and @sudosos/* packages instead.',
  },
  {
    group: [
      'vue',
      'vue-*',
      'openvue',
      'openvue/*',
      '@openvue/*',
      '@sudosos/sudosos-frontend-common',
      '@sudosos/themes',
    ],
    message:
      'Legacy Vue/OpenVue packages are quarantined. Use React 19 and @sudosos/ui primitives instead.',
  },
];

const FORBIDDEN_STORE_PATHS = [
  {
    name: 'pinia',
    message:
      'Store libraries are forbidden. Use TanStack Query hooks in @sudosos/api for server state and narrow React Context hooks for client state.',
  },
  {
    name: 'redux',
    message:
      'Store libraries are forbidden. Use TanStack Query hooks in @sudosos/api for server state and narrow React Context hooks for client state.',
  },
  {
    name: '@reduxjs/toolkit',
    message:
      'Store libraries are forbidden. Use TanStack Query hooks in @sudosos/api for server state and narrow React Context hooks for client state.',
  },
  {
    name: 'zustand',
    message:
      'Store libraries are forbidden. Use TanStack Query hooks in @sudosos/api for server state and narrow React Context hooks for client state.',
  },
  {
    name: 'jotai',
    message:
      'Store libraries are forbidden. Use TanStack Query hooks in @sudosos/api for server state and narrow React Context hooks for client state.',
  },
  {
    name: 'mobx',
    message:
      'Store libraries are forbidden. Use TanStack Query hooks in @sudosos/api for server state and narrow React Context hooks for client state.',
  },
];

export function createSudososConfig(options) {
  const { layer } = options;
  const isAppLike = layer === 'app' || layer === 'auth';
  const isApp = layer === 'app';

  const restrictedPaths = [...FORBIDDEN_STORE_PATHS];
  const restrictedPatterns = [...QUARANTINE_PATTERNS];

  if (isAppLike) {
    restrictedPaths.push(
      {
        name: 'axios',
        message: 'Do not use axios in UI code. Use typed domain hooks from @sudosos/api.',
      },
      {
        name: 'socket.io-client',
        message:
          'Do not open sockets in UI code. Use LiveProvider and useLiveRoom from @sudosos/api.',
      },
      {
        name: '@gewis/sudosos-client',
        message:
          'Do not import @gewis/sudosos-client directly in UI code. Use typed domain hooks and types from @sudosos/api.',
      },
      {
        name: '@tanstack/react-query',
        importNames: ['useQuery', 'useMutation', 'useInfiniteQuery', 'useSuspenseQuery'],
        message:
          'Do not call raw TanStack Query hooks in app code. Add a typed domain hook in packages/api/src/domains/ so query keys, staleTime, and invalidation stay centralized.',
      },
      {
        name: 'radix-ui',
        message:
          'Do not import radix-ui directly in app code. Use or add a Storybook-tested primitive in @sudosos/ui.',
      },
    );
    restrictedPatterns.push({
      group: ['@radix-ui/*'],
      message:
        'Do not import @radix-ui/* directly in app code. Use or add a Storybook-tested primitive in @sudosos/ui.',
    });
  }

  if (isAppLike) {
    restrictedPaths.push({
      name: 'react',
      importNames: ['useEffect', 'useLayoutEffect'],
      message:
        'Do not call useEffect in app or @sudosos/auth UI code. Derive state during render, handle side effects in event handlers, route loaders, or TanStack Query callbacks, or wrap browser/hardware subscriptions inside @sudosos/api or @sudosos/ui.',
    });
  }

  const restrictedSyntax = [
    {
      selector:
        "CallExpression[callee.type='MemberExpression'][callee.property.name='reload'][callee.object.name='location']",
      message:
        'Do not call location.reload() to refresh stale state. Invalidate the affected TanStack Query keys in @sudosos/api instead.',
    },
    {
      selector:
        "CallExpression[callee.type='MemberExpression'][callee.property.name='reload'][callee.object.type='MemberExpression'][callee.object.property.name='location']",
      message:
        'Do not call window.location.reload() to refresh stale state. Invalidate the affected TanStack Query keys in @sudosos/api instead.',
    },
  ];

  if (isAppLike) {
    restrictedSyntax.push(
      {
        selector: "CallExpression[callee.type='Identifier'][callee.name='fetch']",
        message:
          'Do not call fetch() directly in UI code. Add an endpoint wrapper and domain hook in @sudosos/api instead.',
      },
      {
        selector:
          "CallExpression[callee.type='MemberExpression'][callee.object.name='React'][callee.property.name=/^use(Layout)?Effect$/]",
        message:
          'Do not call React.useEffect in app or @sudosos/auth UI code. Derive state during render or wrap subscriptions in @sudosos/api or @sudosos/ui.',
      },
      {
        selector: "CallExpression[callee.type='Identifier'][callee.name=/^set(Timeout|Interval)$/]",
        message:
          'Do not call raw setTimeout/setInterval in app or @sudosos/auth UI code. Derive state synchronously or use a vetted timer hook from @sudosos/ui.',
      },
      {
        selector:
          "CallExpression[callee.type='MemberExpression'][callee.object.name='window'][callee.property.name=/^set(Timeout|Interval)$/]",
        message:
          'Do not call window.setTimeout/setInterval in app or @sudosos/auth UI code. Derive state synchronously or use a vetted timer hook from @sudosos/ui.',
      },
    );
  }

  return tseslint.config(
    {
      ignores: ['dist/**', 'storybook-static/**', 'coverage/**', 'node_modules/**'],
    },
    ...tseslint.configs.recommended,
    eslintComments.recommended,
    {
      files: ['**/*.{ts,tsx,js,jsx,mjs}'],
      plugins: {
        'react-hooks': reactHooks,
        'jsx-a11y': jsxA11y,
        sudosos: sudososPlugin,
      },
      rules: {
        ...reactHooks.configs.recommended.rules,
        ...jsxA11y.flatConfigs.recommended.rules,
        '@eslint-community/eslint-comments/require-description': ['error', { ignore: [] }],
        '@eslint-community/eslint-comments/no-restricted-disable': ['error', 'sudosos/no-comments'],
        '@typescript-eslint/no-explicit-any': 'error',
        '@typescript-eslint/ban-ts-comment': [
          'error',
          {
            'ts-ignore': true,
            'ts-nocheck': true,
            'ts-expect-error': 'allow-with-description',
            minimumDescriptionLength: 10,
          },
        ],
        '@typescript-eslint/no-unused-vars': [
          'error',
          { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
        ],
        'no-restricted-imports': [
          'error',
          {
            paths: restrictedPaths,
            patterns: restrictedPatterns,
          },
        ],
        'no-restricted-syntax': ['error', ...restrictedSyntax],
        'sudosos/no-comments': 'error',
        'sudosos/hook-filename-convention': 'error',
        ...(isAppLike
          ? {
              'sudosos/no-raw-hex-colors': 'error',
              'sudosos/no-module-mutable-state': 'error',
            }
          : {}),
        ...(isApp
          ? {
              'sudosos/no-cross-feature-imports': 'error',
              'sudosos/no-raw-page-main': 'error',
            }
          : {}),
        ...(layer === 'auth'
          ? {
              'sudosos/no-css-in-features': 'error',
            }
          : {}),
      },
    },
    ...(isApp
      ? [
          {
            files: ['**/src/features/**/*.{ts,tsx}'],
            rules: {
              'sudosos/no-css-in-features': 'error',
            },
          },
        ]
      : []),
  );
}
