import {
  useFineRoundCandidates,
  useFineRounds,
  useHandOutFineRound,
  useSession,
} from '@sudosos/api';
import { EmptyState, PageHeader } from '@sudosos/ui';
import { useNavigate } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBackofficeBreadcrumbTrail } from '../../../layouts/BackofficeBreadcrumb';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import { UnsavedChangesGuard } from '../../../layouts/UnsavedChangesGuard';
import { ConfirmStep, type HandOutFailure } from '../components/fine-rounds/ConfirmStep';
import { DatesStep } from '../components/fine-rounds/DatesStep';
import {
  FineRoundWizardFrame,
  type FineRoundStep,
} from '../components/fine-rounds/FineRoundWizardFrame';
import { ReviewStep } from '../components/fine-rounds/ReviewStep';
import { canStartFineRound } from '../hooks/access.pure';
import { debtErrorKey } from '../hooks/debt.pure';
import {
  checkFineRoundDates,
  fineRoundFailure,
  planFineRound,
  UNTOUCHED_DATES,
  type FineRoundDates,
  type FineRoundDatesErrors,
  type FineRoundPlan,
} from '../hooks/fine-round.pure';

const NOBODY: ReadonlySet<number> = new Set();
const NO_DATES: FineRoundDates = { previousDate: '', measurementDate: null, userTypes: [] };

function FineRoundWizard() {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.fineRounds' });
  const { can } = useSession();
  const navigate = useNavigate();
  const trail = useBackofficeBreadcrumbTrail({
    label: t('title'),
    to: '/debt-and-fines',
    search: { tab: 'fines' },
  });

  const [step, setStep] = useState<FineRoundStep>('dates');
  const [draft, setDraft] = useState(UNTOUCHED_DATES);
  const [errors, setErrors] = useState<FineRoundDatesErrors>({});
  const [dates, setDates] = useState<FineRoundDates | null>(null);
  const [excludedIds, setExcludedIds] = useState(NOBODY);
  const [plan, setPlan] = useState<FineRoundPlan | null>(null);
  const [failure, setFailure] = useState<HandOutFailure | null>(null);
  const [staleCandidatesAt, setStaleCandidatesAt] = useState(0);
  const [alreadyHandedOut, setAlreadyHandedOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [openedAt, setOpenedAt] = useState(() => new Date().toISOString());

  const newest = useFineRounds({ page: 1, pageSize: 1 });
  const newestRoundAt = newest.data?.records[0]?.createdAt ?? null;
  const candidates = useFineRoundCandidates(
    { ...(dates ?? NO_DATES), canReadBalances: can('get', 'all', 'Balance', '*') },
    dates !== null && step === 'review',
  );
  const handOut = useHandOutFineRound();

  const datesState =
    newest.isError && (alreadyHandedOut || !newest.data)
      ? 'error'
      : newest.data
        ? 'loaded'
        : 'loading';

  function selectStep(next: FineRoundStep) {
    setFailure(null);
    setStep(next);
  }

  function continueToReview() {
    const checked = checkFineRoundDates(draft, newestRoundAt, Date.now());
    if ('errors' in checked) {
      setErrors(checked.errors);
      return;
    }
    const sameDates =
      dates !== null &&
      dates.previousDate === checked.dates.previousDate &&
      dates.measurementDate === checked.dates.measurementDate &&
      dates.userTypes.join() === checked.dates.userTypes.join();
    if (!sameDates) setExcludedIds(NOBODY);
    setAlreadyHandedOut(false);
    setDates(checked.dates);
    setStep('review');
  }

  function continueToConfirm() {
    if (!candidates.data) return;
    setPlan(planFineRound(candidates.data, excludedIds));
    setStep('confirm');
  }

  function startOver() {
    setDraft(UNTOUCHED_DATES);
    setErrors({});
    setDates(null);
    setExcludedIds(NOBODY);
    setPlan(null);
    setOpenedAt(new Date().toISOString());
    setAlreadyHandedOut(true);
    setStep('dates');
  }

  async function confirm() {
    if (submitting.current || !plan || !dates) return;
    submitting.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const { round, skippedCount, warningsFailed } = await handOut.mutateAsync({
        fineUserIds: plan.fineUserIds,
        warnUserIds: plan.warnUserIds,
        previousDate: dates.previousDate,
      });
      await navigate({
        to: '/debt-and-fines/fine-rounds/$handoutId',
        params: { handoutId: String(round.id) },
        state: {
          ...breadcrumbLinkState(trail),
          fineRoundOutcome: {
            skippedCount,
            unsentWarningIds: warningsFailed ? plan.warnUserIds : [],
          },
        },
        replace: true,
        ignoreBlocker: true,
      });
    } catch (error) {
      const type = fineRoundFailure(error);
      if (type === 'alreadyHandedOut') startOver();
      else {
        setStaleCandidatesAt(candidates.dataUpdatedAt);
        setFailure(type === 'refused' ? { type, reason: debtErrorKey(error) } : { type });
      }
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <FineRoundWizardFrame busy={busy} onStepSelect={selectStep} step={step}>
      <UnsavedChangesGuard dirty={dates !== null && candidates.data !== undefined} />
      {step === 'dates' ? (
        <DatesStep
          alreadyHandedOut={alreadyHandedOut}
          draft={draft}
          errors={errors}
          newestRoundAt={newestRoundAt}
          openedAt={openedAt}
          onChange={(next) => {
            if (next.measurementDate === null && draft.measurementDate !== null) {
              setOpenedAt(new Date().toISOString());
            }
            setDraft(next);
            setErrors({});
          }}
          onContinue={continueToReview}
          onRetry={() => void newest.refetch()}
          state={datesState}
        />
      ) : null}
      {step === 'review' ? (
        <ReviewStep
          excludedIds={excludedIds}
          fined={candidates.data?.fined ?? []}
          measuredInPast={dates !== null && dates.measurementDate !== null}
          onBack={() => selectStep('dates')}
          onContinue={continueToConfirm}
          onExcludedChange={setExcludedIds}
          onRetry={() => void candidates.refetch()}
          state={
            candidates.isError
              ? 'error'
              : candidates.data &&
                  (!candidates.isFetching || candidates.dataUpdatedAt > staleCandidatesAt)
                ? 'loaded'
                : 'loading'
          }
          warned={candidates.data?.warned ?? []}
        />
      ) : null}
      {step === 'confirm' && plan && dates ? (
        <ConfirmStep
          busy={busy}
          failure={failure}
          onBack={() => selectStep('review')}
          onConfirm={() => void confirm()}
          plan={plan}
          measurementDate={dates.measurementDate}
          previousDate={dates.previousDate}
        />
      ) : null}
    </FineRoundWizardFrame>
  );
}

export function FineRoundWizardView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.fineRounds' });
  const { can } = useSession();
  if (canStartFineRound(can)) return <FineRoundWizard />;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('start')} />
      <EmptyState description={t('wizard.noAccessDescription')} title={t('wizard.noAccessTitle')} />
    </div>
  );
}
