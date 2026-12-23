import {
  useAdministrativeCostCandidates,
  useNotifyInactiveUsers,
  useRunAdministrativeCosts,
  useSession,
} from '@sudosos/api';
import { EmptyState, PageHeader } from '@sudosos/ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { UnsavedChangesGuard } from '../../../layouts/UnsavedChangesGuard';
import { ConfirmCostsStep } from '../components/administrative-costs/ConfirmCostsStep';
import { CostCandidatesStep } from '../components/administrative-costs/CostCandidatesStep';
import { CostsDoneStep } from '../components/administrative-costs/CostsDoneStep';
import {
  CostsWizardFrame,
  type CostsStep,
} from '../components/administrative-costs/CostsWizardFrame';
import { listState } from '../components/shared/list-state.pure';
import { canRunAdministrativeCosts } from '../hooks/access.pure';
import {
  costsOutcome,
  selectedCandidates,
  type CostsOutcome,
  type CostsPlan,
} from '../hooks/administrative-costs.pure';
import { debtErrorKey, sumCents } from '../hooks/debt.pure';

const NOBODY: ReadonlySet<number> = new Set();

function AdministrativeCostsWizard() {
  const [step, setStep] = useState<CostsStep>('notification');
  const [notNotified, setNotNotified] = useState(NOBODY);
  const [notCharged, setNotCharged] = useState(NOBODY);
  const [notificationUserIds, setNotificationUserIds] = useState<readonly number[]>([]);
  const [plan, setPlan] = useState<CostsPlan | null>(null);
  const [outcome, setOutcome] = useState<CostsOutcome | null>(null);
  const submitting = useRef(false);

  const notification = useAdministrativeCostCandidates('notification', step === 'notification');
  const handout = useAdministrativeCostCandidates('handout', step !== 'confirm');
  const run = useRunAdministrativeCosts();
  const notifyAgain = useNotifyInactiveUsers();

  function selectStep(next: CostsStep) {
    run.reset();
    setStep(next);
  }

  function continueToHandout() {
    if (!notification.data) return;
    setNotificationUserIds(
      selectedCandidates(notification.data.users, notNotified).map(({ id }) => id),
    );
    setStep('handout');
  }

  function continueToConfirm() {
    if (!handout.data) return;
    const charged = selectedCandidates(handout.data.users, notCharged);
    setPlan({
      notificationUserIds,
      handoutUserIds: charged.map(({ id }) => id),
      totalCents: sumCents(charged.map(({ chargeAmount }) => chargeAmount)),
      feeCents: handout.data.fee.amount,
    });
    setStep('confirm');
  }

  function confirm() {
    if (submitting.current || !plan) return;
    submitting.current = true;
    run.mutate(plan, {
      onSuccess: (result) => setOutcome(costsOutcome(plan, result)),
      onSettled: () => {
        submitting.current = false;
      },
    });
  }

  function sendAgain() {
    const requestedIds = outcome?.notification?.requestedIds;
    if (!outcome || !requestedIds) return;
    notifyAgain.mutate(
      { userIds: requestedIds },
      {
        onSuccess: ({ notNotifiedIds }) =>
          setOutcome({ ...outcome, notification: { requestedIds, notNotifiedIds, failed: false } }),
      },
    );
  }

  const dirty = outcome === null && (step !== 'notification' || notNotified.size > 0);

  return (
    <CostsWizardFrame
      locked={run.isPending || outcome !== null}
      onStepSelect={selectStep}
      step={step}
    >
      <UnsavedChangesGuard dirty={dirty} />
      {step === 'notification' ? (
        <CostCandidatesStep
          excludedIds={notNotified}
          key="notification"
          kind="notification"
          onContinue={continueToHandout}
          onExcludedChange={setNotNotified}
          onRetry={() => void notification.refetch()}
          state={listState(notification)}
          users={notification.data?.users ?? []}
        />
      ) : null}
      {step === 'handout' ? (
        <CostCandidatesStep
          excludedIds={notCharged}
          key="handout"
          kind="handout"
          onBack={() => selectStep('notification')}
          onContinue={continueToConfirm}
          onExcludedChange={setNotCharged}
          onRetry={() => void handout.refetch()}
          state={listState(handout)}
          users={handout.data?.users ?? []}
        />
      ) : null}
      {step === 'confirm' && plan && !outcome ? (
        <ConfirmCostsStep
          busy={run.isPending}
          error={run.error ? debtErrorKey(run.error) : null}
          onBack={() => selectStep('handout')}
          onConfirm={confirm}
          plan={plan}
        />
      ) : null}
      {outcome ? (
        <CostsDoneStep
          onRetryNotifications={sendAgain}
          outcome={outcome}
          retryError={
            notifyAgain.error
              ? debtErrorKey(notifyAgain.error)
              : outcome.notification?.error
                ? debtErrorKey(outcome.notification.error)
                : null
          }
          retrying={notifyAgain.isPending}
        />
      ) : null}
    </CostsWizardFrame>
  );
}

export function AdministrativeCostsWizardView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.administrativeCosts' });
  const { can } = useSession();
  if (canRunAdministrativeCosts(can)) return <AdministrativeCostsWizard />;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('start')} />
      <EmptyState description={t('wizard.noAccessDescription')} title={t('wizard.noAccessTitle')} />
    </div>
  );
}
