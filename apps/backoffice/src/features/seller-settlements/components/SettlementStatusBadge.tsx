import { Badge } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export interface SettlementStatusBadgeProps {
  reversed: boolean;
}

export function SettlementStatusBadge({ reversed }: SettlementStatusBadgeProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'seller-settlements' });
  return (
    <Badge variant={reversed ? 'neutral' : 'success'}>
      {reversed ? t('status.reversed') : t('status.settled')}
    </Badge>
  );
}
