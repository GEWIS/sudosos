import { PosWaveBackdrop, SeasonalDecor } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useIsCovered } from './covered';

export function TillFrame({ children }: { children: ReactNode }) {
  const covered = useIsCovered();
  return (
    <div className="relative flex h-dvh overflow-hidden bg-background p-5">
      <PosWaveBackdrop className="pointer-events-none absolute inset-y-0 right-0 h-full w-2/5" />
      <SeasonalDecor className="inset-x-7 top-2 h-3 w-[calc(100%-3.5rem)] text-card" part="cap" />
      <main
        className="group/till relative isolate flex flex-1 items-center justify-center overflow-y-auto rounded-lg bg-card p-8 text-card-foreground shadow-lg"
        data-sudosos-till-card={covered ? undefined : ''}
      >
        <SeasonalDecor
          className="-z-10 group-has-[[data-till-banner]]/till:bottom-[155px]"
          part="scene"
        />
        {children}
      </main>
    </div>
  );
}
