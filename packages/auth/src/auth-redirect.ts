const SENTINEL_ORIGIN = 'https://example.invalid';
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

/**
 * A same-origin path from an untrusted `next` value, or `fallback`. Rejects absolute and
 * protocol-relative URLs, backslashes (`/\evil.example`), and ASCII control characters
 * (`/\t/evil.example`), then confirms the parsed URL stays on the sentinel origin.
 */
export function sanitizeNextPath(rawNext: string | null | undefined, fallback = '/'): string {
  if (
    !rawNext ||
    !rawNext.startsWith('/') ||
    rawNext.startsWith('//') ||
    rawNext.includes('\\') ||
    CONTROL_CHAR_PATTERN.test(rawNext)
  ) {
    return fallback;
  }
  try {
    if (new URL(rawNext, SENTINEL_ORIGIN).origin !== SENTINEL_ORIGIN) {
      return fallback;
    }
  } catch {
    return fallback;
  }
  return rawNext;
}

/** `<loginPath>?next=<path>` for a path, for example `/backoffice/invoices`. */
export function buildLoginRedirectUrl(currentPath: string, loginPath = '/login'): string {
  const safeLogin = sanitizeNextPath(loginPath, '/login');
  return `${safeLogin}?next=${encodeURIComponent(sanitizeNextPath(currentPath, '/'))}`;
}
