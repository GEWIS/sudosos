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
  RadioGroup,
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

type WaiveMode = 'all' | 'partial';

interface WaiveFinesFormProps {
  userId: number;
  balance: BalanceResponse;
  canWaive: boolean;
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

function WaiveFinesForm({ userId, balance, canWaive, onClose }: WaiveFinesFormProps) {
  const { t, i18n } = useTranslation();
  const amountInputId = useId();
  const [mode, setMode] = useState<WaiveMode>('all');
  const [amountText, setAmountText] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const waiveUserFines = useWaiveUserFines(userId);

  const { grossCents, waivedCents, remainingCents, nrFines, fineSince } =
    computeFineSummary(balance);
  const accountCents = balance.amount.amount + remainingCents;
  const accountDebtCents = accountCents < 0 ? Math.abs(accountCents) : 0;
  const barTotal = Math.max(1, accountDebtCents + remainingCents);
  const accountPct = (accountDebtCents / barTotal) * 100;
  const finePct = (remainingCents / barTotal) * 100;

  const parsedCents = mode === 'partial' ? parseEurosToCents(amountText) : null;
  const showAutoClear =
    mode === 'partial' && parsedCents !== null && willWaiverAutoClear(balance, parsedCents);

  const previewDelta =
    mode === 'all'
      ? remainingCents
      : parsedCents !== null && parsedCents > 0 && parsedCents <= grossCents
        ? parsedCents - waivedCents
        : null;
  const projectedBalanceCents =
    previewDelta !== null ? balance.amount.amount + previewDelta : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (waiveUserFines.isPending) return;

    const targetCents = mode === 'all' ? grossCents : parseEurosToCents(amountText);
    if (targetCents === null || targetCents <= 0 || targetCents > grossCents) {
      setValidationError(t('users.validation.waiveAmountInvalid'));
      return;
    }

    setValidationError(null);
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
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {canWaive ? t('users.waive.title') : t('users.balance.finesTitle')}
        </DialogTitle>
        <DialogDescription>
          {canWaive ? t('users.waive.description') : t('users.waive.readOnlyDescription')}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3 border-y border-border/70 py-3.5">
        <div
          aria-hidden="true"
          className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted"
        >
          {accountPct > 0 ? (
            <div
              className="rounded-full bg-muted-foreground/45"
              style={{ width: `${accountPct.toFixed(1)}%` }}
            />
          ) : null}
          {finePct > 0 ? (
            <div
              className="rounded-full bg-destructive"
              style={{ width: `${finePct.toFixed(1)}%` }}
            />
          ) : null}
        </div>

        <dl className="space-y-1.5 text-sm">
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
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">
              {t('users.balance.grossFine', { count: nrFines })}
            </dt>
            <dd className="text-right tabular-nums">
              <Money cents={grossCents} className="tabular-nums" locale={i18n.language} />
            </dd>
          </div>
          {waivedCents > 0 ? (
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">{t('users.balance.waivedFine')}</dt>
              <dd className="text-right tabular-nums">
                <Money cents={waivedCents} className="tabular-nums" locale={i18n.language} />
              </dd>
            </div>
          ) : null}
          <div className="flex items-baseline justify-between gap-4 font-medium">
            <dt className="text-foreground">{t('users.balance.remainingFine')}</dt>
            <dd className="text-right tabular-nums">
              <Money
                cents={remainingCents}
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

        {fineSince ? (
          <p className="text-xs tabular-nums text-muted-foreground">
            {t('users.balance.fineSince', {
              date: formatDate(fineSince, i18n.language),
            })}
          </p>
        ) : null}
      </div>

      {canWaive ? (
        <>
          {waivedCents > 0 ? (
            <Alert variant="warning">
              {t('users.waive.replacementWarning', {
                amount: formatMoney(waivedCents, i18n.language),
              })}
            </Alert>
          ) : null}

          <form className="space-y-4" noValidate onSubmit={(event) => void handleSubmit(event)}>
            <RadioGroup<WaiveMode>
              disabled={waiveUserFines.isPending}
              legend={t('users.waive.title')}
              onValueChange={(nextMode) => {
                setMode(nextMode);
                setValidationError(null);
              }}
              options={[
                { value: 'all', label: t('users.waive.modeAll') },
                { value: 'partial', label: t('users.waive.modePartial') },
              ]}
              value={mode}
            />

            {mode === 'partial' ? (
              <FormField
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
            ) : null}

            {projectedBalanceCents !== null ? (
              <div className="flex items-baseline justify-between gap-4 text-sm">
                <span className="text-muted-foreground">{t('users.waive.resultingBalance')}</span>
                <span className="tabular-nums font-medium text-foreground">
                  {formatMoney(balance.amount.amount, i18n.language)}
                  {' -> '}
                  {formatMoney(projectedBalanceCents, i18n.language)}
                </span>
              </div>
            ) : null}

            {showAutoClear ? (
              <Alert variant="info">{t('users.waive.autoClearNote')}</Alert>
            ) : null}

            {waiveUserFines.isError ? (
              <Alert variant="destructive">{t('users.waive.error')}</Alert>
            ) : null}

            <div className="flex flex-col-reverse gap-2 border-t border-border/70 pt-4 sm:flex-row sm:justify-end">
              <Button disabled={waiveUserFines.isPending} onClick={onClose} variant="outline">
                {t('users.actions.cancel')}
              </Button>
              <Button disabled={waiveUserFines.isPending} type="submit">
                {waiveUserFines.isPending ? t('users.waive.submitting') : t('users.waive.submit')}
              </Button>
            </div>
          </form>
        </>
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
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent>
        {open ? (
          <WaiveFinesForm
            balance={balance}
            canWaive={canWaive}
            onClose={() => onOpenChange(false)}
            userId={userId}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
