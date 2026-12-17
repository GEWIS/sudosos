import { useSyncExternalStore } from 'react';

const WIDE_QUERY = '(min-width: 48rem)';

function subscribeToWidth(onChange: () => void) {
  if (typeof matchMedia === 'undefined') return () => {};
  const query = matchMedia(WIDE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function readWide() {
  return typeof matchMedia === 'undefined' || matchMedia(WIDE_QUERY).matches;
}

export function useWideLayout() {
  return useSyncExternalStore(subscribeToWidth, readWide, () => true);
}
