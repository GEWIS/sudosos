import { hang, json, money, transfer } from './detail.fixtures';
import { galleryMeta, galleryStory, type GalleryCase, type GalleryMeta } from './gallery-kit';

const meta: GalleryMeta = { ...galleryMeta, title: 'Ledger/Entry detail gallery/Shared states' };
export default meta;

const unreadable: GalleryCase = {
  title: "Entry can't be shown",
  args: { entryKey: 'transfer-121' },
  routes: { '/transfers/121': () => json(transfer(121, { amountInclVat: { ...money(10), currency: 'USD' } })) },
};

const loading: GalleryCase = {
  title: 'Loading entry',
  args: { entryKey: 'transaction-55' },
  routes: { '/transactions/55': hang },
};

const failed: GalleryCase = {
  title: 'Could not load this entry',
  args: { entryKey: 'transfer-140' },
  routes: { '/transfers/140': () => json({ message: 'boom' }, 500) },
};

const notFound: GalleryCase = {
  title: "This entry no longer exists or isn't yours",
  args: { entryKey: 'transfer-404' },
  routes: { '/transfers/404': () => json({}, 404) },
};

export const UnreadableDesktop = galleryStory('desktop', unreadable);
export const UnreadablePhone = galleryStory('phone', unreadable);
export const LoadingDesktop = galleryStory('desktop', loading);
export const LoadingPhone = galleryStory('phone', loading);
export const FailedDesktop = galleryStory('desktop', failed);
export const FailedPhone = galleryStory('phone', failed);
export const NotFoundDesktop = galleryStory('desktop', notFound);
export const NotFoundPhone = galleryStory('phone', notFound);
