import { ACCOUNT_ID, alex, transfer, transferEntry } from '../detail.fixtures';
import { galleryMeta, galleryStory, type GalleryCase, type GalleryMeta } from '../gallery-kit';
import { settledRequest } from './payments.fixtures';

const meta: GalleryMeta = { ...galleryMeta, title: 'Ledger/Entry detail gallery/Payments' };
export default meta;

const me = { id: ACCOUNT_ID } as never;

function listed(title: string, mutation: ReturnType<typeof transfer>): GalleryCase {
  return { title, args: { entryKey: `transfer-${mutation.id}`, entry: transferEntry(mutation) } };
}

const topUp = listed('Top-up', transfer(101, { deposit: { id: 1 } as never }));
const paymentRequest = listed('Payment request Drinks night paid', transfer(102, { paymentRequest: settledRequest }));
const transferIn = listed('From Alex Jones', transfer(115, { from: alex, description: 'Thanks for the drinks' }));
const transferOut = listed('To Alex Jones', transfer(116, { to: alex, from: me, description: 'Your share of the pizza' }));
const manualCredit = listed('Correction', transfer(117, { description: 'Opening correction' }));
const manualDebit = listed('Correction', transfer(118, { from: me, to: undefined, description: 'Scenario debt' }));
const payout = listed(
  'Payout to your bank',
  transfer(109, { to: undefined, from: me, payoutRequest: { id: 3, createdAt: '2026-12-10T09:00:00Z' } as never }),
);
const sellerPayout = listed(
  'Seller payout SP-3',
  transfer(114, {
    to: undefined,
    from: me,
    sellerPayout: { id: 2, reference: 'SP-3', startDate: '2026-11-01T00:00:00Z', endDate: '2026-12-01T00:00:00Z' } as never,
  }),
);

export const TopUpDesktop = galleryStory('desktop', topUp);
export const TopUpPhone = galleryStory('phone', topUp);
export const PaymentRequestDesktop = galleryStory('desktop', paymentRequest);
export const PaymentRequestPhone = galleryStory('phone', paymentRequest);
export const TransferInDesktop = galleryStory('desktop', transferIn);
export const TransferInPhone = galleryStory('phone', transferIn);
export const TransferOutDesktop = galleryStory('desktop', transferOut);
export const TransferOutPhone = galleryStory('phone', transferOut);
export const ManualCreditDesktop = galleryStory('desktop', manualCredit);
export const ManualCreditPhone = galleryStory('phone', manualCredit);
export const ManualDebitDesktop = galleryStory('desktop', manualDebit);
export const ManualDebitPhone = galleryStory('phone', manualDebit);
export const PayoutDesktop = galleryStory('desktop', payout);
export const PayoutPhone = galleryStory('phone', payout);
export const SellerPayoutDesktop = galleryStory('desktop', sellerPayout);
export const SellerPayoutPhone = galleryStory('phone', sellerPayout);
