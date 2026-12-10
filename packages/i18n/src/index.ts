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

export function getStoredLocale(): SupportedLocale {
  if (typeof localStorage === 'undefined') return 'en';
  const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
  return saved === 'nl' ? 'nl' : 'en';
}

export function setStoredLocale(locale: SupportedLocale): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  }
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
