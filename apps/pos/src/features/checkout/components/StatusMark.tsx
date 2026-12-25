import { cn } from '@sudosos/ui';
import { CreditCard, LoaderCircle } from 'lucide-react';

export type StatusMarkStatus = 'busy' | 'waiting' | 'success' | 'failure';

export interface StatusMarkProps {
  status: StatusMarkStatus;
}

const discClass: Record<StatusMarkStatus, string> = {
  busy: 'border-border bg-muted text-muted-foreground',
  waiting: 'border-border bg-muted text-foreground',
  success: 'border-success bg-success/10 text-success',
  failure: 'border-destructive bg-destructive/10 text-destructive',
};

const strokeClass =
  'motion-safe:animate-[sudosos-mark-draw_var(--duration-spring)_var(--ease-fluid)_both]';

function OutcomeGlyph({ status }: { status: 'success' | 'failure' }) {
  const strokes =
    status === 'success' ? ['M19 33.5L28.5 43L46 23.5'] : ['M22 22L42 42', 'M42 22L22 42'];
  return (
    <svg
      className="size-16"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="4.5"
      viewBox="0 0 64 64"
    >
      {strokes.map((path, index) => (
        <path
          className={cn(
            strokeClass,
            index === 0 ? '[animation-delay:80ms]' : '[animation-delay:180ms]',
          )}
          d={path}
          key={path}
          pathLength={1}
          strokeDasharray="1 2"
        />
      ))}
    </svg>
  );
}

function Glyph({ status }: StatusMarkProps) {
  switch (status) {
    case 'busy':
      return <LoaderCircle className="size-10 motion-safe:animate-spin" />;
    case 'waiting':
      return <CreditCard className="size-10 motion-safe:animate-pulse" />;
    case 'success':
    case 'failure':
      return <OutcomeGlyph key={status} status={status} />;
  }
}

export function StatusMark({ status }: StatusMarkProps) {
  const isOutcome = status === 'success' || status === 'failure';
  return (
    <span
      aria-hidden="true"
      className="relative grid size-20 shrink-0 place-items-center motion-safe:animate-[sudosos-mark-in_var(--duration-spring)_var(--ease-spring)]"
      data-status={status}
      data-testid="status-mark"
    >
      {isOutcome ? (
        <span
          className={cn(
            'pointer-events-none absolute inset-0 rounded-full motion-safe:animate-[sudosos-mark-halo_700ms_var(--ease-fluid)_both] motion-reduce:hidden',
            status === 'success' ? 'bg-success/20' : 'bg-destructive/20',
          )}
          key={status}
        />
      ) : null}
      <span
        className={cn(
          'relative grid size-20 place-items-center rounded-full border-2 transition-colors duration-300 ease-out motion-reduce:transition-none',
          discClass[status],
        )}
      >
        <Glyph status={status} />
      </span>
    </span>
  );
}
