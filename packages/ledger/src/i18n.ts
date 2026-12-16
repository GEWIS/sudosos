import type { FeatureLocaleBundles } from '@sudosos/i18n';
import { useTranslation } from 'react-i18next';
import en from './locales/en.json';
import nl from './locales/nl.json';

type LeafKeys<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : LeafKeys<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type LedgerMessageKey = LeafKeys<typeof en>;

export const ledgerLocales: FeatureLocaleBundles = { en: { ledger: en }, nl: { ledger: nl } };

export function useLedgerTranslation() {
  return useTranslation(undefined, { keyPrefix: 'ledger' }).t;
}
