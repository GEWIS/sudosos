import { createSudososConfig } from '@sudosos/eslint-config';

export default [
  ...createSudososConfig({ layer: 'app' }),
  {
    files: ['offline/**/*.js'],
    rules: { 'no-restricted-syntax': 'off', 'sudosos/no-module-mutable-state': 'off' },
  },
];
