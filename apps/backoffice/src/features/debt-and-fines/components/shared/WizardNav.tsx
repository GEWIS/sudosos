import { Button } from '@sudosos/ui';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export interface WizardNavProps {
  continueDisabled: boolean;
  onBack?: () => void;
  onContinue: () => void;
}

export function WizardNav({ continueDisabled, onBack, onContinue }: WizardNavProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.common.wizard' });
  return (
    <div className="flex shrink-0 justify-end gap-2">
      {onBack ? (
        <Button onClick={onBack} variant="outline">
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t('back')}
        </Button>
      ) : null}
      <Button disabled={continueDisabled} onClick={onContinue}>
        {t('continue')}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Button>
    </div>
  );
}
