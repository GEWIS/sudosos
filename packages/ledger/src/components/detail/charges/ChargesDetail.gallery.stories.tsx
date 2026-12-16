import { ACCOUNT_ID, transfer, transferEntry } from '../detail.fixtures';
import { galleryMeta, galleryStory, type GalleryCase, type GalleryMeta } from '../gallery-kit';
import { fineTransfer, invoice } from './charges.fixtures';

const meta: GalleryMeta = { ...galleryMeta, title: 'Ledger/Entry detail gallery/Charges' };
export default meta;

const me = { id: ACCOUNT_ID } as never;

function listed(title: string, mutation: ReturnType<typeof transfer>): GalleryCase {
  return { title, args: { entryKey: `transfer-${mutation.id}`, entry: transferEntry(mutation) } };
}

const fine = listed('Fine', fineTransfer(110));
const finesWaived = listed('Fines waived', transfer(111, { waivedFines: { fines: [] } }));
const inactivityFee = listed(
  'Inactivity fee',
  transfer(112, { to: undefined, from: me, inactiveAdministrativeCost: { id: 1 } as never }),
);
const writeOff = listed('Debt written off', transfer(113, { writeOff: { id: 1 } as never }));
const invoiceEntry = listed('Invoice INV-12', transfer(106, { invoice: invoice('SENT') }));
const invoiceCredit = listed(
  'Invoice INV-12 reversed',
  transfer(108, { to: undefined, from: me, creditInvoice: invoice('DELETED') }),
);

export const FineDesktop = galleryStory('desktop', fine);
export const FinePhone = galleryStory('phone', fine);
export const FinesWaivedDesktop = galleryStory('desktop', finesWaived);
export const FinesWaivedPhone = galleryStory('phone', finesWaived);
export const InactivityFeeDesktop = galleryStory('desktop', inactivityFee);
export const InactivityFeePhone = galleryStory('phone', inactivityFee);
export const WriteOffDesktop = galleryStory('desktop', writeOff);
export const WriteOffPhone = galleryStory('phone', writeOff);
export const InvoiceDesktop = galleryStory('desktop', invoiceEntry);
export const InvoicePhone = galleryStory('phone', invoiceEntry);
export const InvoiceCreditDesktop = galleryStory('desktop', invoiceCredit);
export const InvoiceCreditPhone = galleryStory('phone', invoiceCredit);
