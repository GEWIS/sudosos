import { Badge } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export function ReportedMark() {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.common.reported' });
  return <Badge variant="neutral">{t('mark')}</Badge>;
}
