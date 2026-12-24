import { describe, expect, it } from 'vitest';
import { normalizeTillCode, pairFormSchema } from './pair-form.pure';

const schema = pairFormSchema([7, 8]);
const messages = (input: { tillId: string; code: string }) =>
  schema.safeParse(input).error?.issues.map(({ message }) => message);

describe('pairFormSchema', () => {
  it.each(['K7M4PX', 'k7m-4px', ' k7m 4px ', 'K7M–4PX', 'k-7-m-4-p-x'])('accepts %j as K7M4PX', (code) => {
    expect(normalizeTillCode(code)).toBe('K7M4PX');
    expect(schema.parse({ tillId: '7', code })).toEqual({ tillId: 7, code: 'K7M4PX' });
  });

  it.each(['', 'K7M-4P', 'K7M-4PXX', 'K0M4PX', 'KOM4PX', 'K1M4PX', 'KIM4PX', 'KLM4PX', 'K7M_4PX'])(
    'refuses %j',
    (code) => {
      expect(messages({ tillId: '7', code })).toEqual(['codeFormat']);
    },
  );

  it('refuses a missing till and one that is no longer listed', () => {
    expect(messages({ tillId: '', code: 'K7M4PX' })).toEqual(['tillRequired']);
    expect(messages({ tillId: '9', code: 'K7M4PX' })).toEqual(['tillRequired']);
  });
});
