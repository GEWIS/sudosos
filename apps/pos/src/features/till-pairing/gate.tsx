import type { ReactNode } from 'react';
import { TillView } from './views/TillView';

export function TillGate({ children }: { children: ReactNode }) {
  return <TillView>{children}</TillView>;
}
