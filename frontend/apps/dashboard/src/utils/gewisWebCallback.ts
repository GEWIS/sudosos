import type { Router } from 'vue-router';

/**
 * Reads the token of a GEWIS Web SSO callback, from `#token=` or `?token=`, and removes it from the address bar and
 * the browser history. Returns undefined if the current page is not a callback, and null if the token is unusable.
 */
export function takeGewisWebToken(router: Router): string | null | undefined {
  const { hash, path, query } = router.currentRoute.value;
  const token = new URLSearchParams(hash.slice(1)).get('token') ?? query.token;
  if (token === undefined) return undefined;

  // Not history.replaceState: on the next navigation, the router would write the URL with the token back.
  void router.replace({ path });
  return typeof token === 'string' && token.length > 0 ? token : null;
}
