import { MaintenanceNotice } from '@sudosos/auth';
import { Alert, Button, Checkbox, Label } from '@sudosos/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { ActionProblem } from '../hooks/payment-requests.pure';

export function ProblemNotice({ problem }: { problem: ActionProblem | null }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payment-requests' });
  if (!problem || problem.kind === 'unknown-outcome') return null;
  if (problem.kind === 'maintenance') return <MaintenanceNotice />;
  return (
    <Alert role="alert" variant="destructive">
      {problem.kind === 'message' ? problem.message : t(`errors.${problem.key}`)}
    </Alert>
  );
}

export interface UnknownOutcomeNoticeProps {
  body: string;
  confirmLabel: string;
  checkLabel: string;
  checked: boolean;
  disabledHint?: string;
  onCheckedChange: (checked: boolean) => void;
  onCheck: () => void;
}

export function UnknownOutcomeNotice({
  body,
  confirmLabel,
  checkLabel,
  checked,
  disabledHint,
  onCheckedChange,
  onCheck,
}: UnknownOutcomeNoticeProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payment-requests' });
  const id = useId();
  return (
    <Alert role="alert" title={t('unknown.title')} variant="warning">
      <div className="grid justify-items-start gap-3">
        <p>{body}</p>
        <Button onClick={onCheck} size="sm" type="button" variant="outline">
          {checkLabel}
        </Button>
        <div className="flex items-center gap-2">
          <Checkbox
            checked={checked}
            disabled={disabledHint !== undefined}
            id={id}
            onCheckedChange={(next) => onCheckedChange(next === true)}
          />
          <Label htmlFor={id}>{confirmLabel}</Label>
        </div>
        {disabledHint ? <p className="text-xs text-muted-foreground">{disabledHint}</p> : null}
      </div>
    </Alert>
  );
}
