import { useTranslation } from 'react-i18next';
import { Button } from '@sudosos/ui';

interface BalanceRecoveryProps {
  title: string;
  detail?: React.ReactNode;
  amount?: React.ReactNode;
  action: string;
  onCheck: () => void;
  busy?: boolean;
  onSeparate?: () => void;
  role?: 'alert' | 'status';
}

export function BalanceRecovery({ title, detail, amount, action, onCheck, busy, onSeparate, role = 'status' }: BalanceRecoveryProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div role={role} className="grid gap-2">
        <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm font-medium">
          <span>{title}</span>
          {amount}
        </p>
        {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
      </div>
      <div className="mt-auto grid gap-2">
        {onSeparate && (
          <button type="button" className="justify-self-end py-1 text-xs text-muted-foreground underline underline-offset-2" onClick={onSeparate} disabled={busy}>
            {t('separate')}
          </button>
        )}
        <Button size="lg" disabled={busy} aria-busy={busy} onClick={onCheck}>{action}</Button>
      </div>
    </div>
  );
}
