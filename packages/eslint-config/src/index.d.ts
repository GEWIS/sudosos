import type { Linter } from 'eslint';

export interface SudososEslintOptions {
  layer: 'app' | 'auth' | 'ui' | 'api' | 'lib';
}

export function createSudososConfig(options: SudososEslintOptions): Linter.Config[];
