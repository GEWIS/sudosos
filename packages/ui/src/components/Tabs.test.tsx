import { cleanup, render } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './Tabs';

function stubAnimate() {
  const cancel = vi.fn();
  const animate = vi.fn(
    (
      _keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
      _options?: number | KeyframeAnimationOptions,
    ) => ({ cancel }) as unknown as Animation,
  );
  const original = HTMLElement.prototype.animate;
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    value: animate,
  });
  return {
    animate,
    cancel,
    restore: () => {
      if (original === undefined) {
        delete (HTMLElement.prototype as { animate?: unknown }).animate;
      } else {
        Object.defineProperty(HTMLElement.prototype, 'animate', {
          configurable: true,
          value: original,
        });
      }
    },
  };
}

describe('Tabs directional panel transitions', () => {
  afterEach(() => {
    cleanup();
    delete (document as { activeViewTransition?: unknown }).activeViewTransition;
    vi.restoreAllMocks();
  });

  it('animates incoming panels from the right when moving forward and from the left when moving back', () => {
    const { animate, cancel, restore } = stubAnimate();
    const listObjectRef = createRef<HTMLDivElement>();
    const callbackRef = vi.fn();
    try {
      const { rerender } = render(
        <Tabs value="containers" variant="underline">
          <TabsList ref={listObjectRef}>
            <TabsTrigger value="containers">Containers</TabsTrigger>
            <TabsTrigger value="products">Products</TabsTrigger>
            <TabsTrigger value="categories">Categories</TabsTrigger>
          </TabsList>
          <TabsContent ref={callbackRef} value="containers">
            Containers body
          </TabsContent>
          <TabsContent value="products">Products body</TabsContent>
          <TabsContent value="categories">Categories body</TabsContent>
        </Tabs>,
      );

      expect(listObjectRef.current).not.toBeNull();
      expect(callbackRef).toHaveBeenCalled();
      expect(animate).not.toHaveBeenCalled();

      rerender(
        <Tabs value="categories" variant="underline">
          <TabsList ref={listObjectRef}>
            <TabsTrigger value="containers">Containers</TabsTrigger>
            <TabsTrigger value="products">Products</TabsTrigger>
            <TabsTrigger value="categories">Categories</TabsTrigger>
          </TabsList>
          <TabsContent ref={callbackRef} value="containers">
            Containers body
          </TabsContent>
          <TabsContent value="products">Products body</TabsContent>
          <TabsContent value="categories">Categories body</TabsContent>
        </Tabs>,
      );

      expect(animate).toHaveBeenCalledTimes(1);
      expect(animate.mock.calls[0]?.[0]).toEqual([
        { transform: 'translate3d(16px, 0, 0)' },
        { transform: 'translate3d(0, 0, 0)' },
      ]);

      rerender(
        <Tabs value="containers" variant="underline">
          <TabsList ref={listObjectRef}>
            <TabsTrigger value="containers">Containers</TabsTrigger>
            <TabsTrigger value="products">Products</TabsTrigger>
            <TabsTrigger value="categories">Categories</TabsTrigger>
          </TabsList>
          <TabsContent ref={callbackRef} value="containers">
            Containers body
          </TabsContent>
          <TabsContent value="products">Products body</TabsContent>
          <TabsContent value="categories">Categories body</TabsContent>
        </Tabs>,
      );

      expect(cancel).toHaveBeenCalled();
      expect(animate).toHaveBeenCalledTimes(2);
      expect(animate.mock.calls[1]?.[0]).toEqual([
        { transform: 'translate3d(-16px, 0, 0)' },
        { transform: 'translate3d(0, 0, 0)' },
      ]);
    } finally {
      restore();
    }
  });

  it('skips fallback slide under reduced motion and during an active view transition', () => {
    const { animate, restore } = stubAnimate();
    try {
      const reducedSpy = vi.spyOn(window, 'matchMedia').mockReturnValue({
        matches: true,
      } as MediaQueryList);

      const { rerender } = render(
        <Tabs value="a">
          <TabsList>
            <TabsTrigger value="a">A</TabsTrigger>
            <TabsTrigger value="b">B</TabsTrigger>
          </TabsList>
          <TabsContent value="a">Body A</TabsContent>
          <TabsContent value="b">Body B</TabsContent>
        </Tabs>,
      );

      rerender(
        <Tabs value="b">
          <TabsList>
            <TabsTrigger value="a">A</TabsTrigger>
            <TabsTrigger value="b">B</TabsTrigger>
          </TabsList>
          <TabsContent value="a">Body A</TabsContent>
          <TabsContent value="b">Body B</TabsContent>
        </Tabs>,
      );

      expect(animate).not.toHaveBeenCalled();

      reducedSpy.mockReturnValue({ matches: false } as MediaQueryList);
      Object.defineProperty(document, 'activeViewTransition', {
        configurable: true,
        value: {
          updateCallbackDone: Promise.resolve(),
          ready: Promise.resolve(),
          finished: Promise.resolve(),
        },
      });

      rerender(
        <Tabs value="a">
          <TabsList>
            <TabsTrigger value="a">A</TabsTrigger>
            <TabsTrigger value="b">B</TabsTrigger>
          </TabsList>
          <TabsContent value="a">Body A</TabsContent>
          <TabsContent value="b">Body B</TabsContent>
        </Tabs>,
      );

      expect(animate).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it('records the first mounted panel without animating when no initial value is provided', () => {
    const { animate, restore } = stubAnimate();
    try {
      const { rerender } = render(
        <Tabs>
          <TabsList>
            <TabsTrigger value="first">First</TabsTrigger>
            <TabsTrigger value="second">Second</TabsTrigger>
          </TabsList>
          <TabsContent value="first">First body</TabsContent>
          <TabsContent value="second">Second body</TabsContent>
        </Tabs>,
      );

      rerender(
        <Tabs value="first">
          <TabsList>
            <TabsTrigger value="first">First</TabsTrigger>
            <TabsTrigger value="second">Second</TabsTrigger>
          </TabsList>
          <TabsContent value="first">First body</TabsContent>
          <TabsContent value="second">Second body</TabsContent>
        </Tabs>,
      );

      expect(animate).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it('marks the indicator as animating until the spring settles', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frames.push(cb);
      return frames.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList);

    const { getAllByRole, getByTestId, rerender } = render(
      <Tabs value="a">
        <TabsList>
          <TabsTrigger value="a">A</TabsTrigger>
          <TabsTrigger value="b">B</TabsTrigger>
        </TabsList>
        <TabsContent value="a">Body A</TabsContent>
        <TabsContent value="b">Body B</TabsContent>
      </Tabs>,
    );

    const [tabA, tabB] = getAllByRole('tab') as [HTMLElement, HTMLElement];
    Object.defineProperty(tabA, 'offsetLeft', { configurable: true, value: 0 });
    Object.defineProperty(tabA, 'offsetWidth', { configurable: true, value: 40 });
    Object.defineProperty(tabB, 'offsetLeft', { configurable: true, value: 48 });
    Object.defineProperty(tabB, 'offsetWidth', { configurable: true, value: 60 });

    const indicator = getByTestId('tabs-indicator');
    expect(indicator.dataset.animating).toBeUndefined();

    rerender(
      <Tabs value="b">
        <TabsList>
          <TabsTrigger value="a">A</TabsTrigger>
          <TabsTrigger value="b">B</TabsTrigger>
        </TabsList>
        <TabsContent value="a">Body A</TabsContent>
        <TabsContent value="b">Body B</TabsContent>
      </Tabs>,
    );
    await Promise.resolve();

    expect(indicator.dataset.animating).toBeUndefined();

    rerender(
      <Tabs value="a">
        <TabsList>
          <TabsTrigger value="a">A</TabsTrigger>
          <TabsTrigger value="b">B</TabsTrigger>
        </TabsList>
        <TabsContent value="a">Body A</TabsContent>
        <TabsContent value="b">Body B</TabsContent>
      </Tabs>,
    );
    await Promise.resolve();

    expect(indicator.dataset.animating).toBe('true');

    let now = 0;
    while (frames.length > 0 && now < 5000) {
      now += 16;
      const next = frames.shift()!;
      next(now);
    }

    expect(indicator.dataset.animating).toBeUndefined();
  });
});
