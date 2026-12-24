import { LiveProvider, TillProvider, useSession } from '@sudosos/api';
import { Outlet } from '@tanstack/react-router';
import type { ComponentType, ReactNode } from 'react';

interface FeatureGateModule {
  TillGate?: ComponentType<{ children: ReactNode }>;
}

const gateModules = import.meta.glob<FeatureGateModule>('../features/*/gate.tsx', {
  eager: true,
});

const gates = Object.values(gateModules)
  .map((mod) => mod.TillGate)
  .filter((gate): gate is ComponentType<{ children: ReactNode }> => gate !== undefined);

export function TillShell({ children }: { children: ReactNode }) {
  const { token } = useSession();
  const gated = gates.reduceRight<ReactNode>(
    (inner, Gate) => <Gate>{inner}</Gate>,
    children,
  );
  return (
    <div className="min-h-screen bg-background text-foreground">
      <LiveProvider token={token}>
        <TillProvider>{gated}</TillProvider>
      </LiveProvider>
    </div>
  );
}

export function TillLayout() {
  return (
    <TillShell>
      <Outlet />
    </TillShell>
  );
}
