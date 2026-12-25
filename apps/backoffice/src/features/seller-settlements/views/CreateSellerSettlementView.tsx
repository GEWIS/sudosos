import {
  useCreateSellerPayout,
  useSellerPayoutPreview,
  useSellerPayoutsList,
  useSession,
  useUser,
  useUserBalance,
} from '@sudosos/api';
import { Card, CardContent, EmptyState, PageHeader } from '@sudosos/ui';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  breadcrumbLinkState,
  type BreadcrumbCrumb,
} from '../../../layouts/breadcrumb.pure';
import { UnsavedChangesGuard } from '../../../layouts/UnsavedChangesGuard';
import { CreateSellerSettlementContent } from '../components/CreateSellerSettlementContent';
import { OrganFilter } from '../components/OrganFilter';
import {
  activeOverlaps,
  amsterdamDayStartIso,
  canPreviewOrganSales,
  canReadOrganBalance,
  canReadOrganUsers,
  daySpanWindowIso,
  latestActivePayout,
  monthDaySpan,
  parseNewSettlementSearch,
  resumeAfterPayout,
  sellerPayoutErrorKey,
  suggestMonthlyReference,
  unsettledSalesDays,
  validateCreateSettlementForm,
  type CreateSettlementFieldErrors,
  type SellerPayoutErrorKey,
} from '../hooks/seller-settlements.pure';

const ALL_SALES_START = amsterdamDayStartIso('2000-01-01');

