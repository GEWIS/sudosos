import { formatMoney } from '@sudosos/ui';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { capitalize, formatWeekday } from './format.pure';
import type { ShareFacts } from './wrapped.pure';

export interface ShareLine {
  label: string;
  value: string;
}

export function useShareLines(facts: ShareFacts): ShareLine[] {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const { totalSpentCents, transactionCount, favouriteProduct, favouriteWeekday } = facts;
  return useMemo(() => {
  const values = {
    totalSpent: totalSpentCents === null ? null : formatMoney(totalSpentCents, locale),
    transactionCount: transactionCount === null ? null : transactionCount.toLocaleString(locale),
    favouriteProduct,
    favouriteWeekday: favouriteWeekday === null ? null : capitalize(formatWeekday(favouriteWeekday, locale)),
  };
  return Object.entries(values).flatMap(([key, value]) =>
    value === null ? [] : [{ label: t(`wrapped.facts.${key}`), value }],
  );
  }, [t, locale, totalSpentCents, transactionCount, favouriteProduct, favouriteWeekday]);
}
