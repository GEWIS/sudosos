import { formatMoney } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { formatWeekday } from './format.pure';
import type { ShareFacts } from './wrapped.pure';

export interface ShareLine {
  label: string;
  value: string;
}

export function useShareLines(facts: ShareFacts): ShareLine[] {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const { totalSpentCents, transactionCount, favouriteProduct, favouriteWeekday } = facts;
  const values = {
    totalSpent: totalSpentCents === null ? null : formatMoney(totalSpentCents, locale),
    transactionCount: transactionCount === null ? null : transactionCount.toLocaleString(locale),
    favouriteProduct,
    favouriteWeekday: favouriteWeekday === null ? null : formatWeekday(favouriteWeekday, locale),
  };
  return Object.entries(values).flatMap(([key, value]) =>
    value === null ? [] : [{ label: t(`wrapped.facts.${key}`), value }],
  );
}
