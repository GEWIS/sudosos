import { cn, Money } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { moneyLocale } from '../../hooks/debt.pure';

export interface AmountProps {
  cents: number | null | undefined;
  strong?: boolean;
}

export function Amount({ cents, strong = false }: AmountProps) {
  const { i18n } = useTranslation();
  if (cents == null) return <span className="text-muted-foreground">-</span>;
  return (
    <Money
      cents={cents}
      className={cn(
        'whitespace-nowrap',
        cents === 0 ? 'text-muted-foreground' : strong && 'font-semibold',
      )}
      locale={moneyLocale(i18n.language)}
    />
  );
}
