import { LiveProvider, TillProvider, useSession, useTill } from '@sudosos/api';
import { isGewisTheme, useApplySeason, useApplyTheme, type GewisTheme } from '@sudosos/ui';
import { Outlet } from '@tanstack/react-router';
import type { ComponentType, ReactNode } from 'react';

const DEFAULT_TILL_THEME: GewisTheme = 'sudosos-red';

function TillThemeSync() {
  const { posSession, pointOfSale } = useTill();
  const theme: GewisTheme | null =
    pointOfSale !== null
      ? isGewisTheme(pointOfSale.theme)
        ? pointOfSale.theme
        : DEFAULT_TILL_THEME
      : posSession.state === 'unpaired'
        ? DEFAULT_TILL_THEME
        : null;
  useApplyTheme(theme);
  return null;
}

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
  useApplySeason();
  const gated = gates.reduceRight<ReactNode>(
    (inner, Gate) => <Gate>{inner}</Gate>,
    children,
  );
  return (
    <div className="min-h-screen bg-background text-foreground">
      <LiveProvider token={token}>
        <TillProvider>
          <TillThemeSync />
          {gated}
        </TillProvider>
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
