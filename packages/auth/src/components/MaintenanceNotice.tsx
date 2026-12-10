import { Alert } from '@sudosos/ui';
import { useAuthTranslation } from '../i18n';

export function MaintenanceNotice() {
  const t = useAuthTranslation();
  return (
    <Alert title={t('maintenance.title')} variant="warning">
      {t('maintenance.body')}
    </Alert>
  );
}
