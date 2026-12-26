import type { PointOfSaleWithContainersResponse, TransactionRequest, TransactionResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Label,
  Money,
  formatMoney,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { UnsavedChangesGuard } from '../../../layouts/UnsavedChangesGuard';
import {
  affectedTransactionUserIds,
  buildCorrectionRequest,
  correctionCatalogue,
  correctionLines,
  correctionTotalCents,
  initialQuantities,
  isBuyerOneOfSellers,
  sellerIdsForQuantities,
  transactionMutationReason,
  transactionSellerIds,
  unavailableQuantityKeys,
  type CorrectionLine,
} from '../hooks/correction.pure';
import { formatEurosFromCents, userFullName } from '../../../lib/format.pure';
import { BUYER_ACCOUNT_TYPES } from '../hooks/transferForm.pure';
import { AccountPicker } from '../../../lib/AccountPicker';
import { SellerPayoutWarnings, type SellerPayoutWarningGroup } from './SellerPayoutWarnings';

export interface CorrectionDialogProps {
  transaction: TransactionResponse;
  revision: PointOfSaleWithContainersResponse;
  canListUsers: boolean;
  sellerPayoutWarnings: readonly SellerPayoutWarningGroup[];
  onClose: () => void;
  onSave: (request: TransactionRequest, affectedUserIds: readonly number[]) => Promise<void>;
}

function quantitiesDirty(
  initial: Readonly<Record<string, number>>,
  current: Readonly<Record<string, number>>,
): boolean {
  const keys = new Set([...Object.keys(initial), ...Object.keys(current)]);
  for (const key of keys) {
    if ((initial[key] ?? 0) !== (current[key] ?? 0)) return true;
  }
  return false;
}

function LineRow({
  line,
  quantity,
  locale,
  onChange,
}: {
  line: CorrectionLine;
  quantity: number;
  locale: string;
  onChange: (next: number) => void;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 py-2 first:border-t-0">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-foreground">{line.productName}</p>
        <p className="text-xs text-muted-foreground">
          {formatEurosFromCents(line.priceInclVatCents, locale)} · {line.vatPercentage}%
        </p>
        {!line.available ? (
          <Badge className="mt-1" variant="destructive">
            {t('transactionDetail.noLongerAvailable')}
          </Badge>
        ) : null}
      </div>
      {line.available ? (
        <div className="flex items-center gap-1">
          <Button
            aria-label={t('correction.decrease', {
              product: line.productName,
            })}
            disabled={quantity <= 1}
            onClick={() => onChange(quantity - 1)}
            size="sm"
            variant="outline"
          >
            −
          </Button>
          <span
            aria-label={t('correction.quantity', {
              product: line.productName,
            })}
            className="min-w-8 text-center text-sm font-medium tabular-nums"
          >
            {quantity}
          </span>
          <Button
            aria-label={t('correction.increase', {
              product: line.productName,
            })}
            onClick={() => onChange(quantity + 1)}
            size="sm"
            variant="outline"
          >
            +
          </Button>
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        {line.available ? (
          <Money
            cents={line.priceInclVatCents * quantity}
            className="min-w-20 text-right font-medium"
            locale={locale}
          />
        ) : null}
        <Button
          aria-label={t('correction.removeProduct', {
            product: line.productName,
          })}
          onClick={() => onChange(0)}
          size="sm"
          variant="ghost"
        >
          {t('actions.remove')}
        </Button>
      </div>
    </li>
  );
}

export function CorrectionDialog({
  transaction,
  revision,
  canListUsers,
  sellerPayoutWarnings,
  onClose,
  onSave,
}: CorrectionDialogProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const [initial] = useState(() => initialQuantities(transaction));
  const [quantities, setQuantities] = useState<Record<string, number>>(() => ({
    ...initialQuantities(transaction),
  }));
  const [buyerId, setBuyerId] = useState(transaction.from.id);
  const [buyerName, setBuyerName] = useState(() => userFullName(transaction.from));
  const [saving, setSaving] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  const lines = correctionLines(transaction, revision);
  const catalogue = correctionCatalogue(revision);
  const sellers = transactionSellerIds(transaction);
  const originalTotal = transaction.totalPriceInclVat.amount;
  const newTotal = correctionTotalCents(lines, quantities);
  const difference = newTotal - originalTotal;
  const dirty = buyerId !== transaction.from.id || quantitiesDirty(initial, quantities);
  const unavailable = unavailableQuantityKeys(lines, quantities).length > 0;
  const remainingSellerIds = sellerIdsForQuantities(lines, quantities);
  const empty = remainingSellerIds.length === 0;
  const buyerIsSeller = isBuyerOneOfSellers(buyerId, lines, quantities);
  const visibleLines = lines.filter((line) => (quantities[line.key] ?? 0) > 0);

  const groups = new Map<
    string,
    {
      containerId: number;
      containerName: string;
      containerRevision: number;
      ownerName: string;
      containerAvailable: boolean;
      lines: CorrectionLine[];
    }
  >();
  for (const line of visibleLines) {
    const groupKey = `${line.containerId}:${line.containerRevision}`;
    const group = groups.get(groupKey);
    if (group) {
      group.lines.push(line);
      if (!line.available) group.containerAvailable = false;
    } else {
      groups.set(groupKey, {
        containerId: line.containerId,
        containerName: line.containerName,
        containerRevision: line.containerRevision,
        ownerName: line.containerOwnerName,
        containerAvailable: line.containerAvailable,
        lines: [line],
      });
    }
  }

  function updateQuantity(key: string, next: number): void {
    setErrorKey(null);
    setQuantities((previous) => ({ ...previous, [key]: Math.max(0, next) }));
  }

  async function handleSave(): Promise<void> {
    const result = buildCorrectionRequest(transaction, revision, buyerId, quantities);
    if (!result.ok) return;
    setSaving(true);
    setErrorKey(null);
    try {
      await onSave(result.request, affectedTransactionUserIds(transaction, result.request));
    } catch (error) {
      setErrorKey(transactionMutationReason(error));
    } finally {
      setSaving(false);
    }
  }

  const errorName = buyerName;
  const disabled = saving || !dirty || unavailable || empty || buyerIsSeller;

  return (
    <Dialog
      busy={saving}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      open
    >
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto" closeLabel={t('actions.close')}>
        <DialogHeader>
          <DialogTitle>
            <span data-proof-mask="fixed">
              {t('correction.title', { id: transaction.id })}
            </span>
          </DialogTitle>
          <DialogDescription>{t('correction.description')}</DialogDescription>
        </DialogHeader>

        <UnsavedChangesGuard dirty={dirty && !saving} />

        <SellerPayoutWarnings warnings={sellerPayoutWarnings} />

        <div className="flex flex-col gap-1.5">
          {canListUsers ? (
            <AccountPicker
              keyPrefix="transactions-transfers"
              allowedTypes={BUYER_ACCOUNT_TYPES}
              enabled={canListUsers}
              excludeIds={sellers}
              key={`correction-buyer-${buyerId}`}
              label={t('correction.buyer')}
              onChange={(nextBuyer) => {
                setErrorKey(null);
                if (nextBuyer !== undefined) setBuyerId(nextBuyer);
              }}
              onPickUser={(user) => setBuyerName(user.label)}
              selectedLabel={buyerName}
              value={buyerId}
            />
          ) : (
            <div className="flex flex-col gap-1">
              <Label>{t('correction.buyer')}</Label>
              <p className="text-sm text-foreground">{buyerName}</p>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3">
          {[...groups.values()].map((group) => (
            <Card
              data-testid={`correction-container-${group.containerId}`}
              key={`${group.containerId}:${group.containerRevision}`}
            >
              <CardContent className="flex flex-col gap-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-foreground">
                      {group.containerName}{' '}
                      <span className="text-xs font-normal text-muted-foreground">
                        {t('transactionDetail.revision', {
                          revision: group.containerRevision,
                        })}
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground">{group.ownerName}</p>
                  </div>
                  {!group.containerAvailable ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="destructive">{t('transactionDetail.noLongerAvailable')}</Badge>
                      <Button
                        onClick={() => {
                          setErrorKey(null);
                          setQuantities((previous) => {
                            const next = { ...previous };
                            for (const line of group.lines) next[line.key] = 0;
                            return next;
                          });
                        }}
                        size="sm"
                        variant="outline"
                      >
                        {t('correction.removeContainer')}
                      </Button>
                    </div>
                  ) : null}
                </div>
                <ul>
                  {group.lines.map((line) => (
                    <LineRow
                      key={line.key}
                      line={line}
                      locale={i18n.language}
                      onChange={(next) => updateQuantity(line.key, next)}
                      quantity={quantities[line.key] ?? 0}
                    />
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="correction-add-product" id="correction-add-product-label">
            {t('correction.addProduct')}
          </Label>
          <Select
            onValueChange={(key) => {
              const line = catalogue.find((candidate) => candidate.key === key);
              if (line) updateQuantity(key, (quantities[key] ?? 0) + 1);
            }}
            value=""
          >
            <SelectTrigger aria-labelledby="correction-add-product-label" id="correction-add-product">
              <SelectValue placeholder={t('correction.addProductPlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              {catalogue.map((line) => (
                <SelectItem key={line.key} value={line.key}>
                  {line.containerName}: {line.productName} (
                  {formatEurosFromCents(line.priceInclVatCents, i18n.language)})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-3">
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{t('correction.originalTotal')}</span>
            <Money cents={originalTotal} locale={i18n.language} />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{t('correction.newTotal')}</span>
            <Money cents={newTotal} className="font-semibold" locale={i18n.language} />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{t('correction.difference')}</span>
            <span
              className={
                difference > 0
                  ? 'font-medium text-success tabular-nums'
                  : difference < 0
                    ? 'font-medium text-foreground tabular-nums'
                    : 'text-muted-foreground tabular-nums'
              }
              data-testid="correction-difference"
            >
              {formatMoney(difference, i18n.language, { showPlusSign: true })}
            </span>
          </div>
        </div>

        {empty ? <Alert variant="warning">{t('correction.empty')}</Alert> : null}
        {buyerIsSeller ? <Alert variant="warning">{t('correction.buyerIsSeller')}</Alert> : null}
        {unavailable ? <Alert variant="warning">{t('correction.unavailable')}</Alert> : null}
        {errorKey ? (
          <Alert variant="destructive">
            {t(`transaction.errors.${errorKey}`, {
              name: errorName,
            })}
          </Alert>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2 border-t border-border/70 pt-4">
          <Button disabled={saving} onClick={onClose} variant="outline">
            {t('actions.cancel')}
          </Button>
          <Button disabled={disabled} onClick={() => void handleSave()}>
            {saving ? t('actions.saving') : t('actions.saveChanges')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
