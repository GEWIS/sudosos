// @vitest-environment happy-dom
import { createSudososI18n } from '@sudosos/i18n';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { ProductImageCard } from './ProductImageCard';

const i18n = createSudososI18n({ en: { catalog: en }, nl: { catalog: nl } });

function mockNextImage(width: number, height: number, shouldFail = false) {
  const OriginalImage = globalThis.Image;
  class FakeImage {
    public naturalWidth = width;
    public naturalHeight = height;
    public onload: (() => void) | null = null;
    public onerror: (() => void) | null = null;
    public set src(_value: string) {
      queueMicrotask(() => {
        if (shouldFail) {
          this.onerror?.();
        } else {
          this.onload?.();
        }
      });
    }
  }
  Object.defineProperty(globalThis, 'Image', { value: FakeImage, configurable: true });
  return () => {
    Object.defineProperty(globalThis, 'Image', { value: OriginalImage, configurable: true });
  };
}

function triggerFile(input: HTMLInputElement, file: File) {
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('ProductImageCard', () => {
  let host: HTMLDivElement;
  let root: Root;
  let restoreImage: (() => void) | null = null;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  });

  afterEach(() => {
    restoreImage?.();
    restoreImage = null;
    act(() => {
      root.unmount();
    });
    host.remove();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('validates unsupported MIME, oversized file, unreadable, too small, bad ratio, and uploads valid file', async () => {
    const onUpload = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Upload boom'));
    const onRemove = vi.fn().mockResolvedValue(undefined);

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ProductImageCard
            canManageImage
            imageFilename={null}
            isRemoving={false}
            isUploading={false}
            onRemove={onRemove}
            onUpload={onUpload}
            productName="Pils"
          />
        </I18nextProvider>,
      );
    });

    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;

    await act(async () => {
      triggerFile(input, new File(['pdf'], 'doc.pdf', { type: 'application/pdf' }));
    });
    expect(host.textContent).toContain('Unsupported file type');

    const bigFile = new File(['x'], 'huge.png', { type: 'image/png' });
    Object.defineProperty(bigFile, 'size', { value: 11 * 1024 * 1024 });
    await act(async () => {
      triggerFile(input, bigFile);
    });
    expect(host.textContent).toContain('10 MB or smaller');

    restoreImage = mockNextImage(0, 0, true);
    await act(async () => {
      triggerFile(input, new File(['png'], 'bad.png', { type: 'image/png' }));
      await Promise.resolve();
    });
    expect(host.textContent).toContain('Could not read image dimensions');
    restoreImage();

    restoreImage = mockNextImage(32, 32);
    await act(async () => {
      triggerFile(input, new File(['png'], 'tiny.png', { type: 'image/png' }));
      await Promise.resolve();
    });
    expect(host.textContent).toContain('at least 64x64');
    restoreImage();

    restoreImage = mockNextImage(100, 200);
    await act(async () => {
      triggerFile(input, new File(['png'], 'wide.png', { type: 'image/png' }));
      await Promise.resolve();
    });
    expect(host.textContent).toContain('square');
    restoreImage();

    restoreImage = mockNextImage(100, 100);
    const validFile = new File(['png'], 'ok.png', { type: 'image/png' });
    await act(async () => {
      triggerFile(input, validFile);
      await Promise.resolve();
    });
    expect(onUpload).toHaveBeenCalledWith(validFile);
    expect(host.textContent).toContain('Product image updated.');

    await act(async () => {
      triggerFile(input, validFile);
      await Promise.resolve();
    });
    expect(host.textContent).toContain('Upload boom');
  });

  it('shows existing image, removes via confirmation dialog, and handles remove error', async () => {
    const onRemove = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Delete boom'));

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ProductImageCard
            canManageImage
            imageFilename="abc.png"
            isRemoving={false}
            isUploading={false}
            onRemove={onRemove}
            onUpload={vi.fn()}
            productName="Pils"
          />
        </I18nextProvider>,
      );
    });

    const img = host.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/static/products/abc.png');

    const removeTrigger = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Remove image'),
    );
    await act(async () => {
      removeTrigger?.click();
    });

    const dialogButtons = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    );
    const confirmRemove = dialogButtons.find((b) => b.textContent === 'Remove image');
    await act(async () => {
      confirmRemove?.click();
    });
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Product image removed.');

    await act(async () => {
      removeTrigger?.click();
    });
    const confirmRemoveAgain = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((b) => b.textContent === 'Remove image');
    await act(async () => {
      confirmRemoveAgain?.click();
    });
    expect(host.textContent).toContain('Delete boom');
  });

  it('hides upload and remove controls when canManageImage is false', async () => {
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ProductImageCard
            canManageImage={false}
            imageFilename={null}
            isRemoving={false}
            isUploading={false}
            onRemove={vi.fn()}
            onUpload={vi.fn()}
            productName="Pils"
          />
        </I18nextProvider>,
      );
    });

    expect(host.querySelector('input[type="file"]')).toBeNull();
    expect(host.textContent).not.toContain('Upload image');

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ProductImageCard
            canManageImage
            imageFilename="abc.png"
            isRemoving
            isUploading
            onRemove={vi.fn()}
            onUpload={vi.fn()}
            productName="Pils"
          />
        </I18nextProvider>,
      );
    });
    expect(host.textContent).toContain('Uploading...');
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });

  it('keeps the remove dialog open while the request runs', async () => {
    const render = (isRemoving: boolean) =>
      act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <ProductImageCard
              canManageImage
              imageFilename="abc.png"
              isRemoving={isRemoving}
              isUploading={false}
              onRemove={vi.fn()}
              onUpload={vi.fn()}
              productName="Pils"
            />
          </I18nextProvider>,
        );
      });
    const pressClose = () =>
      act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());

    await render(false);
    await act(async () => {
      Array.from(host.querySelectorAll('button'))
        .find((b) => b.textContent === 'Remove image')!
        .click();
    });
    await render(true);
    await pressClose();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    await render(false);
    await pressClose();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
