import { Switch as RadixSwitch } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

export type SwitchProps = ComponentProps<typeof RadixSwitch.Root> & { pending?: boolean };

export function Switch({ className, pending = false, onClick, ...props }: SwitchProps) {
  return (
    <RadixSwitch.Root
      aria-busy={pending || undefined}
      aria-disabled={pending || undefined}
      className={cn(
        'peer relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-transparent bg-border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress data-[state=checked]:bg-primary before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-[\'\']',
        pending && 'motion-safe:animate-pulse',
        className,
      )}
      onClick={(event) => {
        onClick?.(event);
        if (pending) event.preventDefault();
      }}
      {...props}
    >
      <RadixSwitch.Thumb className="pointer-events-none block size-5 translate-x-0.5 rounded-full bg-card shadow transition-transform data-[state=checked]:translate-x-[22px]" />
    </RadixSwitch.Root>
  );
}
