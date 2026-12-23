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
import {
  CreateSellerSettlementContent,
  type PeriodPreset,
} from '../components/CreateSellerSettlementContent';
import { OrganFilter } from '../components/OrganFilter';
import {
  activeOverlaps,
  amsterdamDayStartIso,
  canPreviewOrganSales,
  canReadOrganBalance,
  canReadOrganUsers,
  daySpanWindowIso,
  latestActivePayout,
  monthWindowIso,
  parseNewSettlementSearch,
  previousCalendarMonth,
  sellerPayoutErrorKey,
  shiftDay,
  suggestMonthlyReference,
  toAmsterdamDay,
  validateCreateSettlementForm,
  type CreateSettlementFieldErrors,
  type SellerPayoutErrorKey,
} from '../hooks/seller-settlements.pure';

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
  const defaultMonth = previousCalendarMonth(openedAt);
  const [organId, setOrganId] = useState<number | undefined>(initial.organId);
  const [preset, setPreset] = useState<PeriodPreset>('lastMonth');
  const [selectedMonth, setSelectedMonth] = useState<string>(defaultMonth);
  const [fromDay, setFromDay] = useState<string>('');
  const [tillDay, setTillDay] = useState<string>('');
  const [anchorDay, setAnchorDay] = useState<string | null>(null);
  const [reference, setReference] = useState<string>(suggestMonthlyReference(defaultMonth, lang));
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

  let startDate: string | undefined;
  let endDate: string | undefined;
  let clampedToNow = false;

  if (preset === 'lastMonth' || preset === 'month') {
    const win = monthWindowIso(selectedMonth, openedAt);
    if (win) {
      startDate = win.startDate;
      endDate = win.endDate;
      clampedToNow = win.clampedToNow;
    }
  } else if (preset === 'sinceLast' && lastActive) {
    startDate = lastActive.endDate;
    endDate = openedAt.toISOString();
    clampedToNow = true;
  } else if (fromDay && tillDay) {
    const win = daySpanWindowIso(fromDay, tillDay, openedAt);
    if (win) {
      startDate = win.startDate;
      endDate = win.endDate;
      clampedToNow = win.clampedToNow;
    }
  }

  const todayDay = toAmsterdamDay(openedAt);
  const browseStart =
    preset === 'sinceLast' && lastActive
      ? lastActive.endDate
      : preset === 'month' || preset === 'lastMonth'
        ? (startDate ?? amsterdamDayStartIso(shiftDay(todayDay, -60)))
        : lastActive
          ? lastActive.endDate
          : amsterdamDayStartIso(shiftDay(todayDay, -90));
  const browseEnd =
    (preset === 'month' || preset === 'lastMonth') && endDate ? endDate : openedAt.toISOString();

  const browsePreviewQuery = useSellerPayoutPreview(
    { requestedById: organId ?? 0, startDate: browseStart, endDate: browseEnd },
    canCreate && canPreview && organId !== undefined && browseStart < browseEnd,
  );

  const sameAsBrowse = startDate === browseStart && endDate === browseEnd;
  const windowPreviewQuery = useSellerPayoutPreview(
    {
      requestedById: organId ?? 0,
      startDate: startDate ?? '',
      endDate: endDate ?? '',
    },
    canCreate &&
      canPreview &&
      organId !== undefined &&
      Boolean(startDate && endDate) &&
      !sameAsBrowse,
  );
  const activePreview = sameAsBrowse ? browsePreviewQuery : windowPreviewQuery;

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

  function applyMonth(nextMonth: string, nextPreset: PeriodPreset) {
    setPreset(nextPreset);
    setSelectedMonth(nextMonth);
    setAnchorDay(null);
    setFieldErrors({});
    if (!referenceTouched) {
      setReference(suggestMonthlyReference(nextMonth, lang));
    }
  }

  function handlePresetChange(next: PeriodPreset) {
    setSubmitError(null);
    setFieldErrors({});
    setAnchorDay(null);
    if (next === 'lastMonth') {
      applyMonth(previousCalendarMonth(), 'lastMonth');
      return;
    }
    if (next === 'month') {
      applyMonth(selectedMonth || previousCalendarMonth(), 'month');
      return;
    }
    if (next === 'sinceLast') {
      setPreset('sinceLast');
      if (lastActive) {
        setFromDay(toAmsterdamDay(lastActive.endDate));
        setTillDay(todayDay);
      }
      if (!referenceTouched) setReference('');
      return;
    }
    setPreset('custom');
    if (!fromDay) setFromDay(lastActive ? toAmsterdamDay(lastActive.endDate) : shiftDay(todayDay, -7));
    if (!tillDay) setTillDay(todayDay);
    if (!referenceTouched) setReference('');
  }

  function handleSelectActivityDay(day: string) {
    setSubmitError(null);
    setFieldErrors({});
    setPreset('custom');
    if (anchorDay === null || anchorDay === day) {
      setAnchorDay(day);
      setFromDay(day);
      setTillDay(day);
    } else if (day < anchorDay) {
      setFromDay(day);
      setTillDay(anchorDay);
      setAnchorDay(null);
    } else {
      setFromDay(anchorDay);
      setTillDay(day);
      setAnchorDay(null);
    }
  }

  async function handleSubmit() {
    setSubmitError(null);
    const errors = validateCreateSettlementForm({
      organId,
      reference,
      startDate,
      endDate,
      previewTotalCents: activePreview.data?.totalInclVat.amount,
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
        clampedToNow={clampedToNow}
        fieldErrors={fieldErrors}
        fromDay={fromDay}
        lastActivePayout={lastActive}
        onFromDayChange={(day) => {
          setPreset('custom');
          setAnchorDay(null);
          setFromDay(day);
        }}
        onMonthChange={(month) => applyMonth(month, 'month')}
        onPresetChange={handlePresetChange}
        onReferenceChange={(value) => {
          setReference(value);
          setReferenceTouched(true);
        }}
        onSelectActivityDay={handleSelectActivityDay}
        onSubmit={() => void handleSubmit()}
        onTillDayChange={(day) => {
          setPreset('custom');
          setAnchorDay(null);
          setTillDay(day);
        }}
        organBalanceCents={balanceQuery.data?.amount.amount}
        organId={organId}
        organInactive={organQuery.data ? !organQuery.data.active : false}
        organPicker={
          <OrganFilter
            label={t('create.organLabel')}
            onChange={(nextId) => {
              setOrganId(nextId);
              setSubmitError(null);
              setFieldErrors({});
            }}
            organId={organId}
            placeholder={t('create.organPlaceholder')}
          />
        }
        overlaps={overlaps}
        preset={preset}
        previewLoading={activePreview.isPending && activePreview.data === undefined}
        previewReport={activePreview.data}
        reference={reference}
        salesDays={browsePreviewQuery.data?.days ?? []}
        salesDaysLoading={browsePreviewQuery.isPending && browsePreviewQuery.data === undefined}
        selectedMonth={selectedMonth}
        showBalance={showBalance}
        submitError={submitError}
        submitting={createMutation.isPending}
        tillDay={tillDay}
      />
    </>
  );
}
