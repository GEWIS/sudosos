import { TermsOfServiceGate } from '@sudosos/auth';
import { DocumentTitle, PageHeader } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export function TosGateView() {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-6">
      <DocumentTitle name={t('shell.tos.title')} />
      <PageHeader title={t('shell.tos.title')} />
      <TermsOfServiceGate />
    </div>
  );
}
