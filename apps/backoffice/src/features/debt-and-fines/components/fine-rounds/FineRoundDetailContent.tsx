import type { FineHandoutEventResponse, FineResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  formatMoney,
  Money,
  Skeleton,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { BellRing, Trash2 } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BackofficeBreadcrumb } from '../../../../layouts/BackofficeBreadcrumb';
import {
  breadcrumbLinkState,
  extendBreadcrumbTrail,
  type BreadcrumbCrumb,
} from '../../../../layouts/breadcrumb.pure';
import {
  DetailPage,
  DetailPageFailed,
  DetailPageUnavailable,
  DetailTitleSkeleton,
  type DetailAction,
} from '../../../../lib/DetailPage';
import {
  formatDateTime,
  formatUserName,
  moneyLocale,
  type DebtErrorKey,
} from '../../hooks/debt.pure';
import { useScreenCrumb } from '../../hooks/useScreenCrumb';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { Amount } from '../shared/Amount';
import { DebtListCard } from '../shared/DebtListCard';
import { ReportedMark } from '../shared/ReportedMark';

export interface FineRoundWarnings {
  unsentCount: number;
  sent: boolean;
  busy: boolean;
  error: DebtErrorKey | null;
  onSend: () => void;
}

export interface FineRoundDeletion {
  busy: boolean;
  error: DebtErrorKey | null;
  onDeleteFine: (id: number) => Promise<boolean>;
  onDeleteRound: () => Promise<boolean>;
  onReset: () => void;
}

export interface FineRoundDetailReadyProps {
  state: 'ready';
  round: FineHandoutEventResponse;
  trail: readonly BreadcrumbCrumb[];
  canDelete: boolean;
  canOpenUsers: boolean;
  skippedCount: number;
  warnings: FineRoundWarnings;
  deletion: FineRoundDeletion;
}

export type FineRoundDetailContentProps =
  | FineRoundDetailReadyProps
  | { state: 'loading'; canDelete: boolean }
  | { state: 'notFound' | 'noAccess' }
  | { state: 'failed'; onRetry: () => void };

type DeleteTarget = { type: 'round' } | { type: 'fine'; fine: FineResponse };

function UnavailableRound(
  props: Extract<FineRoundDetailContentProps, { state: 'notFound' | 'noAccess' | 'failed' }>,
) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const fallback = useScreenCrumb('debt-and-fines', 'rounds');
  const breadcrumb = (
    <BackofficeBreadcrumb current={t('fineRounds.detail.fallbackTitle')} fallback={fallback} />
  );
  if (props.state === 'failed') {
    return (
      <DetailPageFailed
        breadcrumb={breadcrumb}
        message={t('fineRounds.detail.failed')}
        onRetry={props.onRetry}
        title={t('fineRounds.detail.fallbackTitle')}
      />
    );
  }
  return (
    <DetailPageUnavailable
      back={
        <Button asChild variant="outline">
          <Link search={fallback.search as never} to={fallback.to}>
            {t('fineRounds.detail.backToList')}
          </Link>
        </Button>
      }
      breadcrumb={breadcrumb}
      description={t(`fineRounds.detail.${props.state}.description`)}
      title={t(`fineRounds.detail.${props.state}.title`)}
    />
  );
}

function SummaryItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-1">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="flex min-h-5 items-center text-sm font-medium tabular-nums">{children}</dd>
    </div>
  );
}

