import { createContext, useContext, type ReactNode } from 'react';

const CoveredContext = createContext(false);

export function useIsCovered(): boolean {
  return useContext(CoveredContext);
}

export function Coverable({ covered, children }: { covered: boolean; children: ReactNode }) {
  const isCovered = useIsCovered() || covered;
  return (
    <div className={covered ? undefined : 'contents'} hidden={covered} inert={covered}>
      <CoveredContext.Provider value={isCovered}>{children}</CoveredContext.Provider>
    </div>
  );
}
