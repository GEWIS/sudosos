import type { UserResponse } from '@sudosos/api';
import { Alert, PageHeader, Skeleton } from '@sudosos/ui';
import { Trans, useTranslation } from 'react-i18next';
import { contactAddresses } from '../../../lib/contact-addresses';
import { formatLongDate, type AccountKind, type InactiveNotice } from '../hooks/profile-sections.pure';
import { MailLink } from './MailLink';

export interface ProfileHeadingProps {
  state: 'loading' | 'failed' | 'ready';
  user?: UserResponse;
  accountKind: AccountKind | null;
  notice: InactiveNotice | null;
}

export function ProfileHeading({ state, user, accountKind, notice }: ProfileHeadingProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'profile' });
  const { financial } = contactAddresses();
  const nickname = user?.nickname?.trim();
  const name = user
    ? nickname
      ? t('nameWithNickname', { firstName: user.firstName, nickname, lastName: user.lastName })
      : [user.firstName, user.lastName].filter(Boolean).join(' ')
    : '';

  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <PageHeader title={t('title')} />
        {state === 'loading' ? (
          <>
            <div className="flex h-7 items-center">
              <Skeleton className="h-5 w-48 max-w-full" />
            </div>
            <div className="flex h-5 items-center">
              <Skeleton className="h-3.5 w-36 max-w-full" />
            </div>
          </>
        ) : null}
        {state === 'ready' ? (
          <>
            <div className="text-lg leading-7 font-semibold [overflow-wrap:anywhere]">{name}</div>
            {accountKind ? (
              <div className="text-sm leading-5 text-muted-foreground">{t(`accountKind.${accountKind}`)}</div>
            ) : null}
          </>
        ) : null}
      </div>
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
