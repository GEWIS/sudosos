import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fireEvent, fn, userEvent, waitFor } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { BannerImageField } from './BannerImageField';

const i18n = createSudososI18n({ en: { operations: en }, nl: { operations: nl } });

const VALID_PNG =
  'iVBORw0KGgoAAAANSUhEUgAABAAAAACACAIAAAAagIwfAAAACXBIWXMAAAPoAAAD6AG1e1JrAAACTklEQVR42u3XQQ0AAAjEsPOCCPxbQBE6CE2qYL9lqgEAgCciAQAAGAAAAMAAAAAABgAAADAAAACAAQAAAAwAAABgAAAAAAMAAAAYAAAAwAAAAAAGAAAADAAAAGAAAAAAAwAAABgAAADAAAAAAAYAAAAwAAAAgAEAAAAMAAAAYAAAAAADAAAABgAAADAAAACAAQAAAAwAAABgAAAAAAMAAAAYAAAAwAAAAAAGAAAAMAAAAIABAAAAAwAAABgAAADAAAAAAAYAAAAwAAAAgAEAAAAMAAAAYAAAAAADAAAAGAAAAMAAAACAAQAAAAwAAABgAAAAAAMAAAAYAAAAwAAAAAAGAAAAMAAAAIABAAAADAAAAGAAAAAAAwAAAAYAAAAwAAAAgAEAAAAMAAAAYAAAAAADAAAAGAAAAMAAAAAABgAAADAAAACAAQAAAAMAAAAYAAAAwAAAAAAGAAAAMAAAAIABAAAADAAAAGAAAAAAAwAAABgAAADAAAAAgAEAAAAMAAAAYAAAAAADAAAAGAAAAMAAAAAABgAAADAAAACAAQAAAAwAAABgAAAAwAAAAAAGAAAAMAAAAIABAAAADAAAAGAAAAAAAwAAABgAAADAAAAAAAYAAAAwAAAAYABUAAAAAwAAABgAAADAAAAAAAYAAAAwAAAAgAEAAAAMAAAAYAAAAAADAAAAGAAAAMAAAACAAQAAAAwAAABgAAAAAAMAAAAYAAAAwAAAAAAGAAAAMAAAAIABAAAADAAAAGAAAADAAAAAAAYAAAAwAAAAwC0LC+0jKfk9xZ0AAAAASUVORK5CYII=';
const WRONG_ASPECT_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAA+gAAABkCAIAAACaW42NAAAACXBIWXMAAAPoAAAD6AG1e1JrAAABy0lEQVR42u3WMQ0AAAzDsCIZzuEcotHoYckIciWzBwAAlIsEAABg3AEAAOMOAADGHQAAMO4AAIBxBwAA4w4AABh3AADAuAMAgHEHAACMOwAAGHcAAMC4AwAAxh0AAIw7AABg3AEAAOMOAADGHQAAMO4AAIBxBwAA4w4AABh3AAAw7gAAgHEHAACMOwAAGHcAAMC4AwAAxh0AAIw7AABg3AEAwLgDAADGHQAAMO4AAGDcAQAA4w4AABh3AAAw7gAAgHEHAACMOwAAGHcAAMC4AwCAcQcAAIw7AABg3AEAwLgDAADGHQAAMO4AAGDcAQAA4w4AAMYdAAAw7gAAgHEHAADjDgAAGHcAAMC4AwCAcQcAAIw7AABg3AEAwLgDAADGHQAAjDsAAGDcAQAA4w4AAMYdAAAw7gAAgHEHAADjDgAAGHcAADDuAACAcQcAAIw7AAAYdwAAwLgDAADGHQAAjDsAAGDcAQAA4w4AAMYdAAAw7gAAYNwBAADjDgAAGHcAADDuAACAcQcAAIw7AAAYdwAAwLgDAIBxBwAAjDsAAGDcAQDAuAMAAMYdAAAw7gAAYNwBAADjDgAAGHcAADDuAACAcQcAAOMOAAA0eYEecSzcUWaAAAAAAElFTkSuQmCC';

function fileFromBase64(base64: string, name: string): File {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  return new File([bytes], name, { type: 'image/png' });
}

function dropEvent(file: File): DragEvent {
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(file);
  return new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer });
}

const onFileChange = fn();
const enlargeExisting = fn();

const meta: Meta<typeof BannerImageField> = {
  title: 'Backoffice/Operations/BannerImageField',
  component: BannerImageField,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  args: {
    description: en.banners.form.imageHint,
    id: 'story-banner-image',
    label: 'Image',
    onFileChange,
  },
  beforeEach: () => {
    onFileChange.mockClear();
  },
};

export default meta;
type Story = StoryObj<typeof BannerImageField>;

export const A11y: Story = {};

export const ValidUpload: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Upload image')).toBeVisible();
    const input = canvas.getByLabelText('Image');
    const file = fileFromBase64(VALID_PNG, 'banner.png');
    await userEvent.upload(input, file);
    await expect(await canvas.findByText('Replace image')).toBeVisible();
    await expect(document.querySelector('img')).not.toBeNull();
    await waitFor(() => expect(onFileChange).toHaveBeenLastCalledWith(file));
  },
};

export const DroppedFile: Story = {
  play: async ({ canvas }) => {
    const dropzone = canvas.getByTestId('banner-image-dropzone');
    const file = fileFromBase64(VALID_PNG, 'dropped.png');
    await fireEvent(dropzone, dropEvent(file));
    await expect(await canvas.findByText('Replace image')).toBeVisible();
    await waitFor(() => expect(onFileChange).toHaveBeenLastCalledWith(file));

    await fireEvent(dropzone, dropEvent(new File(['text'], 'notes.txt', { type: 'text/plain' })));
    await expect(await canvas.findByRole('alert')).toBeVisible();
    await expect(onFileChange).toHaveBeenLastCalledWith(null);
    await expect(canvas.getByText('Upload image')).toBeVisible();
  },
};

export const KeyboardFocus: Story = {
  play: async ({ canvas }) => {
    await userEvent.tab();
    await expect(canvas.getByLabelText('Image')).toHaveFocus();
    await expect(getComputedStyle(canvas.getByTestId('banner-image-dropzone')).outlineStyle).toBe(
      'solid',
    );
  },
};

export const RejectsWrongAspect: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText('Image');
    await userEvent.upload(input, fileFromBase64(WRONG_ASPECT_PNG, 'wrong.png'));
    await expect(await canvas.findByText(/aspect ratio must be 8:1/)).toBeVisible();
    await expect(onFileChange).toHaveBeenLastCalledWith(null);
  },
};

export const RejectsInvalidImage: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText('Image');
    await userEvent.upload(
      input,
      new File(['not an image'], 'broken.png', { type: 'image/png' }),
    );
    await expect(await canvas.findByText('File is not a valid or supported image.')).toBeVisible();
  },
};

export const EnlargeExistingImage: Story = {
  render: () => (
    <BannerImageField
      description={en.banners.form.imageHint}
      enlargeLabel="Enlarge current banner"
      existingUrl="/static/banners/current.png"
      id="story-banner-image"
      label="Image"
      onEnlarge={enlargeExisting}
      onFileChange={fn()}
    />
  ),
  play: async ({ canvas }) => {
    enlargeExisting.mockClear();
    await userEvent.click(canvas.getByRole('button', { name: 'Enlarge current banner' }));
    await expect(enlargeExisting).toHaveBeenCalledWith('/static/banners/current.png');
  },
};
