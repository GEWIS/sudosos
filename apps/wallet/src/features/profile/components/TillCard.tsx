import { Alert, Button, Card, CardTitle, cn } from '@sudosos/ui';
import { KeyRound, Nfc } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { PinControl, TillNotice, UnlinkControl } from '../hooks/useTillActions';
import { ChangePinDialog } from './ChangePinDialog';
import { InlineSkeleton } from './InlineSkeleton';
import { profileCardClass } from './profile-styles';
import { UnlinkCardButton } from './UnlinkCardButton';

export interface TillCardProps {
  state: 'loading' | 'ready';
  number: string;
  isMember: boolean;
  pin: PinControl | null;
  unlink: UnlinkControl | null;
  notice: TillNotice | null;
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

export function TillNoticeAlert({ notice }: { notice: TillNotice }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  if (notice === 'pinChanged') return <Alert role="none" variant="success">{t('till.pinChanged')}</Alert>;
  if (notice === 'unlinked') return <Alert role="none" variant="success">{t('till.unlinked')}</Alert>;
  return <Alert role="none" variant="info">{t('till.noCard')}</Alert>;
}

export function TillCard({ state, number, isMember, pin, unlink, notice }: TillCardProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const loading = state === 'loading';

  return (
    <Card className={profileCardClass}>
      <CardTitle>{t('till.title')}</CardTitle>
      {loading || number ? (
        <div className="grid gap-3" aria-busy={loading || undefined}>
          <dl className="min-w-0">
            <dt className="sr-only">{t(isMember ? 'till.memberNumber' : 'till.number')}</dt>
            <dd className="flex h-10 items-center text-4xl leading-10 font-semibold tracking-tight tabular-nums">
              <HiddenUnderSkeleton className="h-8" loading={loading}>
                {loading ? sameWidthPlaceholder(number) : number}
              </HiddenUnderSkeleton>
            </dd>
          </dl>
          {pin || unlink ? (
            <div className="flex flex-wrap gap-2">
              {pin ? (
                <ChangePinDialog
                  {...pin}
                  open={pin.open && !loading}
                  trigger={
                    <Button className="min-h-11 px-3" disabled={loading} variant="outline">
                      <KeyRound aria-hidden="true" className="size-4" />
                      {t('till.changePin')}
                    </Button>
                  }
                />
              ) : null}
              {unlink ? (
                <UnlinkCardButton
                  {...unlink}
                  open={unlink.open && !loading}
                  trigger={
                    <Button className="min-h-11 px-3" disabled={loading} variant="outline">
                      <Nfc aria-hidden="true" className="size-4" />
                      {t('till.unlink')}
                    </Button>
                  }
                />
              ) : null}
            </div>
          ) : null}
          {!loading && notice ? (
            <div role="status">
              <TillNoticeAlert notice={notice} />
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
