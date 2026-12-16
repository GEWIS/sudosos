import { PURCHASE_NAME, alex, json, purchase, transactionEntry, transferEntry } from '../detail.fixtures';
import { ReportActionStandIn, galleryMeta, galleryStory, type GalleryCase, type GalleryMeta } from '../gallery-kit';
import {
  LONG_DUTCH_POINT_OF_SALE,
  cardPayment,
  cardPaymentForDeletedPurchase,
  longDutchNames,
  longReceipt,
  purchaseForYou,
  purchasePaidByCard,
  unlinkedCardPayment,
} from './purchases.fixtures';

const meta: GalleryMeta = {
  ...galleryMeta,
  title: 'Ledger/Entry detail gallery/Purchases',
  args: { ...galleryMeta.args, renderPurchaseAction: () => <ReportActionStandIn /> },
};
export default meta;

const title = `Purchase at ${PURCHASE_NAME}`;

const ownPurchase: GalleryCase = {
  title,
  args: { entryKey: 'transaction-55' },
  routes: { '/transactions/55': () => json(purchase) },
};

const enteredForYou: GalleryCase = {
  title,
  args: { entryKey: 'transaction-56' },
  routes: { '/transactions/56': () => json(purchaseForYou) },
};

const paidByCard: GalleryCase = {
  title,
  args: { entryKey: 'transaction-57' },
  routes: { '/transactions/57': () => json(purchasePaidByCard) },
};

const longReceiptCase: GalleryCase = {
  title,
  args: { entryKey: 'transaction-60' },
  routes: { '/transactions/60': () => json(longReceipt) },
};

const longDutchNamesCase: GalleryCase = {
  title: `Purchase at ${LONG_DUTCH_POINT_OF_SALE}`,
  args: { entryKey: 'transaction-61' },
  routes: { '/transactions/61': () => json(longDutchNames) },
};

const linkedCardPayment: GalleryCase = {
  title: 'Paid by card',
  args: { entryKey: 'transfer-104', entry: transferEntry(cardPayment) },
  routes: { '/transactions/57': () => json(purchasePaidByCard) },
};

const cardPaymentWithoutPurchase: GalleryCase = {
  title: 'Paid by card',
  args: { entryKey: 'transfer-105', entry: transferEntry(unlinkedCardPayment) },
};

const cardPaymentPurchaseGone: GalleryCase = {
  title: 'Paid by card',
  args: { entryKey: 'transfer-106', entry: transferEntry(cardPaymentForDeletedPurchase) },
};

const sale = { ...purchase, id: 59, from: alex, createdBy: alex };

const saleWithoutWalletDetail: GalleryCase = {
  title: "This entry no longer exists or isn't yours",
  args: { entryKey: 'transaction-59', entry: transactionEntry(sale) },
  routes: { '/transactions/59': () => json(sale) },
};

export const PurchaseDesktop = galleryStory('desktop', ownPurchase);
export const PurchasePhone = galleryStory('phone', ownPurchase);
export const PurchaseForYouDesktop = galleryStory('desktop', enteredForYou);
export const PurchaseForYouPhone = galleryStory('phone', enteredForYou);
export const PurchasePaidByCardDesktop = galleryStory('desktop', paidByCard);
export const PurchasePaidByCardPhone = galleryStory('phone', paidByCard);
export const LongReceiptDesktop = galleryStory('desktop', longReceiptCase);
export const LongReceiptPhone = galleryStory('phone', longReceiptCase);
export const LongDutchNamesDesktop = galleryStory('desktop', longDutchNamesCase);
export const LongDutchNamesPhone = galleryStory('phone', longDutchNamesCase);
export const CardPaymentDesktop = galleryStory('desktop', linkedCardPayment);
export const CardPaymentPhone = galleryStory('phone', linkedCardPayment);
export const CardPaymentWithoutPurchaseDesktop = galleryStory('desktop', cardPaymentWithoutPurchase);
export const CardPaymentWithoutPurchasePhone = galleryStory('phone', cardPaymentWithoutPurchase);
export const CardPaymentPurchaseGoneDesktop = galleryStory('desktop', cardPaymentPurchaseGone);
export const CardPaymentPurchaseGonePhone = galleryStory('phone', cardPaymentPurchaseGone);
export const SaleDesktop = galleryStory('desktop', saleWithoutWalletDetail);
export const SalePhone = galleryStory('phone', saleWithoutWalletDetail);
