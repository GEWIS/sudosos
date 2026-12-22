import { PageHeader } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../layouts/BackofficeBreadcrumb';

export function InvoiceCreateView() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <BackofficeBreadcrumb fallback={{ label: t('invoices.title'), to: '/invoices' }} />
      <PageHeader title={t('invoices.create.title')} />
    </div>
  );
}
