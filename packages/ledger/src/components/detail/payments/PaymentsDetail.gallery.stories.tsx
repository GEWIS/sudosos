import type { TransferResponse } from '@sudosos/api';
import { expect } from 'storybook/test';
import { transferEntry } from '../detail.fixtures';
import {
  expectFrame,
  galleryMeta,
  galleryStory,
  type GalleryCase,
  type GalleryMeta,
  type GalleryStory,
  type GalleryViewport,
} from '../gallery-kit';
import { i18n } from '../story-kit';
import { AUDIT_NOTE, IBAN, LONG_DUTCH, payments, STRIPE_ID } from './payments.fixtures';

const meta: GalleryMeta = { ...galleryMeta, title: 'Ledger/Entry detail gallery/Payments' };
export default meta;

type Dialog = Awaited<ReturnType<typeof expectFrame>>;

function listed(title: string, mutation: TransferResponse): GalleryCase {
  return { title, args: { entryKey: `transfer-${mutation.id}`, entry: transferEntry(mutation) } };
}

function checked(viewport: GalleryViewport, gallery: GalleryCase, check: (dialog: Dialog) => void): GalleryStory {
  return {
    ...galleryStory(viewport, gallery),
    play: async ({ canvasElement }) => {
      await i18n.changeLanguage('en');
      check(await expectFrame(canvasElement, gallery.title, viewport));
    },
  };
}

function hides(dialog: Dialog, ...texts: string[]) {
  for (const text of texts) expect(dialog.queryByText(text, { exact: false })).toBeNull();
}

const topUp = listed('Top-up', payments.topUp);
const paymentRequest = listed('Payment request Drinks night paid', payments.paymentRequest);
const transferIn = listed('From Alex Jones', payments.transferIn);
const transferOut = listed('To Alex Jones', payments.transferOut);
const manualCredit = listed('Correction', payments.manualCredit);
const manualDebit = listed('Correction', payments.manualDebit);
const payout = listed('Payout to your bank', payments.payout);
const sellerPayout = listed('Seller payout SP-3', payments.sellerPayout);
const longDutch = listed('From Alex Jones', payments.longDutchTransfer);
const noCounterparty = listed('Transfer received', payments.noCounterparty);
const emptyDescription = listed('To Alex Jones', payments.emptyDescription);
const legacyCardPayment = listed('Correction', payments.legacyCardPayment);
const requestWithoutDescription = listed('Payment request paid', payments.ownRequestWithoutDescription);

const topUpCheck = (dialog: Dialog) => {
  expect(dialog.getByText('Added on')).toBeVisible();
  expect(dialog.getByText('iDEAL or card')).toBeVisible();
  expect(dialog.getByText('Your SudoSOS balance')).toBeVisible();
  hides(dialog, STRIPE_ID);
};
export const TopUpDesktop = checked('desktop', topUp, topUpCheck);
export const TopUpPhone = checked('phone', topUp, topUpCheck);

const requestCheck = (dialog: Dialog) => {
  expect(dialog.getByText('Drinks night', { selector: 'dd' })).toBeVisible();
  expect(dialog.getByText('Requested by Alex Jones')).toBeVisible();
  expect(dialog.getByText('Paid on')).toBeVisible();
  hides(dialog, STRIPE_ID);
};
export const PaymentRequestDesktop = checked('desktop', paymentRequest, requestCheck);
export const PaymentRequestPhone = checked('phone', paymentRequest, requestCheck);

export const TransferInDesktop = galleryStory('desktop', transferIn);
export const TransferInPhone = galleryStory('phone', transferIn);
export const TransferOutDesktop = galleryStory('desktop', transferOut);
export const TransferOutPhone = galleryStory('phone', transferOut);
export const ManualCreditDesktop = galleryStory('desktop', manualCredit);
export const ManualCreditPhone = galleryStory('phone', manualCredit);
export const ManualDebitDesktop = galleryStory('desktop', manualDebit);
export const ManualDebitPhone = galleryStory('phone', manualDebit);

const payoutCheck = (dialog: Dialog) => {
  expect(dialog.getByText('Your bank account')).toBeVisible();
  expect(dialog.getByText('Requested on')).toBeVisible();
  hides(dialog, IBAN, 'S. Smith', 'Payout Request');
};
export const PayoutDesktop = checked('desktop', payout, payoutCheck);
export const PayoutPhone = checked('phone', payout, payoutCheck);

const sellerPayoutCheck = (dialog: Dialog) => {
  expect(dialog.getByText('SP-3', { selector: 'dd' })).toBeVisible();
  expect(dialog.getByText('Period')).toBeVisible();
  hides(dialog, 'Seller payout: SP-3');
};
export const SellerPayoutDesktop = checked('desktop', sellerPayout, sellerPayoutCheck);
export const SellerPayoutPhone = checked('phone', sellerPayout, sellerPayoutCheck);

const longDutchCheck = (dialog: Dialog) => {
  expect(dialog.getByText(LONG_DUTCH)).toBeVisible();
  expect(dialog.getByText('Received on')).toBeVisible();
};
export const LongDutchDescriptionDesktop = checked('desktop', longDutch, longDutchCheck);
export const LongDutchDescriptionPhone = checked('phone', longDutch, longDutchCheck);

const noCounterpartyCheck = (dialog: Dialog) => {
  expect(dialog.getByText('Another account')).toBeVisible();
};
export const NoCounterpartyDesktop = checked('desktop', noCounterparty, noCounterpartyCheck);
export const NoCounterpartyPhone = checked('phone', noCounterparty, noCounterpartyCheck);

const emptyDescriptionCheck = (dialog: Dialog) => {
  expect(dialog.queryByText('Description')).toBeNull();
};
export const EmptyDescriptionDesktop = checked('desktop', emptyDescription, emptyDescriptionCheck);
export const EmptyDescriptionPhone = checked('phone', emptyDescription, emptyDescriptionCheck);

const legacyCheck = (dialog: Dialog) => {
  expect(dialog.getByText('Balance correction')).toBeVisible();
  expect(dialog.queryByText('Reason given')).toBeNull();
  hides(dialog, 'Terminal Payment');
};
export const HiddenServerTemplateDesktop = checked('desktop', legacyCardPayment, legacyCheck);
export const HiddenServerTemplatePhone = checked('phone', legacyCardPayment, legacyCheck);

const requestWithoutDescriptionCheck = (dialog: Dialog) => {
  expect(dialog.getByText('You requested it yourself')).toBeVisible();
  expect(dialog.queryByText('Request')).toBeNull();
  hides(dialog, 'fulfilled externally', AUDIT_NOTE);
};
export const RequestWithoutDescriptionDesktop = checked('desktop', requestWithoutDescription, requestWithoutDescriptionCheck);
export const RequestWithoutDescriptionPhone = checked('phone', requestWithoutDescription, requestWithoutDescriptionCheck);
