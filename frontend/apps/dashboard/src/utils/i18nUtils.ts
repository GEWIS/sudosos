import { createI18n } from 'vue-i18n';
import { setLocale } from 'yup';
import admin_en from '../locales/en/modules/admin.json';
import common_en from '../locales/en/common/common.json';
import mutations_en from '../locales/en/components/mutations.json';
import auth_en from '../locales/en/modules/auth.json';
import user_en from '../locales/en/modules/user.json';
import seller_en from '../locales/en/modules/seller.json';
import financial_en from '../locales/en/modules/financial.json';
import footer_en from '../locales/en/components/footer.json';
import general_en from '../locales/en/components/general.json';
import wrapped_en from '../locales/en/components/wrapped.json';
import audit_en from '../locales/en/components/audit.json';

import admin_nl from '../locales/nl/modules/admin.json';
import common_nl from '../locales/nl/common/common.json';
import mutations_nl from '../locales/nl/components/mutations.json';
import auth_nl from '../locales/nl/modules/auth.json';
import user_nl from '../locales/nl/modules/user.json';
import seller_nl from '../locales/nl/modules/seller.json';
import financial_nl from '../locales/nl/modules/financial.json';
import footer_nl from '../locales/nl/components/footer.json';
import general_nl from '../locales/nl/components/general.json';
import wrapped_nl from '../locales/nl/components/wrapped.json';
import audit_nl from '../locales/nl/components/audit.json';

const SUPPORTED_LOCALES = ['en', 'nl'] as const;
type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

function isSupportedLocale(value: string): value is SupportedLocale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

function getInitialLocale(): SupportedLocale {
  const stored = localStorage.getItem('locale');
  if (stored && isSupportedLocale(stored)) {
    return stored;
  }
  if (stored !== null) {
    localStorage.removeItem('locale');
  }
  return 'en';
}

const i18n = createI18n({
  locale: getInitialLocale(),
  fallbackLocale: 'en',
  legacy: false,
  globalInjection: true,
  messages: {
    en: {
      ...common_en,
      components: {
        ...general_en.components,
        ...mutations_en.components,
        ...footer_en.components,
        ...wrapped_en.components,
        ...audit_en.components,
      },
      modules: {
        ...auth_en.modules,
        ...user_en.modules,
        ...seller_en.modules,
        ...financial_en.modules,
        ...admin_en.modules,
      },
    },
    nl: {
      ...common_nl,
      components: {
        ...general_nl.components,
        ...mutations_nl.components,
        ...footer_nl.components,
        ...wrapped_nl.components,
        ...audit_nl.components,
      },
      modules: {
        ...auth_nl.modules,
        ...user_nl.modules,
        ...seller_nl.modules,
        ...financial_nl.modules,
        ...admin_nl.modules,
      },
    },
  },
});

// Yup gives nested fields a path like "updatedAmounts[0].amount". Only the last
// segment identifies the field itself, so that's what we look up a translation for.
const lastPathSegment = (path?: string): string =>
  (path ?? '')
    .split('.')
    .pop()
    ?.replace(/\[\d+\]$/, '') ?? '';

const humanizeFieldName = (segment: string): string =>
  segment.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, (char) => char.toUpperCase());

// Falls back to a humanized field name instead of a missing-key warning, since new
// yup schema fields are easy to add without remembering a matching fieldNames entry.
const fieldName = (path?: string): string => {
  const segment = lastPathSegment(path);
  const key = `common.validation.fieldNames.${segment}`;
  return i18n.global.te(key) ? i18n.global.t(key) : humanizeFieldName(segment);
};

setLocale({
  mixed: {
    required: ({ path }) => i18n.global.t('common.validation.required', { path: fieldName(path) }),
  },
  string: {
    min: ({ path, min }) => i18n.global.t('common.validation.string.min', { path: fieldName(path), min }),
    max: ({ path, max }) => i18n.global.t('common.validation.string.max', { path: fieldName(path), max }),
  },
  number: {
    min: ({ path, min }) => i18n.global.t('common.validation.number.min', { path: fieldName(path), min }),
  },
});

export default i18n;
