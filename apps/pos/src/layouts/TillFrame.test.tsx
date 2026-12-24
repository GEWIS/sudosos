// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Coverable } from './covered';
import { TillFrame } from './TillFrame';

describe('TillFrame', () => {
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

  it('marks the till card when visible and omits the marker when covered', () => {
    act(() => {
      root.render(
        <TillFrame>
          <p>Visible</p>
        </TillFrame>,
      );
    });
    expect(host.querySelector('main')?.hasAttribute('data-sudosos-till-card')).toBe(true);

    act(() => {
      root.render(
        <Coverable covered>
          <TillFrame>
            <p>Covered</p>
          </TillFrame>
        </Coverable>,
      );
    });
    expect(host.querySelector('main')?.hasAttribute('data-sudosos-till-card')).toBe(false);
  });
});
