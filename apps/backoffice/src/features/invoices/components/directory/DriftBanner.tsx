import type { InvoiceDriftResponse } from '@sudosos/api';
import { Alert, Button, cn, Collapse } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';

export interface DriftBannerProps {
  drift: readonly InvoiceDriftResponse[];
  trail: readonly BreadcrumbCrumb[];
}

export function DriftBanner({ drift, trail }: DriftBannerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (drift.length === 0) return null;

  return (
    <Alert
      className="shrink-0 py-2 [&>div]:min-w-0 [&>div]:flex-1 [&>svg]:mt-2"
      data-testid="invoices-drift"
      variant="warning"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{t('invoices.drift.title', { count: drift.length })}</span>
        <Button
          aria-controls={listId}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          size="sm"
          type="button"
          variant="ghost"
        >
          {open ? t('invoices.drift.hide') : t('invoices.drift.show')}
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'size-4 transition-transform motion-reduce:transition-none',
              open && 'rotate-180',
            )}
          />
        </Button>
      </div>
      <div id={listId}>
        <Collapse open={open}>
          <ul className="flex max-h-32 flex-wrap gap-x-4 gap-y-1 overflow-y-auto p-1">
            {drift.map(({ invoice }) => (
              <li className="min-w-0 max-w-full" key={invoice.id}>
                <Link
                  className="block truncate font-medium underline underline-offset-4 hover:text-accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  params={{ invoiceId: String(invoice.id) }}
                  state={breadcrumbLinkState(trail)}
                  title={invoice.reference}
                  to="/invoices/$invoiceId"
                >
                  {invoice.reference || `#${invoice.id}`}
                </Link>
              </li>
            ))}
          </ul>
        </Collapse>
      </div>
    </Alert>
  );
}
