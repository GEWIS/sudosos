import { Badge } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { DebtTab } from '../../hooks/access.pure';

export function ReportedMark() {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.common.reported' });
  return <Badge variant="neutral">{t('mark')}</Badge>;
}

export function ReportedReason({ id, reportsTab }: { id?: string; reportsTab?: DebtTab }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.common.reported' });
  return (
    <p className="text-sm text-muted-foreground" id={id}>
      {t('reason')}
      {reportsTab ? (
        <>
          {' '}
          <Link
            className="font-medium text-accent-text underline-offset-4 hover:underline"
            search={{ tab: reportsTab } as never}
            to="/debt-and-fines"
          >
            {t('link')}
          </Link>
        </>
      ) : null}
    </p>
  );
}
