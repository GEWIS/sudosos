import type { TransactionResponse, TransferResponse } from '@sudosos/api';
import type { ComponentType, ReactNode } from 'react';
import type { LedgerEntry, LedgerKey } from '../../describe.pure';
import type { LedgerAudience, useLedgerTranslation } from '../../i18n';
import type { DetailFact } from './parts';

export type LedgerTranslate = ReturnType<typeof useLedgerTranslation>;

export interface KindDetailProps {
  entry: LedgerEntry;
  accountId: number;
  audience: LedgerAudience;
  transfer?: TransferResponse;
  transaction?: TransactionResponse;
  language: string;
  formatDate: (iso: string | undefined) => string | undefined;
  onOpenEntry?: (key: LedgerKey) => void;
}

export interface KindDetailBodyProps extends KindDetailProps {
  action?: ReactNode;
}

export interface KindDetailGroup {
  dateLabel?: (entry: LedgerEntry, t: LedgerTranslate) => string | undefined;
  facts?: (props: KindDetailProps, t: LedgerTranslate) => DetailFact[];
  AmountNote?: ComponentType<KindDetailProps>;
  Body: ComponentType<KindDetailBodyProps>;
}
