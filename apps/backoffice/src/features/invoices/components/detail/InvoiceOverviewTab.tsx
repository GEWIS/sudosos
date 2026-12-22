import { InvoiceEditForm, type InvoiceEditFormProps } from './InvoiceEditForm';
import { InvoiceSummaryCard, type InvoiceSummaryCardProps } from './InvoiceSummaryCard';

export type InvoiceOverviewTabProps = InvoiceEditFormProps & InvoiceSummaryCardProps;

export function InvoiceOverviewTab({
  invoice,
  canLookUp,
  recipientTrail,
  ...form
}: InvoiceOverviewTabProps) {
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <InvoiceEditForm {...form} />
      <InvoiceSummaryCard canLookUp={canLookUp} invoice={invoice} recipientTrail={recipientTrail} />
    </div>
  );
}
