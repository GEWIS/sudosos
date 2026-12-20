import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { BannerImageField, type BannerImageFieldProps } from './BannerImageField';

const i18n = createSudososI18n({ en: { operations: en }, nl: { operations: nl } });

const VALID_PNG =
  'iVBORw0KGgoAAAANSUhEUgAABAAAAACACAIAAAAagIwfAAAACXBIWXMAAAPoAAAD6AG1e1JrAAACTklEQVR42u3XQQ0AAAjEsPOCCPxbQBE6CE2qYL9lqgEAgCciAQAAGAAAAMAAAAAABgAAADAAAACAAQAAAAwAAABgAAAAAAMAAAAYAAAAwAAAAAAGAAAADAAAAGAAAAAAAwAAABgAAADAAAAAAAYAAAAwAAAAgAEAAAAMAAAAYAAAAAADAAAABgAAADAAAACAAQAAAAwAAABgAAAAAAMAAAAYAAAAwAAAAAAGAAAAMAAAAIABAAAAAwAAABgAAADAAAAAAAYAAAAwAAAAgAEAAAAMAAAAYAAAAAADAAAAGAAAAMAAAACAAQAAAAwAAABgAAAAAAMAAAAYAAAAwAAAAAAGAAAAMAAAAIABAAAADAAAAGAAAAAAAwAAAAYAAAAwAAAAgAEAAAAMAAAAYAAAAAADAAAAGAAAAMAAAAAABgAAADAAAACAAQAAAAMAAAAYAAAAwAAAAAAGAAAAMAAAAIABAAAADAAAAGAAAAAAAwAAABgAAADAAAAAgAEAAAAMAAAAYAAAAAADAAAAGAAAAMAAAAAABgAAADAAAACAAQAAAAwAAABgAAAAwAAAAAAGAAAAMAAAAIABAAAADAAAAGAAAAAAAwAAABgAAADAAAAAAAYAAAAwAAAAYABUAAAAAwAAABgAAADAAAAAAAYAAAAwAAAAgAEAAAAMAAAAYAAAAAADAAAAGAAAAMAAAACAAQAAAAwAAABgAAAAAAMAAAAYAAAAwAAAAAAGAAAAMAAAAIABAAAADAAAAGAAAADAAAAAAAYAAAAwAAAAwC0LC+0jKfk9xZ0AAAAASUVORK5CYII=';
const WRONG_ASPECT_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAA+gAAABkCAIAAACaW42NAAAACXBIWXMAAAPoAAAD6AG1e1JrAAABy0lEQVR42u3WMQ0AAAzDsCIZzuEcotHoYckIciWzBwAAlIsEAABg3AEAAOMOAADGHQAAMO4AAIBxBwAA4w4AABh3AADAuAMAgHEHAACMOwAAGHcAAMC4AwAAxh0AAIw7AABg3AEAAOMOAADGHQAAMO4AAIBxBwAA4w4AABh3AAAw7gAAgHEHAACMOwAAGHcAAMC4AwAAxh0AAIw7AABg3AEAwLgDAADGHQAAMO4AAGDcAQAA4w4AABh3AAAw7gAAgHEHAACMOwAAGHcAAMC4AwCAcQcAAIw7AABg3AEAwLgDAADGHQAAMO4AAGDcAQAA4w4AAMYdAAAw7gAAgHEHAADjDgAAGHcAAMC4AwCAcQcAAIw7AABg3AEAwLgDAADGHQAAjDsAAGDcAQAA4w4AAMYdAAAw7gAAgHEHAADjDgAAGHcAADDuAACAcQcAAIw7AAAYdwAAwLgDAADGHQAAjDsAAGDcAQAA4w4AAMYdAAAw7gAAYNwBAADjDgAAGHcAADDuAACAcQcAAIw7AAAYdwAAwLgDAIBxBwAAjDsAAGDcAQDAuAMAAMYdAAAw7gAAYNwBAADjDgAAGHcAADDuAACAcQcAAOMOAAA0eYEecSzcUWaAAAAAAElFTkSuQmCC';

function fileFromBase64(base64: string, name: string): File {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  return new File([bytes], name, { type: 'image/png' });
}

function FieldHarness({ onFileChange = fn() }: Partial<Pick<BannerImageFieldProps, 'onFileChange'>>) {
  const [file, setFile] = useState<File | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <BannerImageField
        description="PNG, JPEG, WebP or GIF; at least 512x64px; aspect ratio 8:1 (+/- 20%)."
        id="story-banner-image"
        label="Image"
        onFileChange={(next) => {
          setFile(next);
          onFileChange(next);
        }}
      />
      <p>Selected: {file?.name ?? 'none'}</p>
    </div>
  );
}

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
  render: () => <FieldHarness />,
};

export default meta;
type Story = StoryObj<typeof BannerImageField>;

export const A11y: Story = {
  args: {
    description: 'PNG, JPEG, WebP or GIF; at least 512x64px; aspect ratio 8:1 (+/- 20%).',
    id: 'story-banner-image',
    label: 'Image',
    onFileChange: fn(),
  },
};

export const ValidUpload: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText('Image');
    await userEvent.upload(input, fileFromBase64(VALID_PNG, 'banner.png'));
    await expect(await canvas.findByText('Selected: banner.png')).toBeVisible();
    await expect(document.querySelector('img')).not.toBeNull();
  },
};

export const RejectsWrongAspect: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText('Image');
    await userEvent.upload(input, fileFromBase64(WRONG_ASPECT_PNG, 'wrong.png'));
    await expect(await canvas.findByText(/aspect ratio must be 8:1/)).toBeVisible();
    await expect(await canvas.findByText('Selected: none')).toBeVisible();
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
      description="PNG, JPEG, WebP or GIF; at least 512x64px; aspect ratio 8:1 (+/- 20%)."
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
