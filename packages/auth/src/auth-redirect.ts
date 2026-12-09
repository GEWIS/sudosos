/**
 * Build a safe same-origin login redirect URL (for example `/backoffice/invoices`
 * -> `/login?next=%2Fbackoffice%2Finvoices`). Rejects protocol-relative or external
 * URLs to prevent open redirects.
 */
export function sanitizeNextPath(rawNext: string | null | undefined, fallback = '/'): string {
  if (!rawNext) return fallback;
  if (!rawNext.startsWith('/') || rawNext.startsWith('//')) {
    return fallback;
  }
  return rawNext;
}

export function buildLoginRedirectUrl(currentPath: string): string {
  const safePath = sanitizeNextPath(currentPath, '/');
  return `/login?next=${encodeURIComponent(safePath)}`;
}
