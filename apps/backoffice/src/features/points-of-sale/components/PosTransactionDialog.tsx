import type { TransactionResponse } from '@sudosos/api';
import { PurchaseLines } from '@sudosos/ledger';
import { Dialog, DialogContent, DialogTitle, Money, Skeleton } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { CreditCard } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { formatPosDateTime, personName, revenuePerSeller } from '../hooks/pos.pure';
import { LoadFailed } from './LoadFailed';

export type PosTransactionState = 'loading' | 'error' | 'not-found' | 'loaded';

export interface PosTransactionDialogProps {
  transactionId: number;
  state: PosTransactionState;
  transaction?: TransactionResponse;
  tillUserId: number;
  canOpenUsers: boolean;
  trail: readonly BreadcrumbCrumb[];
  onClose: () => void;
  onRetry: () => void;
}

interface PersonProps {
  person: { id: number; firstName?: string; lastName?: string; nickname?: string };
  linked: boolean;
  trail: readonly BreadcrumbCrumb[];
}

function Person({ person, linked, trail }: PersonProps) {
  if (!linked) return personName(person);
  return (
    <Link
      className="rounded-sm underline-offset-4 transition-colors duration-100 hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
      params={{ userId: String(person.id) }}
      state={breadcrumbLinkState(trail)}
      to="/users/$userId"
    >
      {personName(person)}
    </Link>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium wrap-anywhere text-foreground">{children}</dd>
    </div>
  );
}

function ReceiptSkeleton() {
  return (
    <div aria-busy="true" className="grid gap-5" data-testid="pos-transaction-skeleton">
      <div className="grid grid-cols-2 gap-4">
        <Skeleton className="h-9 w-28" />
        <Skeleton className="h-9 w-28" />
      </div>
      <div className="grid gap-3 border-t border-border pt-4">
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-6 w-full" />
      </div>
    </div>
  );
}

function Receipt({
  transaction,
  tillUserId,
  canOpenUsers,
  trail,
}: Pick<PosTransactionDialogProps, 'tillUserId' | 'canOpenUsers' | 'trail'> & {
  transaction: TransactionResponse;
}) {
  const { t, i18n } = useTranslation();
  const { from, createdBy, createdAt, paidByTerminal } = transaction;
  const person = (entry: PersonProps['person']) => (
    <Person linked={canOpenUsers && entry.id !== tillUserId} person={entry} trail={trail} />
  );

  return (
    <div className="grid gap-5">
      <dl className="grid grid-cols-2 gap-4">
        {createdAt ? (
          <Fact label={t('points-of-sale.transactions.columns.date')}>
            <time className="tabular-nums" dateTime={createdAt}>
              {formatPosDateTime(createdAt, i18n.language)}
            </time>
          </Fact>
        ) : null}
        <Fact label={t('points-of-sale.transactions.columns.buyer')}>
          {paidByTerminal ? (
            <span className="flex items-center gap-1.5">
              <CreditCard aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              {t('points-of-sale.transactions.cardTerminal')}
            </span>
          ) : (
            person(from)
          )}
        </Fact>
        {createdBy && createdBy.id !== from.id ? (
          <Fact label={t('points-of-sale.transactions.enteredBy')}>{person(createdBy)}</Fact>
        ) : null}
      </dl>
      <div className="border-t border-border pt-4">
        <PurchaseLines locale={i18n.language} transaction={transaction} />
      </div>
      <section className="grid gap-2 rounded-lg bg-muted/50 px-3 py-2.5 text-sm">
        <h3 className="text-xs text-muted-foreground">
          {t('points-of-sale.transactions.creditedTo')}
        </h3>
        <ul className="grid gap-1">
          {revenuePerSeller(transaction).map(({ seller, cents }) => (
            <li className="flex items-baseline justify-between gap-3" key={seller.id}>
              <span className="min-w-0 wrap-anywhere">{person(seller)}</span>
              <Money cents={cents} className="shrink-0 font-normal" locale={i18n.language} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function PosTransactionDialog({
  transactionId,
  state,
  transaction,
  tillUserId,
  canOpenUsers,
  trail,
  onClose,
  onRetry,
}: PosTransactionDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open
    >
      <DialogContent
        aria-describedby={undefined}
        closeLabel={t('points-of-sale.transactions.close')}
        layout="sheet"
      >
        <div className="grid gap-5">
          <DialogTitle className="pr-10 text-xl leading-tight font-semibold tracking-tight">
            <span data-proof-mask="fixed">
              {t('points-of-sale.transactions.title', { id: transactionId })}
            </span>
          </DialogTitle>
          {state === 'error' ? (
            <LoadFailed
              onRetry={onRetry}
              title={t('points-of-sale.transactions.detailErrorTitle')}
            />
          ) : state === 'not-found' ? (
            <p className="text-sm text-muted-foreground" role="status">
              {t('points-of-sale.transactions.notFound')}
            </p>
          ) : transaction ? (
            <Receipt
              canOpenUsers={canOpenUsers}
              tillUserId={tillUserId}
              trail={trail}
              transaction={transaction}
            />
          ) : (
            <ReceiptSkeleton />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
