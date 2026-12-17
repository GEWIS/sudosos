import { RadioGroup } from '@sudosos/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { ReceiptsAnswer, ReceiptsSetting } from '../hooks/receipts.pure';

export interface ReceiptsPanelProps {
  setting: ReceiptsSetting;
  editable: boolean;
  onChoose: (answer: ReceiptsAnswer) => void;
}

export function ReceiptsPanel({ setting, editable, onChoose }: ReceiptsPanelProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const errorId = useId();
  return (
    <div className="grid gap-3">
      {setting.answers.length > 1 ? (
        <RadioGroup
          className="-mx-3"
          describedBy={setting.failed ? errorId : undefined}
          disabled={!editable}
          legend={t('receipts.name')}
          onValueChange={onChoose}
          options={setting.answers.map((answer) => ({ value: answer, label: t(`receipts.answers.${answer}`) }))}
          pending={setting.pending}
          value={setting.answer}
        />
      ) : null}
      {setting.failed ? (
        <p className="text-sm text-destructive" id={errorId} role="alert">
          {t('saveFailed')}
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">{t('receipts.alwaysSent')}</p>
    </div>
  );
}
