import { createSudososConfig } from '@sudosos/eslint-config';

export default [
  { ignores: ['src/generated/**'] },
  ...createSudososConfig({ layer: 'api' }),
];
