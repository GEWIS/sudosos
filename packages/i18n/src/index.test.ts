import { describe, expect, it } from 'vitest';
import { baseEn, baseNl, collectFeatureLocales, diffLocaleKeys } from './index';

describe('@sudosos/i18n', () => {
  it('keeps base EN and NL locale keys in exact parity', () => {
    expect(diffLocaleKeys(baseEn, baseNl)).toEqual({
      missingInEn: [],
      missingInNl: [],
    });
  });

  it('detects missing keys between EN and NL trees', () => {
    const diff = diffLocaleKeys(
      { wallet: { title: 'Wallet', topUp: 'Top up' } },
      { wallet: { title: 'Portemonnee', extra: 'Extra' } },
    );
    expect(diff).toEqual({
      missingInNl: ['wallet.topUp'],
      missingInEn: ['wallet.extra'],
    });
  });

  it('collects feature locale glob modules scoped by feature name', () => {
    const bundles = collectFeatureLocales({
      './features/balance/locales/en.json': { default: { heading: 'Balance' } },
      './features/balance/locales/nl.json': { default: { heading: 'Saldo' } },
    });
    expect(bundles.en).toEqual({ balance: { heading: 'Balance' } });
    expect(bundles.nl).toEqual({ balance: { heading: 'Saldo' } });
    expect(diffLocaleKeys(bundles.en, bundles.nl)).toEqual({
      missingInEn: [],
      missingInNl: [],
    });
  });
});
