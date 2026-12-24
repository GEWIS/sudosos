import { Check } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

export interface StepperStep {
  id: string;
  label: string;
}

export interface StepperProps extends Omit<ComponentProps<'nav'>, 'children'> {
  steps: readonly StepperStep[];
  currentId: string;
  label: string;
  completedLabel: string;
  onStepSelect?: (id: string) => void;
}

export function Stepper({
  steps,
  currentId,
  label,
  completedLabel,
  onStepSelect,
  className,
  ...props
}: StepperProps) {
  const currentIndex = steps.findIndex(({ id }) => id === currentId);

  return (
    <nav aria-label={label} className={className} {...props}>
      <ol className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {steps.map((step, index) => {
          const completed = index < currentIndex;
          const current = index === currentIndex;
          const content = (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  'grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold tabular-nums',
                  current && 'border-primary bg-primary text-primary-foreground',
                  completed && 'border-success/40 bg-success-bg text-success',
                  !current && !completed && 'border-border bg-card text-muted-foreground',
                )}
              >
                {completed ? <Check className="size-4" /> : index + 1}
              </span>
              <span
                className={cn(
                  'text-sm font-medium',
                  current ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {step.label}
                {completed ? <span className="sr-only"> ({completedLabel})</span> : null}
              </span>
            </>
          );
          return (
            <li
              aria-current={current ? 'step' : undefined}
              className="flex items-center gap-3"
              key={step.id}
            >
              {index > 0 ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    'hidden h-px w-8 sm:block',
                    index <= currentIndex ? 'bg-success/50' : 'bg-border',
                  )}
                />
              ) : null}
              {completed && onStepSelect ? (
                <button
                  className="flex cursor-pointer items-center gap-2 rounded-full pr-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  onClick={() => onStepSelect(step.id)}
                  type="button"
                >
                  {content}
                </button>
              ) : (
                <span className="flex items-center gap-2 pr-2">{content}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
