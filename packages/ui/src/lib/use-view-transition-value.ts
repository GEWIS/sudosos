import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  prefersReducedMotion,
  silenceActiveViewTransition,
  supportsViewTransitionTypes,
  type ViewTransitionType,
} from './view-transitions';

function silenceTransition(transition: ViewTransition | null | undefined): void {
  if (!transition) return;
  void transition.updateCallbackDone?.catch(() => {});
  void transition.ready?.catch(() => {});
  void transition.finished?.catch(() => {});
}

function skipTransitionSafely(transition: ViewTransition | null | undefined): void {
  if (!transition) return;
  silenceTransition(transition);
  try {
    transition.skipTransition?.();
  } catch {
    void 0;
  }
}

export function useViewTransitionValue<T>(
  value: T,
  classify: (prev: T, next: T) => ViewTransitionType | null,
): T {
  const canTransition = supportsViewTransitionTypes() && !prefersReducedMotion();
  const [displayed, setDisplayed] = useState<T>(value);

  const classifyRef = useRef(classify);
  const latestValueRef = useRef(value);
  const seqRef = useRef(0);
  const pendingTransitionRef = useRef<ViewTransition | null>(null);
  const activeTransitionRef = useRef<ViewTransition | null>(null);

  useLayoutEffect(() => {
    classifyRef.current = classify;
    latestValueRef.current = value;
  });

  useLayoutEffect(() => {
    if (!canTransition) return;

    if (Object.is(displayed, value)) {
      if (pendingTransitionRef.current) {
        seqRef.current += 1;
        const pending = pendingTransitionRef.current;
        pendingTransitionRef.current = null;
        if (activeTransitionRef.current === pending) {
          activeTransitionRef.current = null;
        }
        skipTransitionSafely(pending);
      }
      return;
    }

    const type = classifyRef.current(displayed, value);
    seqRef.current += 1;
    const seq = seqRef.current;

    if (!type) {
      if (pendingTransitionRef.current) {
        const pending = pendingTransitionRef.current;
        pendingTransitionRef.current = null;
        if (activeTransitionRef.current === pending) {
          activeTransitionRef.current = null;
        }
        skipTransitionSafely(pending);
      }
      setDisplayed(value);
      return;
    }

    silenceActiveViewTransition();
    silenceTransition(activeTransitionRef.current);

    let updated = false;
    let inEffect = true;

    const commit = () => {
      if (updated) return;
      updated = true;
      if (seq !== seqRef.current) return;
      pendingTransitionRef.current = null;
      const next = latestValueRef.current;
      if (inEffect) {
        setDisplayed(next);
      } else {
        flushSync(() => {
          setDisplayed(next);
        });
      }
    };

    try {
      const transition = document.startViewTransition({
        update: commit,
        types: [type],
      });
      if (!updated) {
        pendingTransitionRef.current = transition ?? null;
      }
      activeTransitionRef.current = transition ?? null;
      const settle = () => {
        if (pendingTransitionRef.current === transition) {
          pendingTransitionRef.current = null;
        }
        if (activeTransitionRef.current === transition) {
          activeTransitionRef.current = null;
        }
        if (!updated && seq === seqRef.current) {
          updated = true;
          setDisplayed(latestValueRef.current);
        }
      };
      void transition?.updateCallbackDone?.catch(settle);
      void transition?.ready?.catch(() => {});
      void transition?.finished?.then(settle, settle);
    } catch {
      pendingTransitionRef.current = null;
      activeTransitionRef.current = null;
      if (!updated && seq === seqRef.current) {
        updated = true;
        setDisplayed(value);
      }
    } finally {
      inEffect = false;
    }
  }, [canTransition, displayed, value]);

  useLayoutEffect(() => {
    return () => {
      seqRef.current += 1;
      pendingTransitionRef.current = null;
      const active = activeTransitionRef.current;
      activeTransitionRef.current = null;
      silenceTransition(active);
    };
  }, []);

  return canTransition ? displayed : value;
}
