import { useSendDebtReminders } from '@sudosos/api';
import { Mail } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { debtErrorKey, type DebtErrorKey } from '../../hooks/debt.pure';
import { ConfirmDialog } from '../shared/ConfirmDialog';

export interface ReminderDialogContentProps {
  people: ReadonlyMap<number, string>;
  everyone: boolean;
  busy: boolean;
  error: DebtErrorKey | null;
  onConfirm: () => void;
  onClose: () => void;
}

export function ReminderDialogContent({
  people,
  everyone,
  busy,
  error,
  onConfirm,
  onClose,
}: ReminderDialogContentProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.debtors.reminder' });
  return (
    <ConfirmDialog
      busy={busy}
      confirmDisabled={people.size === 0}
      icon={Mail}
      confirmLabel={t('submit')}
      consequences={[t('noFines'), t('skipped')]}
      error={error}
      onConfirm={onConfirm}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open
      summary={everyone ? t('everyone') : [...people.values()].join(', ')}
      title={t('title', { count: people.size })}
    />
  );
}

export interface ReminderDialogProps {
  people: ReadonlyMap<number, string>;
  everyone: boolean;
  onSent: () => void;
  onClose: () => void;
}

export function ReminderDialog({ people, everyone, onSent, onClose }: ReminderDialogProps) {
  const send = useSendDebtReminders();
  const submitting = useRef(false);
  return (
    <ReminderDialogContent
      busy={send.isPending}
      everyone={everyone}
      error={send.error ? debtErrorKey(send.error) : null}
      onClose={onClose}
      onConfirm={() => {
        if (submitting.current || people.size === 0) return;
        submitting.current = true;
        send.mutate(
          { userIds: [...people.keys()] },
          {
            onSuccess: onSent,
            onSettled: () => {
              submitting.current = false;
            },
          },
        );
      }}
      people={people}
    />
  );
}
