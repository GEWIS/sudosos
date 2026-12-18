import { Alert, type AlertLayout } from '@sudosos/ui';
import { useAuthTranslation } from '../i18n';

export interface MaintenanceNoticeProps {
  layout?: AlertLayout;
  className?: string;
  containerClassName?: string;
}

export function MaintenanceNotice({
  layout = 'card',
  className,
  containerClassName,
}: MaintenanceNoticeProps) {
  const t = useAuthTranslation();
  return (
    <Alert
      className={className}
      containerClassName={containerClassName}
      layout={layout}
      title={t('maintenance.title')}
      variant="warning"
    >
      {t('maintenance.body')}
    </Alert>
  );
}
