import type { PayoutRequestState } from '@sudosos/api';
import { Badge, type BadgeProps } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

const VARIANTS: Record<PayoutRequestState, NonNullable<BadgeProps['variant']>> = {
  CREATED: 'warning',
  APPROVED: 'success',
  DENIED: 'destructive',
  CANCELLED: 'neutral',
};

export function PayoutStatusBadge({ state }: { state: PayoutRequestState }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payouts' });
  return <Badge variant={VARIANTS[state]}>{t(`states.${state}`)}</Badge>;
}
