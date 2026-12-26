import type { UserResponse } from '@sudosos/api';
import { Alert, Button, Card, CardTitle, cn, Collapse, collapseEase, Skeleton } from '@sudosos/ui';
import { ChevronDown } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { contactAddresses } from '../../../lib/contact-addresses';
import { formatLongDate, type ProfileSections } from '../hooks/profile-sections.pure';
import type { EmailChange } from '../hooks/useEmailChange';
import { ChangeEmailDialog } from './ChangeEmailDialog';
import { MailLink } from './MailLink';
import { profileCardClass, quietControlClass } from './profile-styles';

const quietActionClass = cn(
  quietControlClass,
  'inline-flex h-11 cursor-pointer items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground',
);

export interface DetailsCardProps {
  state: 'loading' | 'failed' | 'ready';
  user?: UserResponse;
  sections: ProfileSections;
  emailChange: EmailChange | null;
  onRetry: () => void;
  className?: string;
}

function Line({ className, loading, width, children }: { className: string; loading: boolean; width: string; children?: ReactNode }) {
  return loading ? (
    <div className={cn('flex h-[1lh] items-center', className)}>
      <Skeleton className={cn('h-[0.75lh] max-w-full', width)} />
    </div>
  ) : (
    <p className={cn('[overflow-wrap:anywhere]', className)}>{children}</p>
  );
}

function Fact({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm leading-5 text-muted-foreground">{label}</dt>
      <dd className="leading-6 font-medium [overflow-wrap:anywhere]">{children}</dd>
      <dd className="text-sm leading-5 text-muted-foreground">{help}</dd>
    </div>
  );
}

function AccountFacts({ user, sections }: { user: UserResponse; sections: ProfileSections }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const { financial, secretary } = contactAddresses();
  const adminOnly = t('details.adminOnly');
  return (
    <div className="grid gap-4 pt-1">
      <dl className="grid gap-3">
        {sections.showNickname ? (
          <Fact label={t('details.nickname')} help={adminOnly}>
            {user.nickname?.trim()}
          </Fact>
        ) : null}
        <Fact label={t('details.debt')} help={adminOnly}>
          {t(user.canGoIntoDebt ? 'details.debtAllowed' : 'details.debtNotAllowed')}
        </Fact>
        <Fact label={t('details.age')} help={sections.isMember ? t('details.ageFromGewis') : adminOnly}>
          {t(user.ofAge ? 'details.ofAge' : 'details.notOfAge')}
        </Fact>
      </dl>
      {sections.showValidUntil ? (
        <p className="text-sm leading-5">
          <Trans t={t} i18nKey="details.extend" values={{ email: financial }} components={{ mail: <MailLink email={financial} /> }} />
        </p>
      ) : null}
      <p className="border-t border-border pt-4 text-sm text-muted-foreground">
        {sections.isMember ? (
          <Trans t={t} i18nKey="details.sourceMember" values={{ email: secretary }} components={{ mail: <MailLink email={secretary} /> }} />
        ) : (
          <Trans t={t} i18nKey="details.sourceOther" values={{ email: financial }} components={{ mail: <MailLink email={financial} /> }} />
        )}
      </p>
    </div>
  );
}

export function DetailsCard({ state, user, sections, emailChange, onRetry, className }: DetailsCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'profile' });
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const loading = state === 'loading' || !user;
  const name = user ? [user.firstName, user.lastName].filter(Boolean).join(' ') : '';
  const email = user?.email?.trim();

  return (
    <Card className={cn(profileCardClass, className)}>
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
          <div className="grid gap-0.5" aria-busy={loading || undefined}>
            <Line className="text-lg leading-7 font-medium" loading={loading} width="w-44">
              {name}
            </Line>
            <Line className={email ? 'leading-6' : 'leading-6 text-muted-foreground'} loading={loading} width="w-56">
              {email || t('details.noEmail')}
            </Line>
            {sections.showValidUntil ? (
              <Line className="leading-6" loading={loading} width="w-48">
                {user?.expiryDate ? t('details.validUntil', { date: formatLongDate(user.expiryDate, i18n.language) }) : null}
              </Line>
            ) : null}
          </div>
          <div>
            <div className="flex flex-wrap gap-x-6">
              <button
                aria-controls={open ? panelId : undefined}
                aria-expanded={open}
                className={quietActionClass}
                disabled={loading}
                onClick={() => setOpen(!open)}
                type="button"
              >
                {t('details.more')}
                <ChevronDown
                  aria-hidden="true"
                  className={cn('size-4 transition-transform duration-[450ms] motion-reduce:transition-none',
                    collapseEase,
                    open && 'rotate-180',)}
                />
              </button>
              {emailChange ? (
                <ChangeEmailDialog
                  {...emailChange.dialog}
                  trigger={
                    <button className={quietActionClass} disabled={loading} type="button">
                      {t('email.changeEmail')}
                    </button>
                  }
                />
              ) : null}
            </div>
            {emailChange && !loading ? (
              <div role="status">
                {emailChange.changedTo ? (
                  <Alert className="my-2 [overflow-wrap:anywhere]" role="none" variant="success">
                    {t('email.changed', { email: emailChange.changedTo })}
                  </Alert>
                ) : null}
              </div>
            ) : null}
            {user ? (
              <Collapse id={panelId} open={open}>
                <AccountFacts sections={sections} user={user} />
              </Collapse>
            ) : null}
          </div>
        </>
      )}
    </Card>
  );
}
