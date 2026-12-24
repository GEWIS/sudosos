import { describe, expect, it } from 'vitest';
import { idleCardReader, readCard } from './card-reader.pure';

function type(keys: string[], state = idleCardReader, from = 0) {
  let result = readCard(state, keys[0]!, from);
  keys.slice(1).forEach((key, index) => {
    result = readCard(result.state, key, from + (index + 1) * 5);
  });
  return result;
}

describe('the card reader', () => {
  it('gives the code without the prefix', () => {
    expect(type(['n', 'f', 'c', '0', '4', 'e', '1', 'Enter'])).toMatchObject({ code: '04e1' });
  });

  it('keeps the case, skips Shift and takes Enter on the number pad', () => {
    expect(type(['n', 'f', 'c', 'Shift', 'A', 'b', 'NumpadEnter'])).toMatchObject({ code: 'Ab' });
  });

  it('leaves other keys alone', () => {
    expect(type(['5']).handled).toBe(false);
  });

  it('keeps every key after an n to itself', () => {
    expect(type(['n', '5']).handled).toBe(true);
    expect(type(['n', 'Backspace']).handled).toBe(true);
    expect(type(['n', 'f', 'c', '1', 'Enter']).handled).toBe(true);
  });

  it('gives no code without both a prefix and a code', () => {
    expect(type(['n', 'f', 'c', 'Enter']).code).toBeUndefined();
    expect(type(['n', 'x', '1', 'Enter']).code).toBeUndefined();
  });

  it('starts over after Enter', () => {
    const done = type(['n', 'f', 'c', '1', 'Enter']);
    expect(readCard(done.state, '5', 30).handled).toBe(false);
  });

  it('drops a card that does not finish within one second', () => {
    const stray = type(['n']);
    expect(readCard(stray.state, '5', 1000).handled).toBe(true);
    expect(readCard(stray.state, '5', 1001).handled).toBe(false);
    expect(type(['n', 'f', 'c', '7', 'Enter'], stray.state, 1001).code).toBe('7');
  });

  it('reads a card that follows a stray n, however late in its second', () => {
    const stray = type(['n']);
    const start = readCard(stray.state, 'n', 990);
    expect(start.handled).toBe(true);
    expect(type(['f', 'c', '7', 'Enter'], start.state, 1100).code).toBe('7');
  });

  it('keeps an n inside a code', () => {
    expect(type(['n', 'f', 'c', 'n', '7', 'Enter']).code).toBe('n7');
  });
});
