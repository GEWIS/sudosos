import { useSyncExternalStore } from 'react';

const DESKTOP_QUERY = '(min-width: 64rem)';

function subscribeToWidth(onChange: () => void) {
  if (typeof matchMedia === 'undefined') return () => {};
  const query = matchMedia(DESKTOP_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function readDesktop() {
  return typeof matchMedia === 'undefined' || matchMedia(DESKTOP_QUERY).matches;
}

export function useDesktopLayout() {
  return useSyncExternalStore(subscribeToWidth, readDesktop, () => true);
}
