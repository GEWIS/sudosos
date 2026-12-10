import type { FeatureLocaleBundles } from '@sudosos/i18n';
import { useTranslation } from 'react-i18next';
import en from './locales/en.json';
import nl from './locales/nl.json';

type LeafKeys<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : LeafKeys<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type AuthMessageKey = LeafKeys<typeof en>;

export const authLocales: FeatureLocaleBundles = { en: { auth: en }, nl: { auth: nl } };

export function useAuthTranslation() {
  return useTranslation(undefined, { keyPrefix: 'auth' }).t;
}

export function fieldError(
  t: (key: string) => string,
  message: string | undefined,
): string | undefined {
  return message ? t(message) : undefined;
}
