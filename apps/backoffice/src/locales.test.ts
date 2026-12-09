import { describe, expect, it } from 'vitest';
import { collectFeatureLocales, diffLocaleKeys, type LocaleTree } from '@sudosos/i18n';

const localeModules = import.meta.glob<{ default: LocaleTree }>('./features/*/locales/*.json', {
  eager: true,
});

describe('@sudosos/backoffice locales', () => {
  it('keeps all feature EN and NL locale keys in exact parity', () => {
    const bundles = collectFeatureLocales(localeModules);
    expect(diffLocaleKeys(bundles.en, bundles.nl)).toEqual({
      missingInEn: [],
      missingInNl: [],
    });
  });
});
