import { Alert, ConfirmDialog } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { DebtErrorKey } from '../../hooks/debt.pure';
import { ActionNotice } from './ActionNotice';

export interface DebtConfirmDialogProps {
  open: boolean;
  title: string;
  summary: string;
  consequences: readonly string[];
  confirmLabel: string;
  cancelLabel?: string;
  busy: boolean;
  error?: DebtErrorKey | null;
  destructive?: boolean;
  confirmDisabled?: boolean;
  children?: ReactNode;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

export function DebtConfirmDialog({
  open,
  title,
  summary,
  consequences,
  confirmLabel,
  cancelLabel,
  busy,
  error,
  destructive = false,
  confirmDisabled = false,
  children,
  onOpenChange,
  onConfirm,
}: DebtConfirmDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  return (
    <ConfirmDialog
      busy={busy}
      cancelLabel={cancelLabel ?? t('common.cancel')}
      closeLabel={t('common.close')}
      confirmDisabled={confirmDisabled}
      confirmLabel={confirmLabel}
      description={
        <span className="block max-h-32 overflow-y-auto pt-1 text-base font-medium text-foreground">
          {summary}
        </span>
      }
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
      open={open}
      pendingLabel={t('common.working')}
      title={title}
      tone={destructive ? 'destructive' : 'primary'}
    >
      <ActionNotice destructive={destructive} points={consequences} />
      {children}
      {error ? <Alert variant="destructive">{t(`errors.${error}`)}</Alert> : null}
    </ConfirmDialog>
  );
}
