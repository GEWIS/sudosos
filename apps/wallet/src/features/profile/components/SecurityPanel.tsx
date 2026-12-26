import { Alert } from '@sudosos/ui';
import { ChevronRight } from 'lucide-react';
import { useId, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import type { EmailControl } from '../hooks/useEmailChange';
import type { PasswordControl } from '../hooks/usePasswordChange';
import type { PinControl, TillNotice, UnlinkControl } from '../hooks/useTillActions';
import { ChangeEmailDialog } from './ChangeEmailDialog';
import { ChangePasswordDialog } from './ChangePasswordDialog';
import { ChangePinDialog } from './ChangePinDialog';
import { TillNoticeAlert } from './TillCard';
import { UnlinkCardButton } from './UnlinkCardButton';

export interface SecurityPanelProps {
  loading: boolean;
  pin: PinControl | null;
  unlink: UnlinkControl | null;
  password: PasswordControl | null;
  email: EmailControl | null;
  notice: TillNotice | null;
  passwordChanged: boolean;
  emailChangedTo: string | null;
}

function SecurityActionButton({
  name,
  description,
  ...props
}: Omit<ComponentProps<'button'>, 'value'> & { name: string; description: string }) {
  const id = useId();
  const labelId = `${id}-label`;
  const descriptionId = `${id}-description`;
  return (
    <button
      {...props}
      aria-describedby={descriptionId}
      aria-labelledby={labelId}
      className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-4 rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring"
      type="button"
    >
      <span className="grid min-w-0 gap-0.5">
        <span className="leading-6 font-medium text-foreground" id={labelId}>{name}</span>
        <span className="text-sm leading-5 text-muted-foreground [overflow-wrap:anywhere]" id={descriptionId}>
          {description}
        </span>
      </span>
      <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
    </button>
  );
}

export function SecurityPanel({
  loading,
  pin,
  unlink,
  password,
  email,
  notice,
  passwordChanged,
  emailChangedTo,
}: SecurityPanelProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  return (
    <div className="grid gap-4">
      <div className="-mx-3 grid gap-0.5">
        {pin ? (
          <ChangePinDialog
            {...pin}
            trigger={
              <SecurityActionButton
                description={t('security.pinDescription')}
                name={t('till.changePin')}
              />
            }
          />
        ) : null}
        {password ? (
          <ChangePasswordDialog
            {...password}
            trigger={
              <SecurityActionButton
                description={t('password.value')}
                name={t('password.changePassword')}
              />
            }
          />
        ) : null}
        {email ? (
          <ChangeEmailDialog
            {...email}
            trigger={
              <SecurityActionButton
                description={t('email.description')}
                name={t('email.changeEmail')}
              />
            }
          />
        ) : null}
        {unlink ? (
          <UnlinkCardButton
            {...unlink}
            trigger={
              <SecurityActionButton
                description={t('security.cardDescription')}
                name={t('till.unlink')}
              />
            }
          />
        ) : null}
      </div>
      {loading ? null : (
        <div className="grid gap-2" role="status">
          {notice ? <TillNoticeAlert notice={notice} /> : null}
          {passwordChanged ? (
            <Alert role="none" variant="success">{t('password.passwordChanged')}</Alert>
          ) : null}
          {emailChangedTo ? (
            <Alert role="none" variant="success">{t('email.changed', { email: emailChangedTo })}</Alert>
          ) : null}
        </div>
      )}
    </div>
  );
}
