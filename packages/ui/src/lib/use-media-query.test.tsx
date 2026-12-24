// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMediaQuery } from './use-media-query';

describe('useMediaQuery', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('tracks matchMedia changes and unsubscribes on unmount', () => {
    let matches = false;
    const listeners = new Set<() => void>();
    const removeSpy = vi.fn((_event: string, listener: () => void) => listeners.delete(listener));

    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        get matches() {
          return matches;
        },
        addEventListener: (_event: string, listener: () => void) => listeners.add(listener),
        removeEventListener: removeSpy,
      })),
    );

    function Probe() {
      return <span>{useMediaQuery('(min-width: 1280px)') ? 'wide' : 'narrow'}</span>;
    }

    act(() => root.render(<Probe />));
    expect(host.textContent).toBe('narrow');

    act(() => {
      matches = true;
      for (const listener of listeners) listener();
    });
    expect(host.textContent).toBe('wide');

    act(() => root.unmount());
    expect(removeSpy).toHaveBeenCalledTimes(1);
  });

  it('returns false when matchMedia is unavailable', () => {
    vi.stubGlobal('matchMedia', undefined);
    function Probe() {
      return <span>{useMediaQuery('(min-width: 1280px)') ? 'yes' : 'no'}</span>;
    }
    act(() => root.render(<Probe />));
    expect(host.textContent).toBe('no');
  });
});
