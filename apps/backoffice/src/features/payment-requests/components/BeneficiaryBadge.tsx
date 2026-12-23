import { useUser } from '@sudosos/api';
import { Badge } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export function BeneficiaryBadge({ userId }: { userId: number }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payment-requests' });
  const account = useUser(userId);
  if (account.data?.active !== false) return null;
  return <Badge variant="neutral">{t('table.inactive')}</Badge>;
}
