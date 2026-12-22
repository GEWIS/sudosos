import { Alert } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { PersonChangeError } from '../hooks/people.pure';

export interface PersonChangeAlertProps {
  error: PersonChangeError | null;
}

export function PersonChangeAlert({ error }: PersonChangeAlertProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  switch (error) {
    case null:
      return null;
    case 'changed-concurrently':
      return <Alert variant="warning">{t('errors.changedConcurrently')}</Alert>;
    case 'management-lockout':
      return <Alert variant="destructive">{t('errors.managementLockout')}</Alert>;
    case 'escalation':
      return <Alert variant="destructive">{t('errors.escalation')}</Alert>;
    case 'failed':
      return <Alert variant="destructive">{t('errors.saveFailed')}</Alert>;
  }
}
