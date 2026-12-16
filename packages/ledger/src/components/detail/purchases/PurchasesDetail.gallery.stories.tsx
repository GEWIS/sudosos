import { PURCHASE_NAME, alex, json, purchase, transactionEntry, transfer, transferEntry } from '../detail.fixtures';
import { ReportActionStandIn, galleryMeta, galleryStory, type GalleryCase, type GalleryMeta } from '../gallery-kit';

const meta: GalleryMeta = {
  ...galleryMeta,
  title: 'Ledger/Entry detail gallery/Purchases',
  args: { ...galleryMeta.args, renderPurchaseAction: () => <ReportActionStandIn /> },
};
export default meta;

const ownPurchase: GalleryCase = {
  title: `Purchase at ${PURCHASE_NAME}`,
  args: { entryKey: 'transaction-55' },
  routes: { '/transactions/55': () => json(purchase) },
};

const purchaseForYou: GalleryCase = {
  title: `Purchase at ${PURCHASE_NAME}`,
  args: { entryKey: 'transaction-56' },
  routes: { '/transactions/56': () => json({ ...purchase, id: 56, createdBy: alex }) },
};

const cardPayment: GalleryCase = {
  title: 'Paid by card',
  args: {
    entryKey: 'transfer-104',
    entry: transferEntry(transfer(104, { terminalPayment: { id: 4, transactionId: 55 } })),
  },
};

const sale = { ...purchase, id: 59, from: alex, createdBy: alex };

const saleWithoutWalletDetail: GalleryCase = {
  title: "This entry no longer exists or isn't yours",
  args: { entryKey: 'transaction-59', entry: transactionEntry(sale) },
  routes: { '/transactions/59': () => json(sale) },
};

export const PurchaseDesktop = galleryStory('desktop', ownPurchase);
export const PurchasePhone = galleryStory('phone', ownPurchase);
export const PurchaseForYouDesktop = galleryStory('desktop', purchaseForYou);
export const PurchaseForYouPhone = galleryStory('phone', purchaseForYou);
export const CardPaymentDesktop = galleryStory('desktop', cardPayment);
export const CardPaymentPhone = galleryStory('phone', cardPayment);
export const SaleDesktop = galleryStory('desktop', saleWithoutWalletDetail);
export const SalePhone = galleryStory('phone', saleWithoutWalletDetail);
