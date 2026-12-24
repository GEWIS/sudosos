import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWindowKeys } from './use-window-keys';

describe('window keys', () => {
  let host: HTMLDivElement;
  let button: HTMLButtonElement;
  let root: Root;
  const onClick = vi.fn<() => void>();

  function Listener({ onKey }: { onKey: (event: KeyboardEvent) => void }) {
    useWindowKeys(onKey);
    return null;
  }

  function render(onKey: (event: KeyboardEvent) => void) {
    act(() => root.render(<Listener onKey={onKey} />));
  }

  function press(key: string) {
    const proceed = button.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
    if (proceed && key === 'Enter') button.click();
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    button = document.createElement('button');
    button.addEventListener('click', onClick);
    document.body.append(host, button);
    button.focus();
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    button.remove();
    onClick.mockReset();
    vi.unstubAllGlobals();
  });

  it('can keep Enter from clicking the focused button', () => {
    render((event) => {
      if (event.key === 'Enter') event.preventDefault();
    });
    press('Enter');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('hears a key before the focused element can stop it', () => {
    const stop = (event: Event) => event.stopPropagation();
    button.addEventListener('keydown', stop);
    const onKey = vi.fn<(event: KeyboardEvent) => void>();
    render(onKey);
    press('5');
    expect(onKey).toHaveBeenCalledTimes(1);
  });

  it('calls the handler of the latest render', () => {
    const first = vi.fn<(event: KeyboardEvent) => void>();
    const second = vi.fn<(event: KeyboardEvent) => void>();
    render(first);
    render(second);
    press('5');
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('stops listening after unmount', () => {
    const onKey = vi.fn<(event: KeyboardEvent) => void>();
    render(onKey);
    act(() => root.unmount());
    press('5');
    expect(onKey).not.toHaveBeenCalled();
  });
});
