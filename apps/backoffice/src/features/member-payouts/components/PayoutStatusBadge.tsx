import type { PayoutRequestState } from '@sudosos/api';
import { Badge, type BadgeProps } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

const STATE_VARIANTS: Record<PayoutRequestState, NonNullable<BadgeProps['variant']>> = {
  CREATED: 'warning',
  APPROVED: 'success',
  DENIED: 'destructive',
  CANCELLED: 'neutral',
};

export interface PayoutStatusBadgeProps {
  state: PayoutRequestState | undefined;
  className?: string;
}

export function PayoutStatusBadge({ state, className }: PayoutStatusBadgeProps) {
  const { t } = useTranslation();
  if (!state) return null;
  return (
    <Badge className={className} variant={STATE_VARIANTS[state]}>
      {t(`member-payouts.states.${state}`)}
    </Badge>
  );
}
