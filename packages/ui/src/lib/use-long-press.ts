import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type MouseEvent,
  type PointerEvent,
} from 'react';

const DEFAULT_DELAY_MS = 700;

export interface UseLongPressOptions {
  onLongPress: () => void;
  onClick?: () => void;
  delayMs?: number;
}

export interface LongPressHandlers {
  onPointerDown: (event: PointerEvent) => void;
  onPointerUp: () => void;
  onPointerLeave: () => void;
  onPointerCancel: () => void;
  onClick: (event: MouseEvent) => void;
  onContextMenu: (event: MouseEvent) => void;
}

export function useLongPress({
  onLongPress,
  onClick,
  delayMs = DEFAULT_DELAY_MS,
}: UseLongPressOptions): LongPressHandlers {
  const onLongPressRef = useRef(onLongPress);
  const onClickRef = useRef(onClick);
  const timerRef = useRef<number | null>(null);
  const triggeredRef = useRef(false);

  useLayoutEffect(() => {
    onLongPressRef.current = onLongPress;
    onClickRef.current = onClick;
  });

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clear, [clear]);

  const onPointerDown = useCallback(
    (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      clear();
      triggeredRef.current = false;
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        triggeredRef.current = true;
        onLongPressRef.current();
      }, delayMs);
    },
    [clear, delayMs],
  );

  const handleClick = useCallback((event: MouseEvent) => {
    if (triggeredRef.current) {
      triggeredRef.current = false;
      event.preventDefault();
      return;
    }
    onClickRef.current?.();
  }, []);

  const onContextMenu = useCallback((event: MouseEvent) => {
    if (timerRef.current !== null || triggeredRef.current) {
      event.preventDefault();
    }
  }, []);

  return useMemo(
    () => ({
      onPointerDown,
      onPointerUp: clear,
      onPointerLeave: clear,
      onPointerCancel: clear,
      onClick: handleClick,
      onContextMenu,
    }),
    [onPointerDown, clear, handleClick, onContextMenu],
  );
}
