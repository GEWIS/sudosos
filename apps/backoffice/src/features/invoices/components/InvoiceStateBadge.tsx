import type { InvoiceState } from '@sudosos/api';
import { Badge, type BadgeProps } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

const VARIANTS: Record<InvoiceState, BadgeProps['variant']> = {
  CREATED: 'neutral',
  SENT: 'warning',
  PAID: 'success',
  DELETED: 'destructive',
};

export function InvoiceStateBadge({ state }: { state: InvoiceState }) {
  const { t } = useTranslation();
  return <Badge variant={VARIANTS[state]}>{t(`invoices.states.${state}`)}</Badge>;
}
