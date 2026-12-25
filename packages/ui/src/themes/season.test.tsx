import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getSeasonChoice,
  seasonOn,
  setSeasonChoice,
  useApplySeason,
  useSeason,
} from './season';

function Probe() {
  useApplySeason();
  return <p>{useSeason() ?? 'no season'}</p>;
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});

afterEach(() => {
  delete document.documentElement.dataset.season;
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('seasonOn', () => {
  it.each([
    [new Date(2026, 10, 13, 23, 59), null],
    [new Date(2026, 10, 14), 'sinterklaas'],
    [new Date(2023, 10, 11), null],
    [new Date(2023, 10, 18), 'sinterklaas'],
    [new Date(2026, 11, 5, 23, 59), 'sinterklaas'],
    [new Date(2026, 11, 6), 'christmas'],
    [new Date(2026, 11, 30, 23, 59), 'christmas'],
    [new Date(2026, 11, 31), 'newyear'],
    [new Date(2027, 0, 1, 23, 59), 'newyear'],
    [new Date(2027, 0, 2), 'christmas'],
    [new Date(2027, 0, 6, 23, 59), 'christmas'],
    [new Date(2027, 0, 7), null],
    [new Date(2027, 1, 4, 23, 59), null],
    [new Date(2027, 1, 5), 'carnaval'],
    [new Date(2027, 1, 9, 23, 59), 'carnaval'],
    [new Date(2027, 1, 10), 'valentine'],
    [new Date(2026, 1, 12), 'valentine'],
    [new Date(2026, 1, 14), 'carnaval'],
    [new Date(2026, 1, 17), 'carnaval'],
    [new Date(2026, 1, 18), null],
    [new Date(2028, 1, 6), null],
    [new Date(2028, 1, 7), 'valentine'],
    [new Date(2028, 1, 25), 'carnaval'],
    [new Date(2028, 1, 29), 'carnaval'],
    [new Date(2028, 2, 1), null],
    [new Date(2038, 2, 9), 'carnaval'],
    [new Date(2038, 2, 10), null],
    [new Date(2027, 1, 14, 23, 59), 'valentine'],
    [new Date(2027, 1, 15), null],
    [new Date(2026, 2, 29, 23, 59), null],
    [new Date(2026, 2, 30), 'easter'],
    [new Date(2026, 3, 2, 23, 59), 'easter'],
    [new Date(2026, 3, 3), 'goodfriday'],
    [new Date(2026, 3, 3, 23, 59), 'goodfriday'],
    [new Date(2026, 3, 4), 'easter'],
    [new Date(2026, 3, 6, 23, 59), 'easter'],
    [new Date(2027, 2, 26), 'goodfriday'],
    [new Date(2028, 3, 14), 'goodfriday'],
    [new Date(2026, 3, 7), null],
    [new Date(2027, 2, 21, 23, 59), null],
    [new Date(2027, 2, 22), 'easter'],
    [new Date(2027, 2, 29, 23, 59), 'easter'],
    [new Date(2027, 2, 30), null],
    [new Date(2027, 3, 20, 23, 59), null],
    [new Date(2027, 3, 21), 'kingsday'],
    [new Date(2027, 3, 27, 23, 59), 'kingsday'],
    [new Date(2027, 3, 28), null],
    [new Date(2027, 4, 4), null],
    [new Date(2027, 4, 4, 23, 59), null],
    [new Date(2027, 4, 5), 'liberationday'],
    [new Date(2027, 4, 5, 23, 59), 'liberationday'],
    [new Date(2027, 4, 2, 23, 59), null],
    [new Date(2027, 4, 3), 'ascension'],
    [new Date(2027, 4, 6), 'ascension'],
    [new Date(2027, 4, 7, 23, 59), 'ascension'],
    [new Date(2027, 4, 8), null],
    [new Date(2026, 4, 10, 23, 59), null],
    [new Date(2026, 4, 11), 'ascension'],
    [new Date(2026, 4, 14), 'ascension'],
    [new Date(2026, 4, 15, 23, 59), 'ascension'],
    [new Date(2026, 4, 16), null],
    [new Date(2025, 3, 21), 'easter'],
    [new Date(2025, 3, 22), 'kingsday'],
    [new Date(2025, 3, 26, 23, 59), 'kingsday'],
    [new Date(2025, 3, 27), null],
    [new Date(2026, 9, 24, 23, 59), null],
    [new Date(2026, 9, 25), 'halloween'],
    [new Date(2026, 9, 31, 23, 59), 'halloween'],
    [new Date(2026, 10, 1), 'exams'],
    [new Date(2026, 10, 7, 23, 59), 'exams'],
    [new Date(2026, 10, 8), null],
    [new Date(2027, 0, 17, 23, 59), null],
    [new Date(2027, 0, 18), 'exams'],
    [new Date(2027, 0, 30, 23, 59), 'exams'],
    [new Date(2027, 0, 31), null],
    [new Date(2028, 3, 9), 'exams'],
    [new Date(2028, 3, 10), 'easter'],
    [new Date(2028, 3, 18), 'exams'],
    [new Date(2027, 2, 13, 23, 59), null],
    [new Date(2027, 2, 14), 'piday'],
    [new Date(2027, 2, 14, 23, 59), 'piday'],
    [new Date(2027, 2, 15), null],
    [new Date(2027, 5, 27, 23, 59), 'exams'],
    [new Date(2027, 5, 28), 'gewisbirthday'],
    [new Date(2027, 5, 28, 23, 59), 'gewisbirthday'],
    [new Date(2027, 5, 29), 'exams'],
    [new Date(2026, 5, 28), 'gewisbirthday'],
    [new Date(2027, 7, 22, 23, 59), null],
    [new Date(2027, 7, 23), 'introweek'],
    [new Date(2027, 7, 27, 23, 59), 'introweek'],
    [new Date(2027, 7, 28), null],
    [new Date(2028, 7, 21), 'introweek'],
    [new Date(2026, 6, 1), null],
  ])('on %s is %s', (date, season) => {
    expect(seasonOn(date)).toBe(season);
  });
});

it('shows no season on Remembrance Day in any year', () => {
  for (let year = 2026; year <= 2126; year += 1) {
    expect(seasonOn(new Date(year, 4, 4, 12))).toBeNull();
  }
});

describe('season choice', () => {
  it('follows the calendar until someone chooses, and again after an unknown stored value', async () => {
    vi.setSystemTime(new Date(2026, 11, 25));
    localStorage.setItem('sudosos_season', 'midsummer');
    const { container } = render(<Probe />);
    await act(async () => {});
    expect(container.textContent).toBe('christmas');

    await act(async () => setSeasonChoice('off'));
    expect(container.textContent).toBe('no season');
    expect(document.documentElement.dataset.season).toBeUndefined();
  });

  it('shows a chosen season outside its dates', async () => {
    vi.setSystemTime(new Date(2026, 6, 1));
    const { container } = render(<Probe />);
    expect(container.textContent).toBe('no season');
    await act(async () => setSeasonChoice('christmas'));
    expect(container.textContent).toBe('christmas');
  });

  it('ends the season at midnight on a screen that stays on', async () => {
    vi.setSystemTime(new Date(2027, 0, 6, 23, 59, 30));
    const { container } = render(<Probe />);
    await act(async () => {});
    expect(container.textContent).toBe('christmas');
    await act(async () => vi.advanceTimersByTimeAsync(31_000));
    expect(container.textContent).toBe('no season');
  });

  it('defaults to off in a build with VITE_SEASONAL_THEME=off, but keeps a saved choice', () => {
    vi.stubEnv('VITE_SEASONAL_THEME', 'off');
    expect(getSeasonChoice()).toBe('off');
    setSeasonChoice('christmas');
    expect(getSeasonChoice()).toBe('christmas');
  });
});
