import i18next, { type i18n as I18nInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import baseEn from './locales/en.json';
import baseNl from './locales/nl.json';

export type SupportedLocale = 'en' | 'nl';
export type LocaleTree = { [key: string]: string | LocaleTree };

const LOCALE_STORAGE_KEY = 'sudosos_locale';

function isPlainRecord(value: unknown): value is LocaleTree {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function mergeLocaleTrees(target: LocaleTree, source: LocaleTree): LocaleTree {
  const result: LocaleTree = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const existing = result[key];
    if (isPlainRecord(existing) && isPlainRecord(value)) {
      result[key] = mergeLocaleTrees(existing, value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

export function collectLeafKeys(tree: LocaleTree, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(tree)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (isPlainRecord(value)) {
      keys.push(...collectLeafKeys(value, fullKey));
    } else {
      keys.push(fullKey);
    }
  }
  return keys.sort();
}

export interface LocaleParityDiff {
  missingInNl: string[];
  missingInEn: string[];
}

export function diffLocaleKeys(en: LocaleTree, nl: LocaleTree): LocaleParityDiff {
  const enKeys = new Set(collectLeafKeys(en));
  const nlKeys = new Set(collectLeafKeys(nl));

  const missingInNl = [...enKeys].filter((key) => !nlKeys.has(key));
  const missingInEn = [...nlKeys].filter((key) => !enKeys.has(key));

  return { missingInNl, missingInEn };
}

export interface FeatureLocaleBundles {
  en: LocaleTree;
  nl: LocaleTree;
}

/**
 * Merge Vite `import.meta.glob('./features/*\/locales/*.json', { eager: true })`
 * exports into combined `en` and `nl` trees scoped by feature folder name.
 */
export function collectFeatureLocales(
  globModules: Record<string, { default: LocaleTree }>,
): FeatureLocaleBundles {
  let en: LocaleTree = {};
  let nl: LocaleTree = {};

  for (const [modulePath, mod] of Object.entries(globModules)) {
    const match = modulePath.match(/features\/([^/]+)\/locales\/(en|nl)\.json$/);
    if (!match) continue;
    const featureName = match[1];
    const locale = match[2];
    if (!featureName || !locale) continue;

    const scoped: LocaleTree = { [featureName]: mod.default };
    if (locale === 'en') {
      en = mergeLocaleTrees(en, scoped);
    } else {
      nl = mergeLocaleTrees(nl, scoped);
    }
  }

  return { en, nl };
}

/** Each supported locale with its own name, for language pickers. */
export const LOCALE_OPTIONS: readonly { value: SupportedLocale; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'nl', label: 'Nederlands' },
];

export function isSupportedLocale(value: string | undefined): value is SupportedLocale {
  return value === 'en' || value === 'nl';
}

const LOCALE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/** Read the saved locale from a `document.cookie` string. */
export function readLocaleCookie(cookie: string): SupportedLocale | null {
  for (const part of cookie.split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === LOCALE_STORAGE_KEY && isSupportedLocale(value)) return value;
  }
  return null;
}

/**
 * Pick the starting locale: the saved choice first, then the first supported browser language
 * (`nl-BE` counts as `nl`), then English.
 */
export function resolveLocale(cookie: string, languages: readonly string[]): SupportedLocale {
  const saved = readLocaleCookie(cookie);
  if (saved) return saved;
  for (const language of languages) {
    const base = language.toLowerCase().split('-')[0];
    if (isSupportedLocale(base)) return base;
  }
  return 'en';
}

export function getStoredLocale(): SupportedLocale {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') return 'en';
  return resolveLocale(document.cookie, navigator.languages ?? [navigator.language]);
}

/** Save the choice in a first-party cookie, so every app on this host starts in it. */
export function setStoredLocale(locale: SupportedLocale): void {
  if (typeof document === 'undefined') return;
  const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${LOCALE_STORAGE_KEY}=${locale}; Path=/; Max-Age=${LOCALE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
}

/** Switch the UI language, remember it and keep `<html lang>` in step. */
export async function changeLocale(instance: I18nInstance, locale: SupportedLocale): Promise<void> {
  setStoredLocale(locale);
  await instance.changeLanguage(locale);
}

/**
 * Create an i18next instance from the base strings plus any bundles, in order: an app's own
 * feature locales usually come last, after the bundles of shared packages such as
 * `@sudosos/auth`.
 */
export function createSudososI18n(...bundles: Partial<FeatureLocaleBundles>[]): I18nInstance {
  const en = bundles.reduce<LocaleTree>(
    (tree, bundle) => mergeLocaleTrees(tree, bundle.en ?? {}),
    baseEn as LocaleTree,
  );
  const nl = bundles.reduce<LocaleTree>(
    (tree, bundle) => mergeLocaleTrees(tree, bundle.nl ?? {}),
    baseNl as LocaleTree,
  );
  const instance = i18next.createInstance();
  instance.on('languageChanged', (language) => {
    if (typeof document !== 'undefined') document.documentElement.lang = language;
  });

  void instance.use(initReactI18next).init({
    lng: getStoredLocale(),
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    resources: {
      en: { translation: en },
      nl: { translation: nl },
    },
  });

  return instance;
}

export { baseEn, baseNl };
