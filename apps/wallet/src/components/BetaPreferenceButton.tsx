import { useSaveBetaPreference } from '@sudosos/api';
import { Button } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

interface BetaPreferenceButtonProps {
  userId: number;
  enabled: boolean;
  label: string;
  footer?: boolean;
}

export function BetaPreferenceButton({ userId, enabled, label, footer }: BetaPreferenceButtonProps) {
  const { t } = useTranslation();
  const preference = useSaveBetaPreference(userId);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        className={footer ? 'text-xs text-muted-foreground no-underline hover:text-foreground' : undefined}
        disabled={preference.pending}
        onClick={() => preference.save(enabled, () => window.location.assign(enabled ? '/enable-beta' : '/disable-beta'))}
        variant={footer ? 'link' : 'outline'}
      >
        {label}
      </Button>
      {preference.failed && <span className="text-sm text-destructive" role="alert">{t('account.betaSaveFailed')}</span>}
    </span>
  );
}
