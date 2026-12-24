import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useScreenCrumb } from '../../hooks/useScreenCrumb';
import { WizardFrame } from '../shared/WizardFrame';

export const FINE_ROUND_STEPS = ['dates', 'review', 'confirm'] as const;
export type FineRoundStep = (typeof FINE_ROUND_STEPS)[number];

export interface FineRoundWizardFrameProps {
  step: FineRoundStep;
  busy?: boolean;
  onStepSelect: (step: FineRoundStep) => void;
  children: ReactNode;
}

export function FineRoundWizardFrame({
  step,
  busy = false,
  onStepSelect,
  children,
}: FineRoundWizardFrameProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.fineRounds' });
  const parent = useScreenCrumb('debt-and-fines', 'rounds');
  return (
    <WizardFrame
      fit={step === 'review'}
      locked={busy}
      onStepSelect={onStepSelect}
      parent={parent}
      step={step}
      steps={FINE_ROUND_STEPS.map((id) => ({ id, label: t(`wizard.steps.${id}`) }))}
      testId="fine-round-wizard"
      title={t('start')}
    >
      {children}
    </WizardFrame>
  );
}
