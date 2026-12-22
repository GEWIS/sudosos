export function productImageUrl(filename: string | null | undefined): string | null {
  if (!filename) return null;
  return `/static/products/${encodeURIComponent(filename)}`;
}
