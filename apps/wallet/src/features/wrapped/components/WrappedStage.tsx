import type { ReactNode } from 'react';

export function WrappedStage({ children }: { children: ReactNode }) {
  return (
    <div className="wrapped-tone-plum flex h-dvh w-full items-center justify-center bg-wrapped-surface sm:p-6">
      <div className="size-full overflow-hidden sm:aspect-[9/16] sm:max-h-[54rem] sm:w-auto sm:rounded-[2rem]">{children}</div>
    </div>
  );
}
