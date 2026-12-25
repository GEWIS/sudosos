import { bannerImageUrl, usePublicBanners, type BannerResponse } from '@sudosos/api';
import { useMediaQuery, useRotationTimer } from '@sudosos/ui';
import { useState } from 'react';
import { eligibleBanners, pickBanner, TILL_BANNER_MEDIA_QUERY } from '../hooks/banners.pure';

export interface BannerStripProps {
  banners: readonly BannerResponse[];
  nowMs?: number;
  resolveImageUrl?: (image: string | null | undefined) => string | null;
}

export function BannerStrip({
  banners,
  nowMs,
  resolveImageUrl = bannerImageUrl,
}: BannerStripProps) {
  const [clock, setClock] = useState(() => ({ step: 0, nowMs: Date.now() }));
  const [failedIds, setFailedIds] = useState<ReadonlySet<number>>(() => new Set());
  const effectiveNow = nowMs !== undefined ? Math.max(nowMs, clock.nowMs) : clock.nowMs;
  const eligible = eligibleBanners(banners, nowMs ?? effectiveNow, failedIds);
  const current = pickBanner(eligible, clock.step);

  useRotationTimer(
    eligible.length > 1 && current !== null ? current.duration * 1000 : null,
    () => setClock((previous) => ({ step: previous.step + 1, nowMs: Date.now() })),
    `${current?.id ?? 'none'}:${clock.step}`,
  );

  if (current === null) return null;
  const src = resolveImageUrl(current.image);
  if (src === null) return null;

  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[155px] overflow-hidden rounded-b-lg border-t border-border/50"
      data-testid="banner-strip"
      data-till-banner=""
    >
      <img
        alt={current.name}
        className="size-full object-cover"
        onError={() =>
          setFailedIds((previous) => {
            if (previous.has(current.id)) return previous;
            const next = new Set(previous);
            next.add(current.id);
            return next;
          })
        }
        src={src}
      />
    </div>
  );
}

export function LockedBannerStrip() {
  const show = useMediaQuery(TILL_BANNER_MEDIA_QUERY);
  const { data } = usePublicBanners(show);
  if (!show || !data || data.length === 0) return null;
  return <BannerStrip banners={data} />;
}
