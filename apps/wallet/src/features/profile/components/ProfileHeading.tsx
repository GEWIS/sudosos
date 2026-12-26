import type { UserResponse } from '@sudosos/api';
import { Alert, DocumentTitle, PageHeader } from '@sudosos/ui';
import { Trans, useTranslation } from 'react-i18next';
import { contactAddresses } from '../../../lib/contact-addresses';
import { formatLongDate, type InactiveNotice } from '../hooks/profile-sections.pure';
import { MailLink } from './MailLink';

export interface ProfileHeadingProps {
  state: 'loading' | 'failed' | 'ready';
  user?: UserResponse;
  notice: InactiveNotice | null;
}

export function ProfileHeading({ state, user, notice }: ProfileHeadingProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'profile' });
  const { financial } = contactAddresses();

  return (
    <div className="grid gap-3">
      <DocumentTitle name={t('title')} />
      <PageHeader title={t('title')} />
      {state === 'ready' && notice ? (
        <Alert variant="warning">
          <Trans
            t={t}
            i18nKey={`inactive.${notice}`}
            values={{
              email: financial,
              date: user?.expiryDate ? formatLongDate(user.expiryDate, i18n.language) : '',
            }}
            components={{ mail: <MailLink email={financial} /> }}
          />
        </Alert>
      ) : null}
    </div>
  );
}
