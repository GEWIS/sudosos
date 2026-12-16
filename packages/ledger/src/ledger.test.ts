import { diffLocaleKeys } from '@sudosos/i18n';
import { describe, expect, it } from 'vitest';
import en from './locales/en.json';
import nl from './locales/nl.json';

describe('@sudosos/ledger locales', () => {
  it('keeps EN and NL in exact parity', () => {
    expect(diffLocaleKeys(en, nl)).toEqual({ missingInEn: [], missingInNl: [] });
  });
});
