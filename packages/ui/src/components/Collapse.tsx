import { useState, type ComponentProps, type TransitionEvent } from 'react';
import { cn } from '../lib/cn';

export const collapseEase = 'ease-[cubic-bezier(0.32,0.72,0,1)]';

export interface CollapseProps extends ComponentProps<'div'> {
  open: boolean;
}

export function Collapse({ open, className, children, ...props }: CollapseProps) {
  const [present, setPresent] = useState(open);
  const [openedOnMount, setOpenedOnMount] = useState(open);
  if (open && !present) setPresent(true);
  if (!open && openedOnMount) setOpenedOnMount(false);
  if (!present) return null;

  function unmountWhenClosed(event: TransitionEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget && !open) setPresent(false);
  }

  return (
    <div
      className={cn(
        'grid transition-[grid-template-rows] motion-reduce:duration-[1ms]',
        !openedOnMount && 'starting:grid-rows-[0fr]',
        collapseEase,
        open ? 'grid-rows-[1fr] duration-[450ms]' : 'grid-rows-[0fr] duration-300',
      )}
      data-collapse={open ? 'open' : 'closed'}
      inert={!open}
      onTransitionCancel={unmountWhenClosed}
      onTransitionEnd={unmountWhenClosed}
    >
      <div className="min-h-0 overflow-hidden">
        <div
          className={cn(
            'transition-[opacity,translate] motion-reduce:duration-[1ms]',
            !openedOnMount && 'starting:-translate-y-1.5 starting:opacity-0',
            collapseEase,
            open ? 'translate-y-0 opacity-100 delay-75 duration-[400ms]' : '-translate-y-1.5 opacity-0 duration-200',
            className,
          )}
          {...props}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
