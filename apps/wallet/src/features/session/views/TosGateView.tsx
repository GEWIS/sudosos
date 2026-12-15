import { TermsOfServiceGate } from '@sudosos/auth';
import { PageHeader } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

/** The terms read as one document; `TermsOfServiceGate` pins the accept controls to the bottom. */
export function TosGateView() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('session.tos.title')} description={t('session.tos.description')} />
      <TermsOfServiceGate />
    </div>
  );
}
