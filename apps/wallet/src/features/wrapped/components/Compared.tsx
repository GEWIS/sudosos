import { formatMoney } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { Comparison } from '../hooks/wrapped.pure';

export type ComparedUnit = 'count' | 'sales' | 'length' | 'money' | 'category';

export interface ComparedProps {
  comparison: Comparison | null;
  unit?: ComparedUnit;
  category?: string;
}

function direction(difference: number): 'more' | 'less' | 'same' {
  if (difference === 0) return 'same';
  return difference > 0 ? 'more' : 'less';
}

export function Compared({ comparison, unit = 'count', category }: ComparedProps) {
  const { t, i18n } = useTranslation();
  if (!comparison) return null;
  const { year, difference } = comparison;
  return (
    <p className="font-semibold">
      {t(`wrapped.compared.${unit}.${direction(difference)}`, {
        count: Math.abs(difference),
        amount: formatMoney(Math.abs(difference), i18n.language),
        category,
        year,
      })}
    </p>
  );
}

export function WasBefore({ year, value, isSame }: { year: number; value: string; isSame: boolean }) {
  const { t } = useTranslation();
  return (
    <p className="font-semibold">
      {isSame ? t('wrapped.compared.sameAs', { year }) : t('wrapped.compared.was', { year, value })}
    </p>
  );
}
