import { describe, expect, it } from 'vitest';
import { exportFilename, serializeExport } from './data-export.pure';

describe('exportFilename', () => {
  it('uses the Dutch calendar day from exportedAt', () => {
    expect(exportFilename('2026-12-19T23:30:00.000Z')).toBe('sudosos-personal-data-2026-12-20.json');
    expect(exportFilename('2026-07-01T10:00:00.000Z')).toBe('sudosos-personal-data-2026-07-01.json');
  });

  it('falls back to a dateless filename when exportedAt is invalid', () => {
    expect(exportFilename('')).toBe('sudosos-personal-data.json');
    expect(exportFilename('not-a-date')).toBe('sudosos-personal-data.json');
  });
});

describe('serializeExport', () => {
  it('formats the export payload as readable two-space JSON with a trailing newline', () => {
    expect(serializeExport({ exportedAt: '2026-12-20T10:00:00Z', roles: ['User'] })).toBe(
      '{\n  "exportedAt": "2026-12-20T10:00:00Z",\n  "roles": [\n    "User"\n  ]\n}\n',
    );
  });
});
