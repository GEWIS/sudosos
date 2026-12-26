import { DocumentTitle } from '@sudosos/ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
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
  const { t } = useTranslation(undefined, { keyPrefix: 'public-pay' });
  const payButton = useRef<HTMLButtonElement>(null);
  return (
    <>
      <DocumentTitle name={t('title')} />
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
