import { RadioGroup as RadixRadioGroup } from 'radix-ui';
import { useId, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface RadioGroupOption<Value extends string> {
  value: Value;
  label: ReactNode;
}

export type RadioGroupProps<Value extends string> = {
  value: Value | null;
  onValueChange: (value: Value) => void;
  options: readonly RadioGroupOption<Value>[];
  pending?: boolean;
  disabled?: boolean;
  describedBy?: string;
  className?: string;
} & ({ legend: string; labelledBy?: never } | { labelledBy: string; legend?: never });

export function RadioGroup<Value extends string>({
  value,
  onValueChange,
  options,
  pending = false,
  disabled = false,
  describedBy,
  legend,
  labelledBy,
  className,
}: RadioGroupProps<Value>) {
  const id = useId();
  return (
    <RadixRadioGroup.Root
      aria-busy={pending || undefined}
      aria-describedby={describedBy}
      aria-label={legend}
      aria-labelledby={labelledBy}
      className={cn('grid gap-1', className)}
      disabled={disabled}
      onValueChange={(next) => {
        if (pending) return;
        const option = options.find((candidate) => candidate.value === next);
        if (option) onValueChange(option.value);
      }}
      value={value ?? ''}
    >
      {options.map((option, index) => (
        <label
          className={cn(
            'flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-0 has-[:focus-visible]:outline-ring has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:disabled]:hover:bg-transparent',
            pending && 'cursor-progress',
          )}
          htmlFor={`${id}-${index}`}
          key={option.value}
        >
          <RadixRadioGroup.Item
            aria-disabled={pending || undefined}
            className="grid size-5 shrink-0 place-items-center rounded-full border-2 border-muted-foreground bg-card outline-none data-[state=checked]:border-foreground"
            id={`${id}-${index}`}
            value={option.value}
          >
            <RadixRadioGroup.Indicator
              className={cn('block size-2.5 rounded-full bg-foreground', pending && 'motion-safe:animate-pulse')}
            />
          </RadixRadioGroup.Item>
          <span className="leading-6">{option.label}</span>
        </label>
      ))}
    </RadixRadioGroup.Root>
  );
}
