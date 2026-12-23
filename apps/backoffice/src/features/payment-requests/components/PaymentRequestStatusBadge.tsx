import type { PaymentRequestStatus } from '@sudosos/api';
import { Badge, type BadgeProps } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

const VARIANTS: Record<PaymentRequestStatus, NonNullable<BadgeProps['variant']>> = {
  PENDING: 'warning',
  PAID: 'success',
  EXPIRED: 'outline',
  CANCELLED: 'neutral',
};

export function PaymentRequestStatusBadge({ status }: { status: PaymentRequestStatus }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payment-requests' });
  return <Badge variant={VARIANTS[status]}>{t(`states.${status}`)}</Badge>;
}
