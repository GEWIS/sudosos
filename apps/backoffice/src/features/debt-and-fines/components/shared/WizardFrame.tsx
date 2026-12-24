import { cn, PageHeader, Stepper } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../../layouts/BackofficeBreadcrumb';
import type { DebtTab } from '../../hooks/access.pure';

export interface WizardFrameProps<TStep extends string> {
  testId: string;
  title: string;
  parent: { label: string; tab: DebtTab };
  steps: readonly { id: TStep; label: string }[];
  step: TStep;
  fit: boolean;
  locked: boolean;
  onStepSelect: (step: TStep) => void;
  children: ReactNode;
}

export function WizardFrame<TStep extends string>({
  testId,
  title,
  parent,
  steps,
  step,
  fit,
  locked,
  onStepSelect,
  children,
}: WizardFrameProps<TStep>) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.common.wizard' });
  return (
    <div
      className={cn('flex flex-col gap-4', fit && 'lg:min-h-0 lg:flex-1')}
      data-testid={testId}
      data-viewport-fit={fit ? '' : undefined}
    >
      <div className="grid shrink-0 gap-2">
        <BackofficeBreadcrumb
          current={title}
          fallback={{ label: parent.label, to: '/debt-and-fines', search: { tab: parent.tab } }}
        />
        <PageHeader title={title} />
      </div>
      <Stepper
        className="shrink-0 self-center"
        completedLabel={t('stepDone')}
        currentId={step}
        label={t('progress')}
        onStepSelect={
          locked
            ? undefined
            : (id) => {
                const target = steps.find((candidate) => candidate.id === id);
                if (target) onStepSelect(target.id);
              }
        }
        steps={steps}
      />
      {children}
    </div>
  );
}
