import { useRef } from 'react';
import { PaymentDialog } from '../../../components/checkout/PaymentDialog';
import { createFeatureRouteApi } from '../../../route-trees';
import { PayPage } from '../components/PayPage';
import { usePayLink } from '../hooks/usePayLink';
import type { PublicPayRouter } from '../routes';

const payRoute = createFeatureRouteApi<PublicPayRouter>()('/public/pay/$id');

export function PublicPayView() {
  const { id } = payRoute.useParams();
  return <PayLink key={id} uuid={id} />;
}

export function PayLink({ uuid }: { uuid: string }) {
  const { state, problem, isStarting, isChecking, pay, check, form } = usePayLink(uuid);
  const payButton = useRef<HTMLButtonElement>(null);
  return (
    <>
      <PayPage
        isChecking={isChecking}
        isStarting={isStarting}
        onCheck={() => void check()}
        onPay={() => void pay()}
        payButton={payButton}
        problem={problem}
        state={state}
      />
      {form ? <PaymentDialog {...form} focus={() => payButton.current?.focus()} /> : null}
    </>
  );
}
