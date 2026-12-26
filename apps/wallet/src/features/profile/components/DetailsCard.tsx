import type { UserResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardTitle,
  cn,
  Collapse,
  collapseEase,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  Skeleton,
} from '@sudosos/ui';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { contactAddresses } from '../../../lib/contact-addresses';
import { formatLongDate, type ProfileSections } from '../hooks/profile-sections.pure';
import { useWideLayout } from '../hooks/useWideLayout';
import { MailLink } from './MailLink';
import { profileCardClass, quietControlClass } from './profile-styles';
import { keepFocusOnExpandedRow } from './SettingsRow';

export interface DetailsCardProps {
  state: 'loading' | 'failed' | 'ready';
  user?: UserResponse;
  sections: ProfileSections;
  onRetry: () => void;
}

const detailsButtonClass = cn(
  quietControlClass,
  'inline-flex h-11 cursor-pointer items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground',
);

function Line({ className, loading, width, children }: { className: string; loading: boolean; width: string; children?: ReactNode }) {
  return loading ? (
    <div className={cn('flex h-[1lh] items-center', className)}>
      <Skeleton className={cn('h-[0.75lh] max-w-full', width)} />
    </div>
  ) : (
    <p className={cn('[overflow-wrap:anywhere]', className)}>{children}</p>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm leading-5 text-muted-foreground">{label}</dt>
      <dd className="leading-6 font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function AccountFacts({ user, sections }: { user: UserResponse; sections: ProfileSections }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const { financial, secretary } = contactAddresses();
  const email = user.email?.trim();
  const question = sections.isMember ? 'contactMember' : sections.showValidUntil ? 'contactLocal' : 'contactOther';
  const contactEmail = sections.isMember ? secretary : financial;
  return (
    <div className="grid gap-2">
      <dl className="grid gap-3">
        <Fact label={t('details.email')}>
          {email || <span className="font-normal text-muted-foreground">{t('details.noEmail')}</span>}
        </Fact>
        {sections.showNickname ? <Fact label={t('details.nickname')}>{user.nickname?.trim()}</Fact> : null}
        <Fact label={t('details.debt')}>{t(user.canGoIntoDebt ? 'details.debtAllowed' : 'details.debtNotAllowed')}</Fact>
        <Fact label={t('details.age')}>{t(user.ofAge ? 'details.ofAge' : 'details.notOfAge')}</Fact>
      </dl>
      <MailLink
        className="-mt-2 inline-flex min-h-11 items-center justify-self-start text-sm text-muted-foreground"
        email={contactEmail}
      >
        {t(`details.${question}`)}
      </MailLink>
    </div>
  );
}

export function DetailsCard({ state, user, sections, onRetry }: DetailsCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'profile' });
  const wide = useWideLayout();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const loading = state === 'loading' || !user;
  const name = user ? [user.firstName, user.lastName].filter(Boolean).join(' ') : '';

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
          <div className="grid gap-1" aria-busy={loading || undefined}>
            <Line className="text-4xl leading-10 font-semibold tracking-tight" loading={loading} width="w-44">
              {name}
            </Line>
            {sections.showValidUntil ? (
              <Line className="leading-6" loading={loading} width="w-48">
                {user?.expiryDate ? t('details.validUntil', { date: formatLongDate(user.expiryDate, i18n.language) }) : null}
              </Line>
            ) : null}
          </div>
          <div className="-mt-3 md:-mt-4">
            {wide ? (
              <>
                <button
                  aria-controls={open ? panelId : undefined}
                  aria-expanded={open}
                  className={detailsButtonClass}
                  disabled={loading}
                  onClick={() => setOpen(!open)}
                  ref={keepFocusOnExpandedRow}
                  type="button"
                >
                  {t('details.more')}
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      'size-4 transition-transform duration-[450ms] motion-reduce:transition-none',
                      collapseEase,
                      open && 'rotate-180',
                    )}
                  />
                </button>
                {user ? (
                  <div className="-mx-3">
                    <Collapse className="px-3 py-1" id={panelId} open={open}>
                      <AccountFacts sections={sections} user={user} />
                    </Collapse>
                  </div>
                ) : null}
              </>
            ) : (
              <Dialog open={open && !!user} onOpenChange={setOpen}>
                <DialogTrigger asChild>
                  <button className={detailsButtonClass} disabled={loading} type="button">
                    {t('details.more')}
                    <ChevronRight aria-hidden="true" className="size-4" />
                  </button>
                </DialogTrigger>
                {user ? (
                  <DialogContent layout="sheet" aria-describedby={undefined} closeLabel={t('close')}>
                    <DialogTitle className="pr-10">{t('details.sheetTitle')}</DialogTitle>
                    <div className="mt-5">
                      <AccountFacts sections={sections} user={user} />
                    </div>
                  </DialogContent>
                ) : null}
              </Dialog>
            )}
          </div>
        </>
      )}
    </Card>
  );
}
