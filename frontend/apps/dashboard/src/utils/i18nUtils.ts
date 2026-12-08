import { createI18n, type PluralizationRule } from 'vue-i18n';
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

import admin_pl from '../locales/pl/modules/admin.json';
import common_pl from '../locales/pl/common/common.json';
import mutations_pl from '../locales/pl/components/mutations.json';
import auth_pl from '../locales/pl/modules/auth.json';
import user_pl from '../locales/pl/modules/user.json';
import seller_pl from '../locales/pl/modules/seller.json';
import financial_pl from '../locales/pl/modules/financial.json';
import footer_pl from '../locales/pl/components/footer.json';
import general_pl from '../locales/pl/components/general.json';
import wrapped_pl from '../locales/pl/components/wrapped.json';

/**
 * Polish has a form for one, for few (2-4, 22-24, …, but not 12-14) and for many. Messages with three forms use
 * these; messages with fewer keep the default choice.
 */
const polishPluralRule: PluralizationRule = (choice, choicesLength, defaultRule) => {
  const count = Math.abs(choice);
  if (choicesLength !== 3) return defaultRule!(choice, choicesLength);
  if (count === 1) return 0;
  const tens = count % 100;
  return count % 10 >= 2 && count % 10 <= 4 && (tens < 12 || tens > 14) ? 1 : 2;
};

const i18n = createI18n({
  pluralRules: { pl: polishPluralRule },
  locale: localStorage.getItem('locale') || 'en',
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
      },
      modules: {
        ...auth_nl.modules,
        ...user_nl.modules,
        ...seller_nl.modules,
        ...financial_nl.modules,
        ...admin_nl.modules,
      },
    },
    pl: {
      ...common_pl,
      components: {
        ...general_pl.components,
        ...mutations_pl.components,
        ...footer_pl.components,
        ...wrapped_pl.components,
      },
      modules: {
        ...auth_pl.modules,
        ...user_pl.modules,
        ...seller_pl.modules,
        ...financial_pl.modules,
        ...admin_pl.modules,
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
