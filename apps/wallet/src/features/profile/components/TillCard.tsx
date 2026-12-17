import { Alert, Card, CardTitle, cn } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import type { TillActions, UnlinkControl } from '../hooks/useTillActions';
import { ChangePinDialog } from './ChangePinDialog';
import { InlineSkeleton } from './InlineSkeleton';
import { profileCardClass } from './profile-styles';
import { UnlinkCardButton } from './UnlinkCardButton';

export interface TillCardProps extends Omit<TillActions, 'unlink'> {
  state: 'loading' | 'ready';
  number: string;
  isMember: boolean;
  unlink: UnlinkControl | null;
}

const TYPICAL_MEMBER_NUMBER = '0000';

function sameWidthPlaceholder(number: string) {
  return number ? number.replace(/\d/g, '0') : TYPICAL_MEMBER_NUMBER;
}

function HiddenUnderSkeleton({
  loading,
  className,
  children,
}: {
  loading: boolean;
  className: string;
  children?: ReactNode;
}) {
  return loading ? (
    <span className="relative inline-block">
      <span className="invisible">{children}</span>
      <InlineSkeleton className={cn('absolute inset-x-0 top-1/2 -translate-y-1/2', className)} />
    </span>
  ) : (
    <span>{children}</span>
  );
}

export function TillCard({ state, number, isMember, pin, unlink, notice }: TillCardProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const loading = state === 'loading';

  return (
    <Card className={cn(profileCardClass, 'flex flex-col')}>
      <CardTitle>{t('till.title')}</CardTitle>
      <div className="@container flex flex-1 flex-col">
        <div className="flex flex-1 flex-col justify-between gap-5 @min-[34rem]:flex-row @min-[34rem]:items-end">
          {loading || number ? (
            <div className="flex flex-col gap-1" aria-busy={loading || undefined}>
              <dl>
                <dt className="sr-only">{t(isMember ? 'till.memberNumber' : 'till.number')}</dt>
                <dd className="flex h-10 items-center text-4xl leading-10 font-semibold tracking-tight tabular-nums">
                  <HiddenUnderSkeleton className="h-8" loading={loading}>
                    {loading ? sameWidthPlaceholder(number) : number}
                  </HiddenUnderSkeleton>
                </dd>
              </dl>
              <p className="leading-6">
                {isMember ? (
                  t('till.instructionMember')
                ) : (
                  <Trans
                    t={t}
                    i18nKey="till.instructionOther"
                    values={{ id: number.slice(1) }}
                    components={{ id: <HiddenUnderSkeleton className="h-4" loading={loading} /> }}
                  />
                )}
              </p>
            </div>
          ) : null}
          <div className="flex shrink-0 gap-3 @max-[19rem]:flex-col @min-[19rem]:@max-[34rem]:[&>*]:flex-1">
            {unlink ? <UnlinkCardButton {...unlink} /> : null}
            <ChangePinDialog {...pin} />
          </div>
        </div>
        {loading ? null : (
          <div role="status">
            {notice ? (
              <Alert className="mt-4" role="none" variant={notice === 'noCard' ? 'info' : 'success'}>
                {t(`till.${notice}`)}
              </Alert>
            ) : null}
          </div>
        )}
      </div>
    </Card>
  );
}
