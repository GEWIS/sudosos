import { describe, expect, it } from 'vitest';
import { EURO_SYMBOL, formatMoney, formatMoneyParts } from './money.pure';

describe('money formatting (integer cents)', () => {
  it('formats standard nl-NL EUR values without float drift', () => {
    expect(formatMoney(500)).toBe(`${EURO_SYMBOL}\u00A05,00`);
    expect(formatMoney(0)).toBe(`${EURO_SYMBOL}\u00A00,00`);
    expect(formatMoney(1)).toBe(`${EURO_SYMBOL}\u00A00,01`);
    expect(formatMoney(1999)).toBe(`${EURO_SYMBOL}\u00A019,99`);
    expect(formatMoney(123456)).toBe(`${EURO_SYMBOL}\u00A01.234,56`);
  });

  it('formats negative values and avoids -0 edge cases', () => {
    expect(formatMoney(-500)).toBe(`-${EURO_SYMBOL}\u00A05,00`);
    expect(formatMoney(-1)).toBe(`-${EURO_SYMBOL}\u00A00,01`);
    expect(formatMoney(-0)).toBe(`${EURO_SYMBOL}\u00A00,00`);
  });

  it('supports en-US locale formatting', () => {
    expect(formatMoney(500, 'en-US')).toBe(`${EURO_SYMBOL}5.00`);
    expect(formatMoney(123456, 'en-US')).toBe(`${EURO_SYMBOL}1,234.56`);
    expect(formatMoney(-1250, 'en-US')).toBe(`-${EURO_SYMBOL}12.50`);
  });

  it('supports explicit plus sign for positive deltas only', () => {
    expect(formatMoney(250, 'nl-NL', { showPlusSign: true })).toBe(`+${EURO_SYMBOL}\u00A02,50`);
    expect(formatMoney(-250, 'nl-NL', { showPlusSign: true })).toBe(`-${EURO_SYMBOL}\u00A02,50`);
    expect(formatMoney(0, 'nl-NL', { showPlusSign: true })).toBe(`${EURO_SYMBOL}\u00A00,00`);
  });

  it('preserves exact cents on large integer amounts', () => {
    const parts = formatMoneyParts(99999999999, 'nl-NL');
    expect(parts.integer).toBe('999.999.999');
    expect(parts.decimal).toBe(',');
    expect(parts.fraction).toBe('99');
    expect(parts.amount).toBe('999.999.999,99');
  });

  it('falls back cleanly on non-finite and sub-cent fractional inputs', () => {
    expect(formatMoney(Number.NaN)).toBe(`${EURO_SYMBOL}\u00A00,00`);
    expect(formatMoney(Number.POSITIVE_INFINITY)).toBe(`${EURO_SYMBOL}\u00A00,00`);
    expect(formatMoney(Number.NEGATIVE_INFINITY)).toBe(`${EURO_SYMBOL}\u00A00,00`);
    expect(formatMoneyParts(-0.5).sign).toBe('');
    expect(formatMoneyParts(0.5, 'nl-NL', { showPlusSign: true }).sign).toBe('');
    expect(formatMoneyParts(Number.NEGATIVE_INFINITY).sign).toBe('');
  });
});
