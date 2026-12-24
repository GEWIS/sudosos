import { describe, expect, it } from 'vitest';
import { layoutTally } from './tally.pure';

const strokes = (path: string) => path.split('M').length - 1;

describe('layoutTally', () => {
  it.each([1, 4, 5, 6, 153, 1200])('draws one stroke for each of %i purchases, and every fifth is a slash', (count) => {
    const { uprights, slashes } = layoutTally(count);
    expect(strokes(slashes)).toBe(Math.floor(count / 5));
    expect(strokes(uprights) + strokes(slashes)).toBe(count);
  });
});
