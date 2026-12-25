import { useWaiveUserFines, type BalanceResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Money,
  formatMoney,
} from '@sudosos/ui';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  computeFineSummary,
  formatCentsForInput,
  parseEurosToCents,
  willWaiverAutoClear,
} from '../hooks/users.pure';

export interface WaiveFinesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: number;
  balance: BalanceResponse;
  canWaive?: boolean;
}

interface WaiveFinesFormProps {
  userId: number;
  balance: BalanceResponse;
  canWaive: boolean;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}

function formatDate(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeZone: 'Europe/Amsterdam',
  }).format(date);
}

function WaiveFinesForm({
  userId,
  balance,
  canWaive,
  onBusyChange,
  onClose,
}: WaiveFinesFormProps) {
  const { t, i18n } = useTranslation();
  const amountInputId = useId();
  const { grossCents, waivedCents, remainingCents, nrFines, fineSince } =
    computeFineSummary(balance);
  const [amountText, setAmountText] = useState(() => formatCentsForInput(grossCents));
  const [validationError, setValidationError] = useState<string | null>(null);
  const waiveUserFines = useWaiveUserFines(userId);

  const accountCents = balance.amount.amount + remainingCents;
  const parsedCents = parseEurosToCents(amountText);
  const isValidAmount = parsedCents !== null && parsedCents > 0 && parsedCents <= grossCents;
  const showAutoClear = isValidAmount && willWaiverAutoClear(balance, parsedCents);
  const projectedBalanceCents = isValidAmount
    ? balance.amount.amount + (parsedCents - waivedCents)
    : null;

  const headerSubtitle = fineSince
    ? t('users.waive.fineSummaryWithDate', {
        count: nrFines,
        date: formatDate(fineSince, i18n.language),
      })
    : canWaive
      ? t('users.waive.description')
      : t('users.waive.readOnlyDescription');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (waiveUserFines.isPending) return;

    const targetCents = parseEurosToCents(amountText);
    if (targetCents === null || targetCents <= 0 || targetCents > grossCents) {
      setValidationError(t('users.validation.waiveAmountInvalid'));
      return;
    }

    setValidationError(null);
    onBusyChange(true);
    try {
      await waiveUserFines.mutateAsync({
        path: { id: userId },
        body: {
          amount: {
            amount: targetCents,
            currency: 'EUR',
            precision: 2,
          },
        },
      });
      onClose();
    } catch {
      return;
    } finally {
      onBusyChange(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {canWaive ? t('users.waive.title') : t('users.balance.finesTitle')}
        </DialogTitle>
        <DialogDescription className="tabular-nums" data-proof-mask={fineSince ? '' : undefined}>
          {headerSubtitle}
        </DialogDescription>
      </DialogHeader>

      <dl className="space-y-1.5 border-y border-border/70 py-3 text-sm">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-muted-foreground">
            {accountCents > 0
              ? t('users.balance.accountCredit')
              : t('users.balance.accountBalance')}
          </dt>
          <dd className="text-right tabular-nums">
            <Money cents={accountCents} className="tabular-nums" locale={i18n.language} />
          </dd>
        </div>
        {waivedCents > 0 ? (
          <>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">
                {t('users.balance.grossFine', { count: nrFines })}
              </dt>
              <dd className="text-right tabular-nums">
                <Money cents={grossCents} className="tabular-nums" locale={i18n.language} />
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">{t('users.balance.waivedFine')}</dt>
              <dd className="text-right tabular-nums">
                <Money cents={waivedCents} className="tabular-nums" locale={i18n.language} />
              </dd>
            </div>
          </>
        ) : null}
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-muted-foreground">{t('users.balance.finesTitle')}</dt>
          <dd className="text-right tabular-nums">
            <Money
              cents={-remainingCents}
              className="tabular-nums"
              locale={i18n.language}
              variant="debt"
            />
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 border-t border-border/60 pt-2 font-medium">
          <dt className="text-foreground">{t('users.balance.currentBalance')}</dt>
          <dd className="text-right tabular-nums">
            <Money
              cents={balance.amount.amount}
              className="tabular-nums"
              locale={i18n.language}
            />
          </dd>
        </div>
      </dl>

      {canWaive ? (
        <form className="space-y-4" noValidate onSubmit={(event) => void handleSubmit(event)}>
          {waivedCents > 0 ? (
            <Alert variant="warning">
              {t('users.waive.replacementWarning', {
                amount: formatMoney(waivedCents, i18n.language),
              })}
            </Alert>
          ) : null}

          <FormField
            description={
              projectedBalanceCents !== null
                ? t('users.waive.newBalanceHint', {
                    amount: formatMoney(projectedBalanceCents, i18n.language),
                  })
                : undefined
            }
            error={validationError ?? undefined}
            id={amountInputId}
            label={t('users.waive.amountLabel')}
          >
            <Input
              className="tabular-nums"
              disabled={waiveUserFines.isPending}
              inputMode="decimal"
              onChange={(event) => {
                setAmountText(event.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder={formatCentsForInput(grossCents)}
              value={amountText}
            />
          </FormField>

          {showAutoClear ? (
            <Alert variant="info">{t('users.waive.autoClearNote')}</Alert>
          ) : null}

          {waiveUserFines.isError ? (
            <Alert variant="destructive">{t('users.waive.error')}</Alert>
          ) : null}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button disabled={waiveUserFines.isPending} onClick={onClose} variant="outline">
              {t('users.actions.cancel')}
            </Button>
            <Button disabled={waiveUserFines.isPending} type="submit">
              {waiveUserFines.isPending ? t('users.waive.submitting') : t('users.waive.submit')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex justify-end pt-1">
          <Button onClick={onClose} variant="outline">
            {t('users.actions.close')}
          </Button>
        </div>
      )}
    </>
  );
}

export function WaiveFinesDialog({
  open,
  onOpenChange,
  userId,
  balance,
  canWaive = true,
}: WaiveFinesDialogProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <Dialog onOpenChange={(next) => (busy ? undefined : onOpenChange(next))} open={open}>
      <DialogContent closeLabel={t('users.actions.close')}>
        {open ? (
          <WaiveFinesForm
            balance={balance}
            canWaive={canWaive}
            onBusyChange={setBusy}
            onClose={() => onOpenChange(false)}
            userId={userId}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