export function CreateSellerSettlementView() {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'seller-settlements' });
  const { can, organs } = useSession();
  const navigate = useNavigate();
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const initial = parseNewSettlementSearch(rawSearch);
  const lang = i18n.language === 'nl' ? 'nl' : 'en';

  const canCreate = can('create', 'all', 'SellerPayout', '*');
  const canListAll = can('get', 'all', 'SellerPayout', '*');
  const canLookUpUsers = canReadOrganUsers(can);

  const [openedAt] = useState(() => new Date());
  const [organId, setOrganId] = useState<number | undefined>(initial.organId);
  const [fromDay, setFromDay] = useState<string>('');
  const [tillDay, setTillDay] = useState<string>('');
  const [anchorDay, setAnchorDay] = useState<string | null>(null);
  const [reference, setReference] = useState<string>('');
  const [referenceTouched, setReferenceTouched] = useState<boolean>(false);
  const [fieldErrors, setFieldErrors] = useState<CreateSettlementFieldErrors>({});
  const [submitError, setSubmitError] = useState<SellerPayoutErrorKey | null>(null);
  const [leaving, setLeaving] = useState<boolean>(false);

  const createMutation = useCreateSellerPayout();

  const isOwnOrgan = organId !== undefined && organs.some((o) => !o.deleted && o.id === organId);
  const showBalance = organId !== undefined && canReadOrganBalance(can, isOwnOrgan);
  const canPreview = organId !== undefined && canPreviewOrganSales(can);

  const organQuery = useUser(organId ?? 0, canCreate && canLookUpUsers && organId !== undefined);
  const balanceQuery = useUserBalance(organId ?? 0, canCreate && showBalance);
  const recentPayoutsQuery = useSellerPayoutsList(
    { page: 1, pageSize: 1, requestedById: organId, reversed: false },
    canCreate && canListAll && organId !== undefined,
  );

  const lastActive = latestActivePayout(recentPayoutsQuery.data?.records ?? []);

  const allSalesQuery = useSellerPayoutPreview(
    {
      requestedById: organId ?? 0,
      startDate: ALL_SALES_START,
      endDate: openedAt.toISOString(),
    },
    canCreate && canPreview,
  );
  const unsettledDays = unsettledSalesDays(allSalesQuery.data?.days ?? []);
  const firstSelectedDay = unsettledDays.find(
    ({ date }) => date >= fromDay && date <= tillDay,
  )?.date;

  const selectedWindow = daySpanWindowIso(fromDay, tillDay, openedAt);
  const period =
    selectedWindow && lastActive && firstSelectedDay
      ? resumeAfterPayout(selectedWindow, lastActive.endDate, firstSelectedDay)
      : (selectedWindow ?? undefined);
  const startDate = period?.startDate;
  const endDate = period?.endDate;

  const periodPreviewQuery = useSellerPayoutPreview(
    {
      requestedById: organId ?? 0,
      startDate: startDate ?? '',
      endDate: endDate ?? '',
    },
    canCreate && canPreview && period !== undefined,
  );

  const overlapQuery = useSellerPayoutsList(
    {
      page: 1,
      pageSize: 5,
      requestedById: organId,
      fromDate: startDate,
      tillDate: endDate,
      reversed: false,
    },
    canCreate && canListAll && organId !== undefined && Boolean(startDate && endDate),
  );

  if (!canCreate) {
    return (
      <div className="grid gap-6">
        <PageHeader title={t('newTitle')} />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              description={t('states.noAccessDescription')}
              title={t('states.noAccessTitle')}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const overlaps = activeOverlaps(overlapQuery.data?.records ?? []);

  function selectDays(from: string, till: string, anchor: string | null, suggestion: string) {
    setSubmitError(null);
    setFieldErrors({});
    setFromDay(from);
    setTillDay(till);
    setAnchorDay(anchor);
    if (!referenceTouched) setReference(suggestion);
  }

  function handleSelectMonth(month: string) {
    const span = monthDaySpan(month);
    selectDays(span.fromDay, span.tillDay, null, suggestMonthlyReference(month, lang));
  }

  function handleSelectDay(day: string) {
    if (anchorDay === null || anchorDay === day) selectDays(day, day, day, '');
    else if (day < anchorDay) selectDays(day, anchorDay, null, '');
    else selectDays(anchorDay, day, null, '');
  }

  async function handleSubmit() {
    setSubmitError(null);
    const errors = validateCreateSettlementForm({
      organId,
      reference,
      startDate,
      endDate,
      previewTotalCents: periodPreviewQuery.data?.totalInclVat.amount,
      hasOverlap: overlaps.length > 0,
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !organId || !startDate || !endDate) {
      return;
    }

    try {
      const created = await createMutation.mutateAsync({
        body: {
          requestedById: organId,
          reference: reference.trim(),
          startDate,
          endDate,
        },
      });
      setLeaving(true);
      const trail: readonly BreadcrumbCrumb[] = [{ label: t('title'), to: '/seller-settlements' }];
      void navigate({
        to: '/seller-settlements/$settlementId',
        params: { settlementId: String(created.id) },
        state: breadcrumbLinkState(trail),
        ignoreBlocker: true,
      });
    } catch (caught) {
      setSubmitError(sellerPayoutErrorKey(caught));
    }
  }

  const isDirty = (organId !== undefined || referenceTouched) && !leaving;

  return (
    <>
      <UnsavedChangesGuard dirty={isDirty} />
      <CreateSellerSettlementContent
        fieldErrors={fieldErrors}
        fromDay={fromDay}
        onReferenceChange={(value) => {
          setReference(value);
          setReferenceTouched(true);
        }}
        onRetryDays={() => void allSalesQuery.refetch()}
        onSelectDay={handleSelectDay}
        onSelectMonth={handleSelectMonth}
        onSubmit={() => void handleSubmit()}
        organBalanceCents={balanceQuery.data?.amount.amount}
        organId={organId}
        organInactive={organQuery.data ? !organQuery.data.active : false}
        organPicker={
          <OrganFilter
            label={t('create.organLabel')}
            onChange={(nextId) => {
              setOrganId(nextId);
              selectDays('', '', null, '');
            }}
            organId={organId}
            placeholder={t('create.organPlaceholder')}
          />
        }
        overlaps={overlaps}
        period={period}
        previewLoading={periodPreviewQuery.isPending}
        previewReport={periodPreviewQuery.data}
        reference={reference}
        showBalance={showBalance}
        submitError={submitError}
        submitting={createMutation.isPending}
        tillDay={tillDay}
        unsettledDays={unsettledDays}
        unsettledDaysFailed={allSalesQuery.isError && allSalesQuery.data === undefined}
        unsettledDaysLoading={allSalesQuery.isPending}
      />
    </>
  );
}
