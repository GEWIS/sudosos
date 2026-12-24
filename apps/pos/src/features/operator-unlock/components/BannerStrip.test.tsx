// @vitest-environment happy-dom
import type { BannerResponse } from '@sudosos/api';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BannerStrip, LockedBannerStrip } from './BannerStrip';

const hooks = vi.hoisted(() => ({
  publicBanners: vi.fn<(enabled: boolean) => { data: BannerResponse[] | undefined }>(),
}));

vi.mock('@sudosos/api', async (original) => ({
  ...(await original<typeof import('@sudosos/api')>()),
  usePublicBanners: (enabled: boolean) => hooks.publicBanners(enabled),
}));

const NOW = new Date('2026-12-24T12:00:00.000Z');

function makeBanner(overrides: Partial<BannerResponse>): BannerResponse {
  return {
    id: 1,
    name: 'First banner',
    duration: 5,
    active: true,
    startDate: '2026-12-24T00:00:00.000Z',
    endDate: '2026-12-25T00:00:00.000Z',
    image: 'first.png',
    ...overrides,
  } as BannerResponse;
}

describe('BannerStrip', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('rotates eligible banners by duration seconds and wraps back to the first', () => {
    const first = makeBanner({ id: 1, name: 'First', duration: 5, image: 'first.png' });
    const second = makeBanner({ id: 2, name: 'Second', duration: 8, image: 'second.png' });
    const inactive = makeBanner({ id: 3, name: 'Off', active: false, image: 'off.png' });
    const noImage = makeBanner({ id: 4, name: 'No image', image: undefined });

    act(() => {
      root.render(<BannerStrip banners={[first, inactive, second, noImage]} />);
    });

    const img = () => host.querySelector('img') as HTMLImageElement | null;
    expect(img()?.alt).toBe('First');
    expect(img()?.getAttribute('src')).toBe('/static/banners/first.png');

    act(() => vi.advanceTimersByTime(4999));
    expect(img()?.alt).toBe('First');

    act(() => vi.advanceTimersByTime(1));
    expect(img()?.alt).toBe('Second');
    expect(img()?.getAttribute('src')).toBe('/static/banners/second.png');

    act(() => vi.advanceTimersByTime(8000));
    expect(img()?.alt).toBe('First');
  });

  it('skips a banner whose image fails to load and renders nothing when none remain', () => {
    const first = makeBanner({ id: 1, name: 'Broken', duration: 5, image: 'broken.png' });
    const second = makeBanner({ id: 2, name: 'Healthy', duration: 5, image: 'healthy.png' });

    act(() => {
      root.render(<BannerStrip banners={[first, second]} />);
    });
    expect(host.querySelector('img')?.alt).toBe('Broken');

    act(() => {
      host.querySelector('img')?.dispatchEvent(new Event('error'));
    });
    expect(host.querySelector('img')?.alt).toBe('Healthy');

    act(() => {
      host.querySelector('img')?.dispatchEvent(new Event('error'));
    });
    expect(host.querySelector('[data-testid="banner-strip"]')).toBeNull();
  });

  it('renders nothing when there are no eligible banners or no resolvable image url', () => {
    act(() => {
      root.render(<BannerStrip banners={[makeBanner({ active: false })]} />);
    });
    expect(host.querySelector('[data-testid="banner-strip"]')).toBeNull();

    act(() => {
      root.render(
        <BannerStrip
          banners={[makeBanner({ name: 'Unresolvable' })]}
          nowMs={NOW.getTime()}
          resolveImageUrl={() => null}
        />,
      );
    });
    expect(host.querySelector('[data-testid="banner-strip"]')).toBeNull();
  });

  it('disables fetching and renders nothing on viewports below 1280 x 950', () => {
    hooks.publicBanners.mockReturnValue({ data: [makeBanner({})] });
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      })),
    );

    act(() => {
      root.render(<LockedBannerStrip />);
    });
    expect(hooks.publicBanners).toHaveBeenCalledWith(false);
    expect(host.querySelector('[data-testid="banner-strip"]')).toBeNull();
  });

  it('fetches and shows banners on a full-size till viewport', () => {
    hooks.publicBanners.mockReturnValue({ data: [makeBanner({ name: 'Welcome' })] });
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: true,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      })),
    );

    act(() => {
      root.render(<LockedBannerStrip />);
    });
    expect(hooks.publicBanners).toHaveBeenCalledWith(true);
    expect(host.querySelector('img')?.alt).toBe('Welcome');
  });
});
