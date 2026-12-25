import type { PointOfSaleWithContainersResponse, TillParting, TillPerson } from '@sudosos/api';
import type { ComponentType } from 'react';

export interface TillWorkspaceProps {
  pointOfSale: PointOfSaleWithContainersResponse;
  person: TillPerson | null;
  requestSignIn: () => void;
  leave: (parting?: TillParting) => void;
  openSettings: () => void;
  openLinkCard: () => void;
  openDiagnostics?: () => void;
}

interface FeatureWorkspaceModule {
  TillWorkspace?: ComponentType<TillWorkspaceProps>;
}

const workspaceModules = import.meta.glob<FeatureWorkspaceModule>('../features/*/workspace.tsx', {
  eager: true,
});

const [featureWorkspace] = Object.values(workspaceModules).flatMap(
  ({ TillWorkspace }) => TillWorkspace ?? [],
);
if (!featureWorkspace) throw new Error('No feature exports a TillWorkspace from its workspace.tsx');

export const FeatureWorkspace = featureWorkspace;
