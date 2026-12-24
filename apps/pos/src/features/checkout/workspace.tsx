import { useIsCovered } from '../../layouts/covered';
import type { TillWorkspaceProps } from '../../layouts/workspace';
import { CardGuard } from './components/CardGuard';
import { useCheckout } from './hooks/useCheckout';
import { CheckoutView } from './views/CheckoutView';

export function TillWorkspace(props: TillWorkspaceProps) {
  const checkout = useCheckout(props);
  const isCovered = useIsCovered();
  return (
    <>
      {isCovered ? null : <CardGuard />}
      <CheckoutView {...props} checkout={checkout} />
    </>
  );
}
