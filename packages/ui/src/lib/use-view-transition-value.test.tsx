// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useViewTransitionValue } from './use-view-transition-value';
import type { ViewTransitionType } from './view-transitions';

type TillPhase = 'locked' | 'unlocked' | 'receipt';

interface Deferred<T = void> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

interface MockTransitionRecord {
  types: string[] | null | undefined;
  runUpdate: () => void;
  skipTransition: ReturnType<typeof vi.fn>;
  ready: Deferred;
  finished: Deferred;
  updateCallbackDone: Deferred;
  transition: ViewTransition;
}

function createDeferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function classifyTill(prev: TillPhase, next: TillPhase): ViewTransitionType | null {
  if (prev === 'locked' && next === 'unlocked') return 'till-unlock';
  if (prev === 'unlocked' && next === 'locked') return 'till-lock';
  return null;
}

function mockReducedMotion(reduced: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: reduced,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

function stubViewTransitions(
  impl?: (options: StartViewTransitionOptions) => ViewTransition,
) {
  const originalStart = (document as { startViewTransition?: unknown }).startViewTransition;
  const originalCss = window.CSS;
  const records: MockTransitionRecord[] = [];

  const startViewTransition = vi.fn((options?: ViewTransitionUpdateCallback | StartViewTransitionOptions) => {
    const opts: StartViewTransitionOptions =
      typeof options === 'function' ? { update: options } : (options ?? {});
    if (impl) return impl(opts);

    const ready = createDeferred();
    const finished = createDeferred();
    const updateCallbackDone = createDeferred();
    const skipTransition = vi.fn();
    const transition = {
      ready: ready.promise,
      finished: finished.promise,
      updateCallbackDone: updateCallbackDone.promise,
      skipTransition,
      types: new Set(opts.types ?? []),
    } as unknown as ViewTransition;

    records.push({
      types: opts.types,
      runUpdate: () => {
        opts.update?.();
      },
      skipTransition,
      ready,
      finished,
      updateCallbackDone,
      transition,
    });
    return transition;
  });

  Object.defineProperty(document, 'startViewTransition', {
    configurable: true,
    value: startViewTransition,
  });
  Object.defineProperty(window, 'CSS', {
    configurable: true,
    value: { supports: vi.fn(() => true) },
  });

  return {
    records,
    startViewTransition,
    restore: () => {
      if (originalStart === undefined) {
        delete (document as { startViewTransition?: unknown }).startViewTransition;
      } else {
        Object.defineProperty(document, 'startViewTransition', {
          configurable: true,
          value: originalStart,
        });
      }
      Object.defineProperty(window, 'CSS', {
        configurable: true,
        value: originalCss,
      });
    },
  };
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mockReducedMotion(false);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete (document as { activeViewTransition?: unknown }).activeViewTransition;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useViewTransitionValue', () => {
  it('returns the new value immediately with zero extra renders when view transitions are unsupported', () => {
    let renders = 0;

    function Probe({ phase }: { phase: TillPhase }) {
      renders += 1;
      const displayed = useViewTransitionValue(phase, classifyTill);
      return <div data-testid="phase">{displayed}</div>;
    }

    act(() => root.render(<Probe phase="locked" />));
    expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('locked');
    expect(renders).toBe(1);

    act(() => root.render(<Probe phase="unlocked" />));
    expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('unlocked');
    expect(renders).toBe(2);
  });

  it('returns the new value immediately with zero extra renders when reduced motion is preferred', () => {
    const stub = stubViewTransitions();
    mockReducedMotion(true);
    let renders = 0;

    try {
      function Probe({ phase }: { phase: TillPhase }) {
        renders += 1;
        const displayed = useViewTransitionValue(phase, classifyTill);
        return <div data-testid="phase">{displayed}</div>;
      }

      act(() => root.render(<Probe phase="locked" />));
      act(() => root.render(<Probe phase="unlocked" />));

      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('unlocked');
      expect(renders).toBe(2);
      expect(stub.startViewTransition).not.toHaveBeenCalled();
    } finally {
      stub.restore();
    }
  });

  it('starts typed view transitions and flushes DOM synchronously inside the update callback', () => {
    const stub = stubViewTransitions();

    try {
      function Probe({ phase }: { phase: TillPhase }) {
        const displayed = useViewTransitionValue(phase, classifyTill);
        return <div data-testid="phase">{displayed}</div>;
      }

      act(() => root.render(<Probe phase="locked" />));
      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('locked');

      act(() => root.render(<Probe phase="unlocked" />));
      expect(stub.startViewTransition).toHaveBeenCalledTimes(1);
      expect(stub.records[0]?.types).toEqual(['till-unlock']);
      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('locked');

      act(() => {
        stub.records[0]?.runUpdate();
        expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('unlocked');
      });
      expect(stub.records[0]?.skipTransition).not.toHaveBeenCalled();

      act(() => root.render(<Probe phase="locked" />));
      expect(stub.startViewTransition).toHaveBeenCalledTimes(2);
      expect(stub.records[1]?.types).toEqual(['till-lock']);
      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('unlocked');

      act(() => {
        stub.records[1]?.runUpdate();
      });
      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('locked');
    } finally {
      stub.restore();
    }
  });

  it('updates without a view transition when classify returns null', () => {
    const stub = stubViewTransitions();

    try {
      function Probe({ phase }: { phase: TillPhase }) {
        const displayed = useViewTransitionValue(phase, classifyTill);
        return <div data-testid="phase">{displayed}</div>;
      }

      act(() => root.render(<Probe phase="locked" />));
      act(() => root.render(<Probe phase="receipt" />));

      expect(stub.startViewTransition).not.toHaveBeenCalled();
      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('receipt');
    } finally {
      stub.restore();
    }
  });

  it('skips a pending transition when value reverts before update runs', () => {
    const stub = stubViewTransitions();

    try {
      function Probe({ phase }: { phase: TillPhase }) {
        const displayed = useViewTransitionValue(phase, classifyTill);
        return <div data-testid="phase">{displayed}</div>;
      }

      act(() => root.render(<Probe phase="locked" />));
      act(() => root.render(<Probe phase="unlocked" />));
      expect(stub.records).toHaveLength(1);

      act(() => root.render(<Probe phase="locked" />));
      expect(stub.records[0]?.skipTransition).toHaveBeenCalledTimes(1);

      act(() => {
        stub.records[0]?.runUpdate();
      });
      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('locked');
      expect(stub.startViewTransition).toHaveBeenCalledTimes(1);
    } finally {
      stub.restore();
    }
  });

  it('handles rapid unlock then lock mid-animation without getting stuck or unhandled rejections', async () => {
    const stub = stubViewTransitions();

    try {
      function Probe({ phase }: { phase: TillPhase }) {
        const displayed = useViewTransitionValue(phase, classifyTill);
        return <div data-testid="phase">{displayed}</div>;
      }

      act(() => root.render(<Probe phase="locked" />));
      act(() => root.render(<Probe phase="unlocked" />));
      act(() => {
        stub.records[0]?.runUpdate();
      });
      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('unlocked');

      act(() => root.render(<Probe phase="locked" />));
      expect(stub.records).toHaveLength(2);
      expect(stub.records[1]?.types).toEqual(['till-lock']);

      const abortError = new DOMException('Transition skipped', 'AbortError');
      stub.records[0]?.ready.reject(abortError);
      stub.records[0]?.finished.reject(abortError);
      await Promise.resolve();

      act(() => {
        stub.records[1]?.runUpdate();
      });
      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('locked');

      stub.records[1]?.ready.resolve();
      stub.records[1]?.finished.resolve();
      await Promise.resolve();
      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('locked');
    } finally {
      stub.restore();
    }
  });

  it('supersedes a pending transition when value jumps to a third state before update runs', () => {
    const stub = stubViewTransitions();

    try {
      function Probe({ phase }: { phase: TillPhase }) {
        const displayed = useViewTransitionValue(phase, classifyTill);
        return <div data-testid="phase">{displayed}</div>;
      }

      act(() => root.render(<Probe phase="locked" />));
      act(() => root.render(<Probe phase="unlocked" />));
      expect(stub.records).toHaveLength(1);

      act(() => root.render(<Probe phase="receipt" />));
      expect(stub.records[0]?.skipTransition).toHaveBeenCalledTimes(1);
      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('receipt');

      act(() => {
        stub.records[0]?.runUpdate();
      });
      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('receipt');
    } finally {
      stub.restore();
    }
  });

  it('falls back immediately when startViewTransition throws synchronously', () => {
    const stub = stubViewTransitions(() => {
      throw new Error('transition failed');
    });

    try {
      function Probe({ phase }: { phase: TillPhase }) {
        const displayed = useViewTransitionValue(phase, classifyTill);
        return <div data-testid="phase">{displayed}</div>;
      }

      act(() => root.render(<Probe phase="locked" />));
      act(() => root.render(<Probe phase="unlocked" />));

      expect(stub.startViewTransition).toHaveBeenCalledTimes(1);
      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('unlocked');
    } finally {
      stub.restore();
    }
  });

  it('recovers cleanly when a transition aborts before calling update', async () => {
    const stub = stubViewTransitions();

    try {
      function Probe({ phase }: { phase: TillPhase }) {
        const displayed = useViewTransitionValue(phase, classifyTill);
        return <div data-testid="phase">{displayed}</div>;
      }

      act(() => root.render(<Probe phase="locked" />));
      act(() => root.render(<Probe phase="unlocked" />));
      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('locked');

      const abortError = new DOMException('Aborted', 'AbortError');
      await act(async () => {
        stub.records[0]?.updateCallbackDone.reject(abortError);
        stub.records[0]?.ready.reject(abortError);
        stub.records[0]?.finished.reject(abortError);
        await Promise.resolve();
      });

      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('unlocked');
    } finally {
      stub.restore();
    }
  });

  it('handles synchronous update callbacks inside startViewTransition without errors', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const stub = stubViewTransitions((opts) => {
      opts.update?.();
      return {
        ready: Promise.resolve(),
        finished: Promise.resolve(),
        updateCallbackDone: Promise.resolve(),
        skipTransition: vi.fn(),
        types: new Set(opts.types ?? []),
      } as unknown as ViewTransition;
    });

    try {
      function Probe({ phase }: { phase: TillPhase }) {
        const displayed = useViewTransitionValue(phase, classifyTill);
        return <div data-testid="phase">{displayed}</div>;
      }

      act(() => root.render(<Probe phase="locked" />));
      act(() => root.render(<Probe phase="unlocked" />));

      expect(host.querySelector('[data-testid="phase"]')?.textContent).toBe('unlocked');
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      stub.restore();
    }
  });

  it('ignores late update callbacks after unmount and tolerates inline classify re-renders', () => {
    const stub = stubViewTransitions();

    try {
      function Probe({ phase, tick }: { phase: TillPhase; tick: number }) {
        const displayed = useViewTransitionValue(phase, (prev, next) => classifyTill(prev, next));
        return (
          <div data-testid="phase">
            {displayed}:{tick}
          </div>
        );
      }

      act(() => root.render(<Probe phase="locked" tick={0} />));
      act(() => root.render(<Probe phase="unlocked" tick={0} />));
      act(() => root.render(<Probe phase="unlocked" tick={1} />));
      expect(stub.startViewTransition).toHaveBeenCalledTimes(1);
      expect(stub.records[0]?.skipTransition).not.toHaveBeenCalled();

      act(() => root.unmount());
      expect(() => stub.records[0]?.runUpdate()).not.toThrow();
    } finally {
      stub.restore();
    }
  });
});
