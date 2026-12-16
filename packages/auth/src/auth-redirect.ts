const SENTINEL_ORIGIN = 'https://example.invalid';
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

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

export function buildLoginRedirectUrl(currentPath: string, loginPath = '/login'): string {
  const safeLogin = sanitizeNextPath(loginPath, '/login');
  return `${safeLogin}?next=${encodeURIComponent(sanitizeNextPath(currentPath, '/'))}`;
}
