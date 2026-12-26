import type { InvoiceResponse } from '@sudosos/api';
import { Ban, CheckCircle2, Download, Send } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DetailButtonAction } from '../../../lib/DetailPage';
import { canCancelInvoice, nextStates } from './invoice-state.pure';
import type { InvoicePdfControl } from './useInvoicePdf';

export type InvoiceAction = 'save' | 'state' | 'cancel';

const STATE_ICONS = { SENT: Send, PAID: CheckCircle2 };

export interface UseInvoiceHeaderProps {
  invoice: InvoiceResponse;
  canUpdate: boolean;
  canDelete: boolean;
  dirty: boolean;
  busy: InvoiceAction | null;
  pdf: InvoicePdfControl;
  onChangeState: (state: 'SENT' | 'PAID') => void;
}

export function useInvoiceHeader({
  invoice,
  canUpdate,
  canDelete,
  dirty,
  busy,
  pdf,
  onChangeState,
}: UseInvoiceHeaderProps) {
  const { t } = useTranslation();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const cancelTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const state = invoice.currentState.state;
  const transitions = canUpdate ? nextStates(state) : [];
  const cancellable = canDelete && canCancelInvoice(state);
  const locked = dirty || busy !== null;
  const status = pdf.pending
    ? t(`invoices.detail.pdf.${pdf.pending}`)
    : dirty && (transitions.length > 0 || cancellable)
      ? t('invoices.detail.actions.saveFirst')
      : '';

  const download: DetailButtonAction = {
    id: 'download',
    label: t('invoices.detail.actions.download'),
    icon: Download,
    tone: 'safe',
    onSelect: () => void pdf.download(invoice.id),
    disabled: pdf.pending !== null,
  };

  const transitionActions: DetailButtonAction[] = transitions.map((next, index) => ({
    id: `state-${next}`,
    label: t(`invoices.detail.actions.mark.${next}`),
    icon: STATE_ICONS[next],
    tone: index === 0 ? 'primary' : 'other',
    onSelect: () => onChangeState(next),
    disabled: locked,
  }));

  const cancelAction: DetailButtonAction = {
    id: 'cancel',
    label: t('invoices.detail.actions.cancel'),
    icon: Ban,
    tone: 'destructive',
    onSelect: (trigger) => {
      cancelTriggerRef.current = trigger;
      setCancelOpen(true);
    },
    disabled: locked,
  };

  const actions: DetailButtonAction[] = [
    download,
    ...transitionActions,
    ...(cancellable ? [cancelAction] : []),
  ];

  return {
    actions,
    status,
    titleRef,
    cancelOpen,
    onCancelOpenChange: setCancelOpen,
    cancelTriggerRef,
  };
}
