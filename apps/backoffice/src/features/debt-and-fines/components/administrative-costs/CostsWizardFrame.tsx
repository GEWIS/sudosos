import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useScreenCrumb } from '../../hooks/useScreenCrumb';
import { WizardFrame } from '../shared/WizardFrame';

export const COSTS_STEPS = ['notification', 'handout', 'confirm'] as const;
export type CostsStep = (typeof COSTS_STEPS)[number];

export interface CostsWizardFrameProps {
  step: CostsStep;
  locked?: boolean;
  onStepSelect: (step: CostsStep) => void;
  children: ReactNode;
}

export function CostsWizardFrame({
  step,
  locked = false,
  onStepSelect,
  children,
}: CostsWizardFrameProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const parent = useScreenCrumb('administrative-costs', 'handed-out');
  return (
    <WizardFrame
      fit={step !== 'confirm'}
      locked={locked}
      onStepSelect={onStepSelect}
      parent={parent}
      step={step}
      steps={COSTS_STEPS.map((id) => ({ id, label: t(`administrativeCosts.wizard.steps.${id}`) }))}
      testId="administrative-costs-wizard"
      title={t('administrativeCosts.start')}
    >
      {children}
    </WizardFrame>
  );
}
