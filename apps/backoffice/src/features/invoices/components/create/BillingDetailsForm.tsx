import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, Label } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';
import type { CreateInvoiceFormValues } from '../../hooks/forms.pure';
import { InvoiceFields } from '../InvoiceFields';

export interface InvoiceAccountSettings {
  userId: number;
  canSave: boolean;
  save: boolean;
  trail: readonly BreadcrumbCrumb[];
  onSaveChange: (save: boolean) => void;
}

export interface BillingDetailsFormProps {
  form: UseFormReturn<CreateInvoiceFormValues>;
  account: InvoiceAccountSettings | null;
  loadFailed: boolean;
  onRetry: () => void;
  latestReference?: string | null;
}

export function BillingDetailsForm({
  form,
  account,
  loadFailed,
  onRetry,
  latestReference,
}: BillingDetailsFormProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'invoices.create.details' });
  const { t: tRoot } = useTranslation();
  const id = useId();
  const trimmedReference = latestReference?.trim() ?? '';
  const referenceHint = trimmedReference
    ? t('latestReference', { reference: trimmedReference })
    : null;

  return (
    <Card data-testid="billing-card">
      <CardHeader className="pb-3">
        <CardTitle>{t('title')}</CardTitle>
      </CardHeader>
      <CardContent className="pb-5">
        <form className="space-y-4" noValidate onSubmit={(event) => event.preventDefault()}>
          {loadFailed ? (
            <Alert variant="warning">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>{t('defaultsError')}</span>
                <Button onClick={onRetry} size="sm" variant="outline">
                  {tRoot('invoices.actions.retry')}
                </Button>
              </div>
            </Alert>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <InvoiceFields form={form} maskDate referenceHint={referenceHint} />
          </div>
          {account ? (
            <div className="flex flex-col gap-2 border-t border-border/70 pt-3">
              <div className="flex items-start gap-2">
                <Checkbox
                  aria-describedby={`${id}-hint`}
                  checked={account.save}
                  disabled={!account.canSave}
                  id={`${id}-save`}
                  onCheckedChange={(checked) => account.onSaveChange(checked === true)}
                />
                <div className="flex flex-col gap-0.5">
                  <Label htmlFor={`${id}-save`}>{t('saveDefaults')}</Label>
                  <p className="text-xs text-muted-foreground" id={`${id}-hint`}>
                    {t('saveHint')}
                  </p>
                </div>
              </div>
              <Link
                className="self-start text-sm text-accent-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                params={{ userId: String(account.userId) } as never}
                search={{ tab: 'invoicing' } as never}
                state={breadcrumbLinkState(account.trail)}
                to={'/users/$userId' as never}
              >
                {t('settings')}
              </Link>
            </div>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}
