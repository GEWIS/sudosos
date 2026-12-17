import { Button, Card, CardTitle, cn, Skeleton, Switch } from '@sudosos/ui';
import { useId, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { EMAIL_TYPES, type EmailSwitch, type EmailsState, type EmailType } from '../hooks/email-switches.pure';
import { profileCardClass } from './profile-styles';

export interface EmailsCardProps {
  state: EmailsState;
  switches: readonly EmailSwitch[];
  editable: boolean;
  onChange: (type: EmailType, enabled: boolean) => void;
  onRetry: () => void;
}

const rowClass = 'flex min-h-11 items-center justify-between gap-4';

function EmailRow({ item, editable, onChange }: { item: EmailSwitch } & Pick<EmailsCardProps, 'editable' | 'onChange'>) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div>
      <div className={rowClass}>
        <label className="leading-6" htmlFor={id}>
          {t(`emails.${item.type}`)}
        </label>
        <Switch
          aria-describedby={item.failed ? errorId : undefined}
          checked={item.checked}
          disabled={!editable}
          id={id}
          onCheckedChange={(checked) => onChange(item.type, checked)}
          pending={item.pending}
        />
      </div>
      {item.failed ? (
        <p className="text-sm text-destructive" id={errorId} role="alert">
          {t('saveFailed')}
        </p>
      ) : null}
    </div>
  );
}

function PlaceholderRows({ className, ...props }: ComponentProps<'div'>) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  return (
    <div className={cn('grid gap-2', className)} {...props}>
      {EMAIL_TYPES.map((type) => (
        <div className={rowClass} key={type}>
          <span className="leading-6">{t(`emails.${type}`)}</span>
          <Skeleton className="h-6 w-11 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function EmailsCard({ state, switches, editable, onChange, onRetry }: EmailsCardProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  return (
    <Card className={profileCardClass}>
      <CardTitle>{t('emails.title')}</CardTitle>
      {state === 'failed' ? (
        <div className="grid">
          <PlaceholderRows aria-hidden="true" className="invisible col-start-1 row-start-1" />
          <div className="col-start-1 row-start-1 flex flex-wrap content-center items-center gap-x-3 gap-y-1">
            <p className="text-sm leading-6 text-destructive">{t('emails.failed')}</p>
            <Button className="h-11" variant="outline" onClick={onRetry}>
              {t('retry')}
            </Button>
          </div>
        </div>
      ) : state === 'loading' ? (
        <PlaceholderRows aria-busy="true" />
      ) : switches.length > 0 ? (
        <div className="grid gap-2">
          {switches.map((item) => (
            <EmailRow editable={editable} item={item} key={item.type} onChange={onChange} />
          ))}
        </div>
      ) : null}
      <p className="text-sm text-muted-foreground">{t('emails.alwaysSent')}</p>
    </Card>
  );
}
