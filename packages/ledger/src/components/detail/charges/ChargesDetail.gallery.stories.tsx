import { money, transferEntry, type transfer } from '../detail.fixtures';
import { galleryMeta, galleryStory, type GalleryCase, type GalleryMeta } from '../gallery-kit';
import {
  fineTransfer,
  finesWaivedTransfer,
  inactivityFeeTransfer,
  INVOICE_TRANSFER_ID,
  invoiceCreditTransfer,
  invoiceTransfer,
  longInvoiceDescription,
  writeOffTransfer,
} from './charges.fixtures';

const meta: GalleryMeta = { ...galleryMeta, title: 'Ledger/Entry detail gallery/Charges' };
export default meta;

function listed(title: string, mutation: ReturnType<typeof transfer>): GalleryCase {
  return { title, args: { entryKey: `transfer-${mutation.id}`, entry: transferEntry(mutation) } };
}

const fine = listed('Fine', fineTransfer(110));
const fineZero = listed('Fine', fineTransfer(122, { amount: money(0), amountInclVat: money(0) }));
const fineWithoutDescription = listed('Fine', fineTransfer(123, { description: '' }));
const finesWaived = listed('Fines waived', finesWaivedTransfer(111));
const inactivityFee = listed('Inactivity fee', inactivityFeeTransfer(112));
const writeOff = listed('Debt written off', writeOffTransfer(113));
const invoice = listed('Invoice INV-12', invoiceTransfer(INVOICE_TRANSFER_ID, 'SENT'));
const invoiceReversed = listed('Invoice INV-12', invoiceTransfer(INVOICE_TRANSFER_ID, 'DELETED'));
const invoiceLong = listed('Invoice INV-12', invoiceTransfer(INVOICE_TRANSFER_ID, 'SENT', longInvoiceDescription));
const invoiceCredit = listed('Invoice INV-12 reversed', invoiceCreditTransfer(108));

export const FineDesktop = galleryStory('desktop', fine);
export const FinePhone = galleryStory('phone', fine);
export const FineZeroDesktop = galleryStory('desktop', fineZero);
export const FineZeroPhone = galleryStory('phone', fineZero);
export const FineWithoutDescriptionDesktop = galleryStory('desktop', fineWithoutDescription);
export const FineWithoutDescriptionPhone = galleryStory('phone', fineWithoutDescription);
export const FinesWaivedDesktop = galleryStory('desktop', finesWaived);
export const FinesWaivedPhone = galleryStory('phone', finesWaived);
export const InactivityFeeDesktop = galleryStory('desktop', inactivityFee);
export const InactivityFeePhone = galleryStory('phone', inactivityFee);
export const WriteOffDesktop = galleryStory('desktop', writeOff);
export const WriteOffPhone = galleryStory('phone', writeOff);
export const InvoiceDesktop = galleryStory('desktop', invoice);
export const InvoicePhone = galleryStory('phone', invoice);
export const InvoiceReversedDesktop = galleryStory('desktop', invoiceReversed);
export const InvoiceReversedPhone = galleryStory('phone', invoiceReversed);
export const InvoiceLongDescriptionDesktop = galleryStory('desktop', invoiceLong);
export const InvoiceLongDescriptionPhone = galleryStory('phone', invoiceLong);
export const InvoiceCreditDesktop = galleryStory('desktop', invoiceCredit);
export const InvoiceCreditPhone = galleryStory('phone', invoiceCredit);
