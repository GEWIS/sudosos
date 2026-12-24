// @vitest-environment happy-dom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAttempts } from '../index';

describe('attempts', () => {
  let root: Root;
  let attempts: ReturnType<typeof useAttempts>;

  function Screen() {
    attempts = useAttempts();
    return null;
  }

  function render() {
    act(() =>
      root.render(
        <StrictMode>
          <Screen />
        </StrictMode>,
      ),
    );
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    root = createRoot(document.createElement('div'));
    render();
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });

  it('stay current while the screen only renders again', () => {
    const isCurrent = attempts.begin();
    render();
    expect(isCurrent()).toBe(true);
  });

  it('end when the next one begins', () => {
    const first = attempts.begin();
    const second = attempts.begin();
    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });

  it.each([
    ['they are cancelled', () => attempts.cancel()],
    ['the screen goes away', () => act(() => root.render(null))],
  ])('end when %s', (_, end) => {
    const isCurrent = attempts.begin();
    end();
    expect(isCurrent()).toBe(false);
  });
});
