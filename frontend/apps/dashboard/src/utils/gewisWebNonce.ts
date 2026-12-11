export const GEWISWEB_SSO_NONCE_KEY = 'gewisweb_sso_nonce';

const GEWISWEB_LOGIN_BASE_URL = 'https://gewis.nl/user/token/';

/**
 * Generates a fresh GEWIS Web SSO nonce and persists it in sessionStorage.
 * Returns null if sessionStorage cannot be written.
 */
export function createGewisWebNonce(): string | null {
  const nonce = crypto.randomUUID();
  try {
    sessionStorage.setItem(GEWISWEB_SSO_NONCE_KEY, nonce);
    return nonce;
  } catch {
    try {
      sessionStorage.removeItem(GEWISWEB_SSO_NONCE_KEY);
    } catch {
      // Ignore secondary cleanup error when storage is unavailable.
    }
    return null;
  }
}

/**
 * Reads and immediately removes the persisted GEWIS Web SSO nonce from sessionStorage.
 * Returns null when missing, empty, or storage is inaccessible.
 */
export function takeGewisWebNonce(): string | null {
  try {
    const nonce = sessionStorage.getItem(GEWISWEB_SSO_NONCE_KEY);
    sessionStorage.removeItem(GEWISWEB_SSO_NONCE_KEY);
    return nonce && nonce.length > 0 ? nonce : null;
  } catch {
    return null;
  }
}

/**
 * Builds the GEWIS Web SSO redirect URL with a freshly persisted nonce query parameter.
 * Returns null if the nonce could not be persisted.
 */
export function buildGewisWebLoginUrl(publicToken: string): string | null {
  const nonce = createGewisWebNonce();
  if (!nonce) return null;
  return `${GEWISWEB_LOGIN_BASE_URL}${publicToken}?nonce=${encodeURIComponent(nonce)}`;
}
