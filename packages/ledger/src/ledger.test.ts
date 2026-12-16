import { collectLeafKeys, diffLocaleKeys } from '@sudosos/i18n';
import { describe, expect, it } from 'vitest';
import { detailLocaleFiles, ledgerLocales } from './i18n';
import en from './locales/en.json';
import nl from './locales/nl.json';

describe('@sudosos/ledger locales', () => {
  it('keeps EN and NL in exact parity', () => {
    expect(diffLocaleKeys(en, nl)).toEqual({ missingInEn: [], missingInNl: [] });
    expect(diffLocaleKeys(ledgerLocales.en, ledgerLocales.nl)).toEqual({ missingInEn: [], missingInNl: [] });
  });

  it.each(Object.entries(detailLocaleFiles))('keeps the %s detail strings in EN and NL parity', (_, files) => {
    expect(diffLocaleKeys(files.en, files.nl)).toEqual({ missingInEn: [], missingInNl: [] });
  });

  it('defines every detail string in exactly one file, so no group overrides another', () => {
    const owners = new Map<string, string[]>();
    for (const [group, files] of Object.entries(detailLocaleFiles)) {
      for (const key of collectLeafKeys(files.en)) owners.set(key, [...(owners.get(key) ?? []), group]);
    }
    expect([...owners].filter(([, groups]) => groups.length > 1)).toEqual([]);
    expect(Object.keys(en)).not.toContain('detail');
  });
});
