import { mergeLocaleTrees, type FeatureLocaleBundles, type LocaleTree } from '@sudosos/i18n';
import { useTranslation } from 'react-i18next';
import chargesEn from './components/detail/charges/locales/en.json';
import chargesNl from './components/detail/charges/locales/nl.json';
import detailEn from './components/detail/locales/en.json';
import detailNl from './components/detail/locales/nl.json';
import paymentsEn from './components/detail/payments/locales/en.json';
import paymentsNl from './components/detail/payments/locales/nl.json';
import purchasesEn from './components/detail/purchases/locales/en.json';
import purchasesNl from './components/detail/purchases/locales/nl.json';
import en from './locales/en.json';
import nl from './locales/nl.json';

type LeafKeys<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : LeafKeys<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

type DetailMessages = typeof detailEn & typeof purchasesEn & typeof paymentsEn & typeof chargesEn;

export type LedgerMessageKey = LeafKeys<typeof en & { detail: DetailMessages }>;

export const detailLocaleFiles = {
  shared: { en: detailEn, nl: detailNl },
  purchases: { en: purchasesEn, nl: purchasesNl },
  payments: { en: paymentsEn, nl: paymentsNl },
  charges: { en: chargesEn, nl: chargesNl },
} satisfies Record<string, Record<'en' | 'nl', LocaleTree>>;

function ledgerTree(language: 'en' | 'nl', base: LocaleTree): LocaleTree {
  const detail = Object.values(detailLocaleFiles).reduce<LocaleTree>(
    (merged, files) => mergeLocaleTrees(merged, files[language]),
    {},
  );
  return mergeLocaleTrees(base, { detail });
}

export const ledgerLocales: FeatureLocaleBundles = {
  en: { ledger: ledgerTree('en', en) },
  nl: { ledger: ledgerTree('nl', nl) },
};

export type LedgerAudience = 'member' | 'staff';

export function useLedgerTranslation() {
  return useTranslation(undefined, { keyPrefix: 'ledger' }).t;
}
