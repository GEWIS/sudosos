import { Badge } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export function AgeMark() {
  const { t } = useTranslation();
  return (
    <Badge
      aria-label={t('checkout.buyers.under18')}
      className="shrink-0 text-sm"
      role="img"
      variant="warning"
    >
      -18
    </Badge>
  );
}
