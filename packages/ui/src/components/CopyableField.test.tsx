// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CopyableField } from './CopyableField';

const labels = { copy: 'Copy', copied: 'Copied', copyField: 'Copy IBAN' };

function stubClipboard(writeText: (value: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

function Controlled({ onCopy, onCopyError }: { onCopy: () => void; onCopyError?: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <CopyableField
      copied={copied}
      label="IBAN"
      labels={labels}
      onCopyError={onCopyError}
      onCopy={() => {
        setCopied(true);
        onCopy();
      }}
      value="NL22 ABNA 0528195913"
    />
  );
}

afterEach(cleanup);

describe('<CopyableField />', () => {
  it('writes the value to the clipboard and confirms it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    const onCopy = vi.fn();
    render(<Controlled onCopy={onCopy} />);
    const button = screen.getByRole('button', { name: 'Copy IBAN' });
    await act(async () => button.click());
    expect(writeText).toHaveBeenCalledWith('NL22 ABNA 0528195913');
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(button.textContent).toBe('Copied');
  });

  it('does not confirm a copy the clipboard rejects', async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error('denied')));
    const onCopy = vi.fn();
    render(<Controlled onCopy={onCopy} />);
    const button = screen.getByRole('button', { name: 'Copy IBAN' });
    await act(async () => button.click());
    expect(onCopy).not.toHaveBeenCalled();
    expect(button.textContent).toBe('Copy');
  });

  it('does not confirm a copy when there is no clipboard, and reports it', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    const onCopy = vi.fn();
    const onCopyError = vi.fn();
    render(<Controlled onCopy={onCopy} onCopyError={onCopyError} />);
    const button = screen.getByRole('button', { name: 'Copy IBAN' });
    await act(async () => button.click());
    expect(onCopy).not.toHaveBeenCalled();
    expect(onCopyError).toHaveBeenCalledTimes(1);
    expect(button.textContent).toBe('Copy');
  });
});
