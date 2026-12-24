// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sharePicture } from './useSharePicture';

const file = new File(['png'], 'sudosos-wrapped-2027.png', { type: 'image/png' });
const downloads: string[] = [];

beforeEach(() => {
  downloads.length = 0;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stubShareSheet(canShare: boolean, share: () => Promise<void>) {
  vi.stubGlobal('navigator', { canShare: () => canShare, share: vi.fn(share) });
}

it('shares only the picture when the device has a share sheet for files', async () => {
  stubShareSheet(true, async () => {});
  await sharePicture(file);
  expect(navigator.share).toHaveBeenCalledExactlyOnceWith({ files: [file] });
  expect(downloads).toEqual([]);
});

it('does nothing when the member closes the share sheet', async () => {
  stubShareSheet(true, () => Promise.reject(new DOMException('Closed', 'AbortError')));
  await sharePicture(file);
  expect(downloads).toEqual([]);
});

it('downloads the picture when the share sheet refuses it or cannot take files', async () => {
  stubShareSheet(true, () => Promise.reject(new DOMException('Refused', 'NotAllowedError')));
  await sharePicture(file);
  stubShareSheet(false, async () => {});
  await sharePicture(file);
  expect(navigator.share).not.toHaveBeenCalled();
  expect(downloads).toEqual([file.name, file.name]);
});

it('downloads the picture in a browser without a share sheet', async () => {
  vi.stubGlobal('navigator', {});
  await sharePicture(file);
  expect(downloads).toEqual([file.name]);
});
