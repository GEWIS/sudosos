import type { PointOfSaleWithContainersResponse, TillPerson } from '@sudosos/api';
import type { ComponentType, ReactNode } from 'react';

export interface TillWorkspaceProps {
  pointOfSale: PointOfSaleWithContainersResponse;
  person: TillPerson | null;
  requestSignIn: () => void;
  leave: () => void;
  openSettings: () => void;
  openLinkCard: () => void;
}

interface FeatureWorkspaceModule {
  TillWorkspace?: ComponentType<TillWorkspaceProps>;
}

const workspaceModules = import.meta.glob<FeatureWorkspaceModule>('../features/*/workspace.tsx', {
  eager: true,
});

export const FeatureWorkspace = Object.values(workspaceModules)
  .map((mod) => mod.TillWorkspace)
  .find((workspace) => workspace !== undefined);

export function Coverable({ covered, children }: { covered: boolean; children: ReactNode }) {
  return (
    <div className={covered ? undefined : 'contents'} hidden={covered} inert={covered}>
      {children}
    </div>
  );
}
