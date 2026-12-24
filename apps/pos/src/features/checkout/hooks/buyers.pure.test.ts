import { describe, expect, it } from 'vitest';
import { fullName, isRecent, recencyTier, saleAge } from './buyers.pure';

const now = new Date(2026, 11, 24, 21, 30).getTime();
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const DAY = 24 * 60;

describe('saleAge', () => {
  it.each([
    [0.5, 'now', 'nu'],
    [2.9, '2 min ago', '2 min. geleden'],
    [59, '59 min ago', '59 min. geleden'],
    [3 * 60, '3 hours ago', '3 uur geleden'],
    [DAY, 'yesterday', 'gisteren'],
    [3 * DAY, '3 days ago', '3 dagen geleden'],
    [8 * DAY, 'last week', 'vorige week'],
    [20 * DAY, '2 weeks ago', '2 weken geleden'],
    [70 * DAY, '2 months ago', '2 maanden geleden'],
    [800 * DAY, '2 years ago', '2 jaar geleden'],
  ])('%s minutes ago is "%s" and "%s"', (minutes, english, dutch) => {
    expect(saleAge(ago(minutes), now, 'en')).toBe(english);
    expect(saleAge(ago(minutes), now, 'nl')).toBe(dutch);
  });

  it('counts hours through midnight, and calls the evening before yesterday', () => {
    const night = new Date(2026, 11, 25, 1, 0).getTime();
    const noon = new Date(2026, 11, 25, 12, 0).getTime();
    expect(saleAge(ago(0), night, 'en')).toBe('3 hours ago');
    expect(saleAge(ago(0), noon, 'en')).toBe('yesterday');
  });

  it('calls a sale from a clock that runs ahead a sale of now', () => {
    expect(saleAge(ago(-3), now, 'en')).toBe('now');
  });
});

it('counts a sale of the last ten minutes as recent', () => {
  expect([ago(-1), ago(0), ago(9.9), ago(10)].map((each) => isRecent(each, now))).toEqual([
    true,
    true,
    true,
    false,
  ]);
});

describe('recencyTier', () => {
  it.each([
    [-1, 'hot'],
    [0, 'hot'],
    [9.9, 'hot'],
    [10, 'warm'],
    [59.9, 'warm'],
    [60, 'today'],
    [12 * 60, 'today'],
    [DAY, 'old'],
    [7 * DAY, 'old'],
  ])('classifies %s minutes ago as %s', (minutes, tier) => {
    expect(recencyTier(ago(minutes), now)).toBe(tier);
  });

  it('classifies a sale from before midnight as old once an hour has passed', () => {
    const night = new Date(2026, 11, 25, 0, 45).getTime();
    const evening = new Date(2026, 11, 24, 23, 30).toISOString();
    expect(recencyTier(evening, night)).toBe('old');
  });
});

it('names someone without a last name', () => {
  expect(fullName({ firstName: 'Borrel', lastName: '' })).toBe('Borrel');
  expect(fullName({ firstName: 'Elias', lastName: 'de Wit' })).toBe('Elias de Wit');
});
