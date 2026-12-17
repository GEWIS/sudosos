import { Alert, Card, CardTitle, Skeleton } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import type { TillActions, UnlinkControl } from '../hooks/useTillActions';
import { ChangePinDialog } from './ChangePinDialog';
import { profileCardClass } from './profile-styles';
import { UnlinkCardButton } from './UnlinkCardButton';

export interface TillCardProps extends Omit<TillActions, 'unlink'> {
  state: 'loading' | 'ready';
  number: string;
  isMember: boolean;
  unlink: UnlinkControl | null;
}

function TillNumber({ loading, children }: { loading: boolean; children?: ReactNode }) {
  return loading ? (
    <Skeleton className="inline-block h-4 w-10 align-middle" />
  ) : (
    <span className="font-semibold tabular-nums">{children}</span>
  );
}

export function TillCard({ state, number, isMember, pin, unlink, notice }: TillCardProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const loading = state === 'loading';

  return (
    <Card className={profileCardClass}>
      <CardTitle>{t('till.title')}</CardTitle>
      {loading || number ? (
        <div className="leading-6">
          <Trans
            t={t}
            i18nKey={isMember ? 'till.lineMember' : 'till.lineOther'}
            values={{ number: loading ? '' : number }}
            components={{ number: <TillNumber loading={loading} /> }}
          />
        </div>
      ) : null}
      <div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <ChangePinDialog {...pin} />
          {unlink ? <UnlinkCardButton {...unlink} /> : null}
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
