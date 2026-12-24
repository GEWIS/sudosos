import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { DebtErrorKey } from '../../hooks/debt.pure';
import { ActionNotice } from './ActionNotice';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  summary: string;
  consequences: readonly string[];
  confirmLabel: string;
  icon: LucideIcon;
  busy: boolean;
  error?: DebtErrorKey | null;
  destructive?: boolean;
  confirmDisabled?: boolean;
  children?: ReactNode;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  title,
  summary,
  consequences,
  confirmLabel,
  icon: Icon,
  busy,
  error,
  destructive = false,
  confirmDisabled = false,
  children,
  onOpenChange,
  onConfirm,
}: ConfirmDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  return (
    <Dialog
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      open={open}
    >
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="max-h-32 overflow-y-auto pt-1 text-base font-medium text-foreground">
            {summary}
          </DialogDescription>
        </DialogHeader>
        <ActionNotice destructive={destructive} points={consequences} />
        {children}
        {error ? <Alert variant="destructive">{t(`errors.${error}`)}</Alert> : null}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button
            disabled={busy}
            onClick={() => onOpenChange(false)}
            type="button"
            variant="outline"
          >
            {t('common.back')}
          </Button>
          <Button
            disabled={busy || confirmDisabled}
            onClick={onConfirm}
            type="button"
            variant={destructive ? 'destructive' : 'primary'}
          >
            <Icon aria-hidden="true" className="size-4" />
            {busy ? t('common.working') : confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
