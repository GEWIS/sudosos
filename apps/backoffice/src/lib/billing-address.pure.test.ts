import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { billingAddressShape, optionalText, requiredText } from './billing-address.pure';

const messages = (schema: z.ZodType, value: unknown) =>
  schema.safeParse(value).error?.issues.map((issue) => issue.message) ?? [];

describe('billing address fields', () => {
  it('trims and accepts up to 255 characters', () => {
    expect(requiredText.parse('  Den Dolech 2  ')).toBe('Den Dolech 2');
    expect(requiredText.parse(` ${'a'.repeat(255)} `)).toHaveLength(255);
  });

  it('reports whitespace-only as required and 256 characters as tooLong', () => {
    expect(messages(requiredText, '   ')).toEqual(['required']);
    expect(messages(requiredText, 'a'.repeat(256))).toEqual(['tooLong']);
    expect(messages(optionalText, 'a'.repeat(256))).toEqual(['tooLong']);
  });

  it('lets optional text be empty', () => {
    expect(optionalText.parse('   ')).toBe('');
  });

  it('requires every address field', () => {
    const schema = z.object(billingAddressShape);
    const result = schema.safeParse({ street: '', postalCode: '', city: '', country: '' });
    expect(result.error?.issues.map((issue) => [issue.path[0], issue.message])).toEqual([
      ['street', 'required'],
      ['postalCode', 'required'],
      ['city', 'required'],
      ['country', 'required'],
    ]);
  });
});
