import { zodResolver } from '@hookform/resolvers/zod';
import type { DebtReportFigures, DebtReportKind } from '@sudosos/api';
import { Alert, Button, FormField } from '@sudosos/ui';
import { useId } from 'react';
import { useForm } from 'react-hook-form';
import { Archive, Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DateField } from '../../../../lib/DateField';
import { formatDateTime, isoToAmsterdamLocal, type DebtErrorKey } from '../../hooks/debt.pure';
import {
  referenceFormSchema,
  reportFromText,
  type ReferenceFormValues,
  type ReportPeriodDraft,
  type ReportPeriodProblem,
} from '../../hooks/report-form.pure';
import { ActionNotice } from '../shared/ActionNotice';
import { ReferenceField } from './ReferenceField';
import { ReportFigures } from './ReportFigures';

export type ReportPreviewState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; error: DebtErrorKey }
  | { status: 'loaded'; figures: DebtReportFigures };

export interface PreviewReportContentProps {
  kind: DebtReportKind;
  draft: ReportPeriodDraft;
  problem: ReportPeriodProblem | null;
  lastEnd: string | null;
  openedAt: string;
  preview: ReportPreviewState;
  canStore: boolean;
  storing: boolean;
  storeError: DebtErrorKey | null;
  onDraftChange: (draft: ReportPeriodDraft) => void;
  onPreview: () => void;
  onStore: (reference: string) => void;
}

export function PreviewReportContent({
  kind,
  draft,
  problem,
  lastEnd,
  openedAt,
  preview,
  canStore,
  storing,
  storeError,
  onDraftChange,
  onPreview,
  onStore,
}: PreviewReportContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const id = useId();
  const form = useForm<ReferenceFormValues>({
    resolver: zodResolver(referenceFormSchema),
    defaultValues: { reference: '' },
  });

  return (
    <div className="grid gap-4">
      <form
        className="grid gap-3"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onPreview();
        }}
      >
        <fieldset className="grid items-start gap-4 sm:grid-cols-2" disabled={storing}>
          <FormField
            description={
              lastEnd
                ? t('reports.preview.afterReport', {
                    time: formatDateTime(lastEnd, i18n.language),
                  })
                : t('reports.preview.firstReport')
            }
            id={`${id}-from`}
            label={t('reports.preview.from')}
          >
            <DateField
              disabled={storing}
              label={t('reports.preview.from')}
              max={isoToAmsterdamLocal(openedAt)}
              onValueChange={(from) => onDraftChange({ ...draft, from })}
              required
              value={reportFromText(draft, lastEnd)}
              withTime
            />
          </FormField>
          <FormField
            description={t(
              draft.until === null ? 'reports.preview.untilNow' : 'reports.preview.untilEarlier',
            )}
            id={`${id}-until`}
            label={t('reports.preview.until')}
            labelAction={
              draft.until === null ? undefined : (
                <Button
                  className="h-3.5 text-xs leading-none"
                  onClick={() => onDraftChange({ ...draft, until: null })}
                  type="button"
                  variant="link"
                >
                  {t('reports.preview.useNow')}
                </Button>
              )
            }
          >
            <DateField
              data-proof-mask={draft.until === null ? '' : undefined}
              disabled={storing}
              label={t('reports.preview.until')}
              max={isoToAmsterdamLocal(openedAt)}
              onValueChange={(until) => onDraftChange({ ...draft, until })}
              required
              value={
                draft.until ??
                isoToAmsterdamLocal(preview.status === 'loaded' ? preview.figures.toDate : openedAt)
              }
              withTime
            />
          </FormField>
          <Button
            className="sm:col-span-2 sm:justify-self-end"
            disabled={preview.status === 'loading'}
            type="submit"
            variant={canStore && preview.status === 'loaded' ? 'outline' : 'primary'}
          >
            <Eye aria-hidden="true" className="size-4" />
            {t('reports.preview.show')}
          </Button>
        </fieldset>
        {problem ? (
          <p className="text-sm text-destructive" role="alert">
            {t(`reports.preview.problems.${problem}`)}
          </p>
        ) : null}
      </form>

      {preview.status === 'error' ? (
        <Alert variant="destructive">
          {preview.error === 'network'
            ? t('reports.preview.loadError')
            : t(`errors.${preview.error}`)}
        </Alert>
      ) : null}

      {preview.status === 'loading' || preview.status === 'loaded' ? (
        <>
          <div className="grid gap-2">
            <ReportFigures
              figures={preview.status === 'loaded' ? preview.figures : undefined}
              kind={kind}
            />
            <p className="text-sm text-muted-foreground">{t('reports.preview.note')}</p>
          </div>
          {canStore ? (
            <form
              className="grid gap-3 border-t border-border pt-4"
              noValidate
              onSubmit={(event) =>
                void form.handleSubmit(({ reference }) => onStore(reference))(event)
              }
            >
              <ReferenceField form={form} id={`${id}-reference`} />
              <ActionNotice
                points={[t(`reports.preview.consequence.${kind}`), t('reports.preview.frozen')]}
              />
              {storeError ? <Alert variant="destructive">{t(`errors.${storeError}`)}</Alert> : null}
              <div className="flex justify-end">
                <Button disabled={storing || preview.status === 'loading'} type="submit">
                  <Archive aria-hidden="true" className="size-4" />
                  {storing ? t('common.working') : t('reports.preview.store')}
                </Button>
              </div>
            </form>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
