import { describe, expect, it } from 'vitest';
import { pinFormSchema } from './pin-form.pure';

function messages(pin: string, repeat = pin) {
  const result = pinFormSchema.safeParse({ pin, repeat });
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
}

describe('pinFormSchema', () => {
  it('accepts four digits typed twice', () => {
    expect(messages('1357')).toEqual([]);
    expect(messages('0000')).toEqual([]);
  });

  it.each(['12a4', '123', ' 123', '-123', '0x1F', '１２３４', '12345', '1234 ', '', '1e3'])(
    'refuses %j, which the backend would accept or the till cannot type',
    (pin) => {
      expect(messages(pin)).toEqual(['pin: till.pinFormat', 'repeat: till.pinFormat']);
    },
  );

  it('says the PINs do not match only when both are four digits', () => {
    expect(messages('1357', '1358')).toEqual(['repeat: till.pinMismatch']);
    expect(messages('12a4', '1358')).toEqual(['pin: till.pinFormat']);
  });
});
