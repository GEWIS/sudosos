const EXPORT_FILENAME_PREFIX = 'sudosos-personal-data';

export function exportFilename(exportedAt: string): string {
  const parsed = new Date(exportedAt);
  if (Number.isNaN(parsed.getTime())) return `${EXPORT_FILENAME_PREFIX}.json`;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(parsed);
  return `${EXPORT_FILENAME_PREFIX}-${day}.json`;
}

export function serializeExport(payload: unknown): string {
  return `${JSON.stringify(payload, null, 2)}\n`;
}