function RoundPage(
  props: FineRoundDetailReadyProps | Extract<FineRoundDetailContentProps, { state: 'loading' }>,
) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'debt-and-fines' });
  const [target, setTarget] = useState<DeleteTarget | null>(null);
  const reasonId = useId();
  const fallback = useScreenCrumb('debt-and-fines', 'rounds');
  const locale = moneyLocale(i18n.language);
  const { canDelete } = props;
  const ready = props.state === 'ready' ? props : null;
  const round = ready?.round;
  const title = round
    ? t('fineRounds.detail.title', { time: formatDateTime(round.createdAt, i18n.language) })
    : undefined;
  const value = (content: ReactNode, skeleton: string) =>
    round ? content : <Skeleton className={`h-5 ${skeleton}`} />;
  const actions: DetailAction[] = canDelete
    ? [
        {
          id: 'delete-round',
          label: t('fineRounds.detail.deleteRound'),
          icon: Trash2,
          tone: 'destructive',
          disabled: !round || round.reported,
          blockedReason: round?.reported ? t('common.reported.reason') : undefined,
          onSelect: () => open({ type: 'round' }),
        },
      ]
    : [];

  function open(next: DeleteTarget) {
    ready?.deletion.onReset();
    setTarget(next);
  }

  async function confirmDelete({ onDeleteFine, onDeleteRound }: FineRoundDeletion) {
    if (!target) return;
    const deleted =
      target.type === 'fine' ? await onDeleteFine(target.fine.id) : await onDeleteRound();
    if (deleted) setTarget(null);
  }

  return (
    <DetailPage
      actions={actions}
      breadcrumb={
        <BackofficeBreadcrumb
          current={title}
          fallback={fallback}
          isLoading={!round}
          proofMask
        />
      }
      busy={!round}
      data-testid={round ? 'fine-round-detail' : 'fine-round-detail-loading'}
      fit
      title={
        title ? (
          <span data-proof-mask="fixed">{title}</span>
        ) : (
          <DetailTitleSkeleton label={t('fineRounds.detail.fallbackTitle')} />
        )
      }
    >
      {ready && ready.skippedCount > 0 ? (
        <Alert className="shrink-0" variant="info">
          {t('fineRounds.detail.skipped', { count: ready.skippedCount })}
        </Alert>
      ) : null}
      {ready && ready.warnings.unsentCount > 0 ? (
        <Alert
          className="shrink-0"
          role="alert"
          title={t('fineRounds.detail.warningsNotSent')}
          variant="warning"
        >
          <div className="grid justify-items-start gap-3">
            <p>{t('fineRounds.detail.warningsUnsent', { count: ready.warnings.unsentCount })}</p>
            {ready.warnings.error ? (
              <p className="text-destructive">
                {ready.warnings.error === 'validation'
                  ? t('fineRounds.detail.warningsRefused')
                  : t(`errors.${ready.warnings.error}`)}
              </p>
            ) : null}
            <Button
              disabled={ready.warnings.busy}
              onClick={ready.warnings.onSend}
              size="sm"
              variant="outline"
            >
              <BellRing aria-hidden="true" className="size-3.5" />
              {ready.warnings.busy ? t('common.working') : t('fineRounds.detail.sendWarnings')}
            </Button>
          </div>
        </Alert>
      ) : null}
      {ready?.warnings.sent ? (
        <Alert className="shrink-0" variant="success">
          {t('fineRounds.detail.warningsSent')}
        </Alert>
      ) : null}

      <Card className="shrink-0" data-testid="fine-round-summary">
        <CardContent className="grid gap-4 p-6">
          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <SummaryItem label={t('fineRounds.fields.createdAt')}>
              {value(
                <time dateTime={round?.createdAt}>
                  {formatDateTime(round?.createdAt, i18n.language)}
                </time>,
                'w-36',
              )}
            </SummaryItem>
            <SummaryItem label={t('fineRounds.fields.referenceDate')}>
              {value(
                <time dateTime={round?.referenceDate}>
                  {formatDateTime(round?.referenceDate, i18n.language)}
                </time>,
                'w-36',
              )}
            </SummaryItem>
            <SummaryItem label={t('fineRounds.fields.createdBy')}>
              {value(round && formatUserName(round.createdBy), 'w-28')}
            </SummaryItem>
            <SummaryItem label={t('fineRounds.fields.count')}>
              {value(round?.count, 'w-8')}
            </SummaryItem>
            <SummaryItem label={t('fineRounds.fields.total')}>
              {value(round && <Money cents={round.totalAmount.amount} locale={locale} />, 'w-16')}
            </SummaryItem>
          </dl>
          {round?.reported ? (
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
              <ReportedMark />
              {canDelete ? (
                <>
                  <span className="sr-only" id={reasonId}>
                    {t('common.reported.reason')}
                  </span>
                  <Link
                    className="font-medium text-accent-text underline-offset-4 hover:underline"
                    search={{ tab: 'reports' } as never}
                    to="/debt-and-fines"
                  >
                    {t('common.reported.link')}
                  </Link>
                </>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <DebtListCard
        columns={[
          {
            id: 'name',
            header: t('fineRounds.fields.name'),
            skeleton: 'w-36',
            sortValue: ({ user }) => formatUserName(user),
            cell: ({ user, reported }) => (
              <span className="flex items-center gap-2">
                {ready?.canOpenUsers ? (
                  <Link
                    className="font-medium underline-offset-4 hover:text-accent-text hover:underline"
                    params={{ userId: String(user.id) }}
                    state={breadcrumbLinkState(
                      extendBreadcrumbTrail(ready.trail, {
                        label: title!,
                        to: '/debt-and-fines/fine-rounds/$handoutId',
                        params: { handoutId: String(ready.round.id) },
                      }),
                    )}
                    to="/users/$userId"
                  >
                    {formatUserName(user)}
                  </Link>
                ) : (
                  <span className="font-medium">{formatUserName(user)}</span>
                )}
                {reported ? <ReportedMark /> : null}
              </span>
            ),
          },
          {
            id: 'referenceBalance',
            sortValue: ({ referenceBalance }) => referenceBalance?.amount,
            header: t('fineRounds.fields.previousBalance'),
            skeleton: 'w-16',
            align: 'right',
            cell: ({ referenceBalance }) => <Amount cents={referenceBalance?.amount} />,
          },
          {
            id: 'amount',
            sortValue: ({ amount }) => amount.amount,
            firstSort: 'desc',
            header: t('fineRounds.fields.fine'),
            skeleton: 'w-14',
            align: 'right',
            cell: ({ amount }) => <Amount cents={amount.amount} strong />,
          },
          ...(canDelete
            ? [
                {
                  id: 'actions',
                  header: <span className="sr-only">{t('fineRounds.fields.actions')}</span>,
                  skeleton: 'w-24',
                  align: 'right' as const,
                  cell: (fine: FineResponse) => (
                    <Button
                      aria-describedby={fine.reported ? reasonId : undefined}
                      aria-label={t('fineRounds.detail.deleteFineOf', {
                        name: formatUserName(fine.user),
                      })}
                      disabled={fine.reported}
                      onClick={() => open({ type: 'fine', fine })}
                      size="sm"
                      variant="outline"
                    >
                      <Trash2 aria-hidden="true" className="size-3.5 text-destructive" />
                      {t('fineRounds.detail.deleteFine')}
                    </Button>
                  ),
                },
              ]
            : []),
        ]}
        defaultSort="name"
        emptyMessage={t('fineRounds.detail.empty')}
        errorMessage=""
        onRetry={() => undefined}
        rowContent="control"
        rows={round?.fines ?? []}
        skeletonRows={3}
        state={round ? 'loaded' : 'loading'}
        testId="fine-round-fines"
        title={t('fineRounds.detail.fines')}
      />

      {ready && target ? (
        <ConfirmDialog
          busy={ready.deletion.busy}
          icon={Trash2}
          confirmLabel={t(
            target.type === 'fine'
              ? 'fineRounds.detail.deleteFine'
              : 'fineRounds.detail.deleteRound',
          )}
          consequences={[
            ...(target.type === 'round' ? [t('fineRounds.deleteRound.nextRound')] : []),
            ...(target.type === 'fine'
              ? [t('fineRounds.deleteFine.restored')]
              : ready.round.count > 0
                ? [t('fineRounds.deleteRound.restored')]
                : []),
            t('fineRounds.deleteFine.noEmail'),
          ]}
          summary={
            target.type === 'fine'
              ? t('fineRounds.deleteFine.description', {
                  name: formatUserName(target.fine.user),
                  amount: formatMoney(target.fine.amount.amount, locale),
                })
              : ready.round.count === 0
                ? t('fineRounds.deleteRound.emptyDescription')
                : t('fineRounds.deleteRound.description', {
                    count: ready.round.count,
                    amount: formatMoney(ready.round.totalAmount.amount, locale),
                  })
          }
          destructive
          error={ready.deletion.error}
          onConfirm={() => void confirmDelete(ready.deletion)}
          onOpenChange={(isOpen) => {
            if (!isOpen) setTarget(null);
          }}
          open
          title={t(
            target.type === 'fine' ? 'fineRounds.deleteFine.title' : 'fineRounds.deleteRound.title',
          )}
        />
      ) : null}
    </DetailPage>
  );
}

export function FineRoundDetailContent(props: FineRoundDetailContentProps) {
  return props.state === 'ready' || props.state === 'loading' ? (
    <RoundPage {...props} />
  ) : (
    <UnavailableRound {...props} />
  );
}
