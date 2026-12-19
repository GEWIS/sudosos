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
}

type WaiveMode = 'all' | 'partial';

interface WaiveFinesFormProps {
  userId: number;
  balance: BalanceResponse;
  onClose: () => void;
}

function WaiveFinesForm({ userId, balance, onClose }: WaiveFinesFormProps) {
  const { t, i18n } = useTranslation();
  const amountInputId = useId();
  const [mode, setMode] = useState<WaiveMode>('all');
  const [amountText, setAmountText] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const waiveUserFines = useWaiveUserFines(userId);

  const { grossCents, waivedCents, remainingCents, nrFines } = computeFineSummary(balance);
  const parsedCents = mode === 'partial' ? parseEurosToCents(amountText) : null;
  const showAutoClear =
    mode === 'partial' && parsedCents !== null && willWaiverAutoClear(balance, parsedCents);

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
        <DialogTitle>{t('users.waive.title')}</DialogTitle>
        <DialogDescription>{t('users.waive.description')}</DialogDescription>
      </DialogHeader>

      <dl className="space-y-2 rounded-lg border border-border/70 bg-muted/25 p-3.5 text-sm">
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
        <div className="flex items-baseline justify-between gap-4 border-t border-border/70 pt-2 font-medium">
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
      </dl>

      {waivedCents > 0 ? (
        <Alert variant="warning">
          {t('users.waive.replacementWarning', {
            amount: formatMoney(waivedCents, i18n.language),
          })}
        </Alert>
      ) : null}

      <form className="space-y-4" noValidate onSubmit={(event) => void handleSubmit(event)}>
        <div className="rounded-lg border border-border/70 bg-muted/15 p-1.5">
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
        </div>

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

        {showAutoClear ? <Alert variant="info">{t('users.waive.autoClearNote')}</Alert> : null}

        {waiveUserFines.isError ? (
          <Alert variant="destructive">{t('users.waive.error')}</Alert>
        ) : null}

        <div className="flex flex-col-reverse gap-2 border-t border-border/70 pt-4 sm:flex-row sm:justify-end">
          <Button
            disabled={waiveUserFines.isPending}
            onClick={onClose}
            variant="outline"
          >
            {t('users.actions.cancel')}
          </Button>
          <Button disabled={waiveUserFines.isPending} type="submit">
            {waiveUserFines.isPending ? t('users.waive.submitting') : t('users.waive.submit')}
          </Button>
        </div>
      </form>
    </>
  );
}

export function WaiveFinesDialog({
  open,
  onOpenChange,
  userId,
  balance,
}: WaiveFinesDialogProps) {
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent>
        {open ? (
          <WaiveFinesForm
            balance={balance}
            onClose={() => onOpenChange(false)}
            userId={userId}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
