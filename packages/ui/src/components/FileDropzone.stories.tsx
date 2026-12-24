import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, fn, userEvent } from 'storybook/test';
import { FileDropzone } from './FileDropzone';

const onFile = fn();

function dragEvent(type: 'dragover' | 'drop', file: File): DragEvent {
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(file);
  return new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer });
}

const meta: Meta<typeof FileDropzone> = {
  title: 'Primitives/FileDropzone',
  component: FileDropzone,
  args: { action: 'Upload image', onFile },
  beforeEach: () => {
    onFile.mockClear();
  },
};

export default meta;
type Story = StoryObj<typeof FileDropzone>;

export const PickedFile: Story = {
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText('Upload image');
    const file = new File(['image'], 'picked.png', { type: 'image/png' });
    await userEvent.upload(input, file);
    await userEvent.upload(input, file);
    await expect(onFile).toHaveBeenCalledTimes(2);
    await expect(onFile).toHaveBeenLastCalledWith(file);
  },
};

export const DroppedFile: Story = {
  play: async ({ canvas }) => {
    const box = canvas.getByText('Upload image').closest('label')!;
    const file = new File(['image'], 'dropped.png', { type: 'image/png' });
    await fireEvent(box, dragEvent('dragover', file));
    await expect(getComputedStyle(box).borderStyle).toBe('solid');
    await fireEvent(box, dragEvent('drop', file));
    await expect(getComputedStyle(box).borderStyle).toBe('dashed');
    await expect(onFile).toHaveBeenCalledTimes(1);
    await expect(onFile).toHaveBeenCalledWith(file);
  },
};

export const KeyboardFocus: Story = {
  play: async ({ canvas }) => {
    await userEvent.tab();
    const input = canvas.getByLabelText('Upload image');
    await expect(input).toHaveFocus();
    await expect(getComputedStyle(input.closest('label')!).outlineStyle).toBe('solid');
  },
};

export const Disabled: Story = {
  args: { action: 'Uploading...', disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText('Uploading...')).toBeDisabled();
    const box = canvas.getByText('Uploading...').closest('label')!;
    const file = new File(['image'], 'late.png', { type: 'image/png' });
    const over = dragEvent('dragover', file);
    await fireEvent(box, over);
    await expect(over.defaultPrevented).toBe(true);
    await expect(getComputedStyle(box).borderStyle).toBe('dashed');
    const drop = dragEvent('drop', file);
    await fireEvent(box, drop);
    await expect(drop.defaultPrevented).toBe(true);
    await expect(onFile).not.toHaveBeenCalled();
  },
};
