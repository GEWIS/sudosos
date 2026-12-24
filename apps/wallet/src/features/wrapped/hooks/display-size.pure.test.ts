import { formatMoney } from '@sudosos/ui';
import { describe, expect, it } from 'vitest';
import { displayFontSize } from './display-size.pure';

const widthLimit = (size: string) => Number(/, ([\d.]+)cqi/.exec(size)?.[1]);

describe('displayFontSize', () => {
  it('sizes by the longest word, because only words wrap', () => {
    expect(displayFontSize('Monster Sjaars', 20)).toBe(displayFontSize('Monster', 20));
    expect(widthLimit(displayFontSize('Donderdag', 20))).toBeLessThan(widthLimit(displayFontSize('Friday', 20)));
  });

  it('counts a Dutch amount as one word, so the euro sign stays with it and the cents do not wrap', () => {
    const amount = formatMoney(33000, 'nl');
    expect(amount).toHaveLength(8);
    expect(widthLimit(displayFontSize(amount, 20))).toBe(widthLimit(displayFontSize('x'.repeat(8), 20)));
  });
});
