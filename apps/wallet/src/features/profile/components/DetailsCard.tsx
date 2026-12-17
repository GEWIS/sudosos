import type { UserResponse } from '@sudosos/api';
import { Alert, Button, Card, CardTitle, Skeleton } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { contactAddresses } from '../../../lib/contact-addresses';
import { formatLongDate, type ProfileSections } from '../hooks/profile-sections.pure';
import { MailLink } from './MailLink';
import { profileCardClass } from './profile-styles';

export interface DetailsCardProps {
  state: 'loading' | 'failed' | 'ready';
  user?: UserResponse;
  sections: ProfileSections;
  onRetry: () => void;
}

function Row({ label, help, children }: { label: string; help?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
      <dt className="text-sm leading-6 text-muted-foreground">{label}</dt>
      <dd className="min-w-0">
        <div className="leading-6 font-medium [overflow-wrap:anywhere]">{children}</div>
        {help ? <p className="mt-0.5 text-sm text-muted-foreground">{help}</p> : null}
      </dd>
    </div>
  );
}

function Placeholder({ width }: { width: string }) {
  return (
    <div className="flex h-6 items-center">
      <Skeleton className={`h-5 max-w-full ${width}`} />
    </div>
  );
}

export function DetailsCard({ state, user, sections, onRetry }: DetailsCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'profile' });
  const { financial, secretary } = contactAddresses();
  const loading = state === 'loading';
  const value = (render: (loaded: UserResponse) => ReactNode, width: string) =>
    user && !loading ? render(user) : <Placeholder width={width} />;
  const adminOnly = t('details.adminOnly');

  return (
    <Card className={profileCardClass}>
      <CardTitle>{t('details.title')}</CardTitle>
      {state === 'failed' ? (
        <Alert variant="destructive" title={t('loadFailed')}>
          <Button className="mt-1 h-11" variant="outline" onClick={onRetry}>
            {t('retry')}
          </Button>
        </Alert>
      ) : (
        <>
          {loading ? <span className="sr-only" role="status">{t('loading')}</span> : null}
          <dl className="grid gap-4" aria-busy={loading || undefined}>
            <Row label={t('details.name')}>
              {value((loaded) => [loaded.firstName, loaded.lastName].filter(Boolean).join(' '), 'w-44')}
            </Row>
            {sections.showNickname && user && !loading ? (
              <Row label={t('details.nickname')} help={adminOnly}>
                {user.nickname?.trim()}
              </Row>
            ) : null}
            <Row label={t('details.email')}>
              {value((loaded) => loaded.email?.trim() || (
                <span className="font-normal">{t('details.noEmail')}</span>
              ), 'w-56')}
            </Row>
            {loading || sections.number ? (
              <Row label={t('details.number')}>
                {value(() => <span className="tabular-nums">{sections.number}</span>, 'w-16')}
              </Row>
            ) : null}
            {sections.showValidUntil ? (
              <Row
                label={t('details.validUntil')}
                help={
                  <Trans t={t} i18nKey="details.extend" values={{ email: financial }} components={{ mail: <MailLink email={financial} /> }} />
                }
              >
                {value((loaded) => (loaded.expiryDate ? formatLongDate(loaded.expiryDate, i18n.language) : null), 'w-36')}
              </Row>
            ) : null}
            <Row label={t('details.debt')} help={adminOnly}>
              {value((loaded) => t(loaded.canGoIntoDebt ? 'details.debtAllowed' : 'details.debtNotAllowed'), 'w-28')}
            </Row>
            <Row label={t('details.age')} help={sections.isMember ? t('details.ageFromGewis') : adminOnly}>
              {value((loaded) => t(loaded.ofAge ? 'details.ofAge' : 'details.notOfAge'), 'w-28')}
            </Row>
          </dl>
          <p className="border-t border-border pt-4 text-sm text-muted-foreground">
            {sections.isMember ? (
              <Trans t={t} i18nKey="details.sourceMember" values={{ email: secretary }} components={{ mail: <MailLink email={secretary} /> }} />
            ) : (
              <Trans t={t} i18nKey="details.sourceOther" values={{ email: financial }} components={{ mail: <MailLink email={financial} /> }} />
            )}
          </p>
        </>
      )}
    </Card>
  );
}
