import type { BasePaymentRequestResponse } from '@sudosos/api';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
} from '@sudosos/ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  effectiveStatus,
  formatEuro,
  formatUserName,
  type ActionProblem,
} from '../hooks/payment-requests.pure';
import { ProblemNotice, UnknownOutcomeNotice } from './ProblemNotice';

export type RequestAction = 'cancel' | 'markPaid';

export interface ActionDialogProps {
  action: RequestAction | null;
  request: BasePaymentRequestResponse;
  reasonMax: number;
  busy: boolean;
  problem: ActionProblem | null;
  uncertain: RequestAction | null;
  onClose: () => void;
  onConfirm: (action: RequestAction, reason: string) => void;
}

export function ActionDialog({
  action,
  request,
  reasonMax,
  busy,
  problem,
  uncertain,
  onClose,
  onConfirm,
}: ActionDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payment-requests' });

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      open={action !== null}
    >
      <DialogContent closeLabel={t('actions.close')}>
        {action ? (
          <ActionForm
            action={action}
            busy={busy}
            onClose={onClose}
            onConfirm={onConfirm}
            problem={problem}
            reasonMax={reasonMax}
            request={request}
            uncertain={uncertain}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

type ActionFormProps = Omit<ActionDialogProps, 'action'> & { action: RequestAction };

function ActionForm({
  action,
  request,
  reasonMax,
  busy,
  problem,
  uncertain,
  onClose,
  onConfirm,
}: ActionFormProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'payment-requests' });
  const id = useId();
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);

  const amount = formatEuro(request.amount.amount, i18n.language);
  const name = formatUserName(request.for);
  const status = effectiveStatus(request);
  const length = reason.trim().length;
  const needsReason = action === 'markPaid';
  const reasonProblem = !needsReason
    ? null
    : length === 0
      ? t('markPaidDialog.reasonRequired')
      : length > reasonMax
        ? t('markPaidDialog.reasonTooLong')
        : null;
  const blocked =
    busy || status !== 'PENDING' || reasonProblem !== null || (uncertain !== null && !checked);
  const prefix = action === 'cancel' ? 'cancelDialog' : 'markPaidDialog';

  function confirm() {
    if (blocked) return;
    setChecked(false);
    onConfirm(action, reason.trim());
  }

  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        confirm();
      }}
    >
      <DialogHeader>
        <DialogTitle>{t(`${prefix}.title`)}</DialogTitle>
        <DialogDescription>{t(`${prefix}.description`, { amount, name })}</DialogDescription>
      </DialogHeader>

      <ProblemNotice problem={problem} />
      {uncertain ? (
        <UnknownOutcomeNotice
          body={t(`unknown.${uncertain}Body`)}
          checked={checked}
          checkLabel={t('actions.checkRequest')}
          confirmLabel={t(`unknown.${uncertain}Confirm`)}
          onCheck={onClose}
          onCheckedChange={setChecked}
        />
      ) : null}
      {status !== 'PENDING' ? (
        <p className="text-sm font-medium" role="status">
          {t('unknown.settled', { status: t(`states.${status}`) })}
        </p>
      ) : null}

      {needsReason ? (
        <FormField
          description={t('markPaidDialog.reasonCount', { count: length, max: reasonMax })}
          error={reasonProblem ?? undefined}
          id={`${id}-reason`}
          label={t('markPaidDialog.reasonLabel')}
        >
          <Input
            autoComplete="off"
            onChange={(event) => setReason(event.target.value)}
            value={reason}
          />
        </FormField>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2 pt-2">
        <Button disabled={busy} onClick={onClose} type="button" variant="outline">
          {action === 'cancel' ? t('actions.keep') : t('actions.dialogCancel')}
        </Button>
        <Button
          disabled={blocked}
          type="submit"
          variant={action === 'cancel' ? 'destructive' : 'primary'}
        >
          {busy
            ? t('actions.working')
            : action === 'cancel'
              ? t('actions.confirmCancel')
              : t('actions.confirmMarkPaid', { amount })}
        </Button>
      </div>
    </form>
  );
}
