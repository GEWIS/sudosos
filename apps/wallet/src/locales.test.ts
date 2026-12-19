import { describe, expect, it } from 'vitest';
import { collectFeatureLocales, diffLocaleKeys, mergeLocaleTrees, type LocaleTree } from '@sudosos/i18n';
import walletEn from './locales/en.json';
import walletNl from './locales/nl.json';

const localeModules = import.meta.glob<{ default: LocaleTree }>('./features/*/locales/*.json', {
  eager: true,
});

describe('@sudosos/wallet locales', () => {
  it('keeps all app and feature EN and NL locale keys in exact parity', () => {
    const bundles = collectFeatureLocales(localeModules);
    expect(
      diffLocaleKeys(
        mergeLocaleTrees(walletEn as LocaleTree, bundles.en),
        mergeLocaleTrees(walletNl as LocaleTree, bundles.nl),
      ),
    ).toEqual({
      missingInEn: [],
      missingInNl: [],
    });
  });
});
