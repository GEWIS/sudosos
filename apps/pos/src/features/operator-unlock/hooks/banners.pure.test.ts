import type { BannerResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { eligibleBanners, pickBanner } from './banners.pure';

const NOW = Date.parse('2026-12-24T12:00:00.000Z');

function banner(overrides: Partial<BannerResponse> = {}): BannerResponse {
  return {
    id: 1,
    name: 'Winter borrel',
    duration: 10,
    active: true,
    startDate: '2026-12-24T00:00:00.000Z',
    endDate: '2026-12-25T00:00:00.000Z',
    image: 'winter.png',
    ...overrides,
  } as BannerResponse;
}

describe('eligibleBanners', () => {
  it('keeps active banners inside inclusive start/end bounds with image and positive duration', () => {
    const startBoundary = banner({ id: 1, startDate: '2026-12-24T12:00:00.000Z' });
    const endBoundary = banner({ id: 2, endDate: '2026-12-24T12:00:00.000Z' });
    const inactive = banner({ id: 3, active: false });
    const future = banner({ id: 4, startDate: '2026-12-24T12:00:00.001Z' });
    const expired = banner({ id: 5, endDate: '2026-12-24T11:59:59.999Z' });
    const noImage = banner({ id: 6, image: undefined });
    const blankImage = banner({ id: 7, image: '   ' });
    const zeroDuration = banner({ id: 8, duration: 0 });
    const badDate = banner({ id: 9, startDate: 'not-a-date' });

    const result = eligibleBanners(
      [startBoundary, endBoundary, inactive, future, expired, noImage, blankImage, zeroDuration, badDate],
      NOW,
    );
    expect(result.map((entry) => entry.id)).toEqual([1, 2]);
  });

  it('drops banners whose image already failed to load', () => {
    const result = eligibleBanners([banner({ id: 1 }), banner({ id: 2 })], NOW, new Set([1]));
    expect(result.map((entry) => entry.id)).toEqual([2]);
  });
});

describe('pickBanner', () => {
  it('wraps around cleanly and returns null when empty', () => {
    expect(pickBanner([], 0)).toBeNull();
    const list = [banner({ id: 10 }), banner({ id: 20 })];
    expect(pickBanner(list, 0)?.id).toBe(10);
    expect(pickBanner(list, 1)?.id).toBe(20);
    expect(pickBanner(list, 2)?.id).toBe(10);
    expect(pickBanner([banner({ id: 10 })], 5)?.id).toBe(10);
  });
});
