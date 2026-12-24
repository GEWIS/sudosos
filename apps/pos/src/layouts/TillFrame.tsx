import { PosWaveBackdrop } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useIsCovered } from './covered';

export function TillFrame({ children }: { children: ReactNode }) {
  const covered = useIsCovered();
  return (
    <div className="relative flex h-dvh overflow-hidden bg-background p-5">
      <PosWaveBackdrop className="pointer-events-none absolute inset-y-0 right-0 h-full w-2/5" />
      <main
        className="relative flex flex-1 items-center justify-center overflow-y-auto rounded-lg bg-card p-8 text-card-foreground shadow-lg"
        data-sudosos-till-card={covered ? undefined : ''}
      >
        {children}
      </main>
    </div>
  );
}
