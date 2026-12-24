import type { InvoiceResponse } from '@sudosos/api';
import { Alert, Button } from '@sudosos/ui';
import { CheckCircle2, Download, Send } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { canCancelInvoice, nextStates } from '../../hooks/invoice-state.pure';
import type { InvoiceErrorKey } from '../../hooks/detail.pure';
import type { InvoicePdfControl } from '../../hooks/useInvoicePdf';
import { InvoiceStateBadge } from '../InvoiceStateBadge';
import { CancelInvoiceDialog } from './CancelInvoiceDialog';

export type InvoiceAction = 'save' | 'state' | 'cancel';

const STATE_ICONS = { SENT: Send, PAID: CheckCircle2 };

export interface InvoiceHeaderProps {
  invoice: InvoiceResponse;
  canUpdate: boolean;
  canDelete: boolean;
  dirty: boolean;
  busy: InvoiceAction | null;
  pdf: InvoicePdfControl;
  actionError: InvoiceErrorKey | null;
  onChangeState: (state: 'SENT' | 'PAID') => void;
  onCancel: () => Promise<boolean>;
}

export function InvoiceHeader({
  invoice,
  canUpdate,
  canDelete,
  dirty,
  busy,
  pdf,
  actionError,
  onChangeState,
  onCancel,
}: InvoiceHeaderProps) {
  const { t } = useTranslation();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const state = invoice.currentState.state;
  const transitions = canUpdate ? nextStates(state) : [];
  const cancellable = canDelete && canCancelInvoice(state);
  const locked = dirty || busy !== null;
  const status = pdf.pending
    ? t(`invoices.detail.pdf.${pdf.pending}`)
    : dirty && (transitions.length > 0 || cancellable)
      ? t('invoices.detail.actions.saveFirst')
      : '';

  return (
    <div className="flex shrink-0 flex-col gap-2">
      <header className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-start lg:gap-x-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 lg:min-h-10 lg:flex-1 lg:basis-72">
          <h1
            className="min-w-0 text-2xl font-bold leading-tight tracking-[-0.025em] break-words text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-3xl"
            ref={headingRef}
            tabIndex={-1}
          >
            {invoice.reference || `#${invoice.id}`}
          </h1>
          <InvoiceStateBadge state={state} />
        </div>
        <div className="flex max-w-full shrink-0 flex-col gap-1 lg:ml-auto lg:items-end">
          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            <Button
              disabled={pdf.pending !== null}
              onClick={() => void pdf.download(invoice.id)}
              variant="outline"
            >
              <Download aria-hidden="true" className="size-4" />
              {t('invoices.detail.actions.download')}
            </Button>
            {transitions.map((next, index) => {
              const Icon = STATE_ICONS[next];
              return (
                <Button
                  disabled={locked}
                  key={next}
                  onClick={() => onChangeState(next)}
                  variant={index === 0 ? 'primary' : 'outline'}
                >
                  <Icon aria-hidden="true" className="size-4" />
                  {t(`invoices.detail.actions.mark.${next}`)}
                </Button>
              );
            })}
            {canDelete ? (
              <CancelInvoiceDialog
                cancellable={cancellable}
                disabled={locked}
                fallbackFocusRef={headingRef}
                invoice={invoice}
                onConfirm={onCancel}
                pending={busy === 'cancel'}
              />
            ) : null}
          </div>
          <p className="min-h-4 text-xs text-muted-foreground" role="status">
            {status}
          </p>
        </div>
      </header>
      {actionError ? (
        <Alert variant="destructive">{t(`invoices.detail.errors.${actionError}`)}</Alert>
      ) : null}
      {pdf.error ? (
        <Alert variant="destructive">{t(`invoices.detail.pdf.errors.${pdf.error}`)}</Alert>
      ) : null}
    </div>
  );
}
