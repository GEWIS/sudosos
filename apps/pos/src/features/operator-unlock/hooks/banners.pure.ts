import type { BannerResponse } from '@sudosos/api';

export const TILL_BANNER_MEDIA_QUERY = '(min-width: 1280px) and (min-height: 950px)';

export function eligibleBanners(
  banners: readonly BannerResponse[],
  nowMs: number,
  failedIds?: ReadonlySet<number>,
): BannerResponse[] {
  return banners.filter((banner) => {
    if (!banner.active) return false;
    if (typeof banner.image !== 'string' || banner.image.trim().length === 0) return false;
    if (!Number.isFinite(banner.duration) || banner.duration <= 0) return false;
    if (failedIds?.has(banner.id)) return false;
    const startMs = Date.parse(banner.startDate);
    const endMs = Date.parse(banner.endDate);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return false;
    return startMs <= nowMs && nowMs <= endMs;
  });
}

export function pickBanner(
  banners: readonly BannerResponse[],
  step: number,
): BannerResponse | null {
  if (banners.length === 0) return null;
  const index = ((step % banners.length) + banners.length) % banners.length;
  return banners[index] ?? null;
}
