import { describe, expect, it } from 'vitest';
import { describeChanges, isBlockValue, type ChangeValue } from './changes.pure';

const euros = (amount: number) => ({ amount, currency: 'EUR', precision: 2 });

function valueOf(field: string, value: unknown): ChangeValue {
  return describeChanges({ [field]: value })[0]!.value;
}

describe('describeChanges', () => {
  it('has nothing to show without details', () => {
    expect(describeChanges(undefined)).toEqual([]);
    expect(describeChanges({})).toEqual([]);
  });

  it('reads each value of one entry by its own shape', () => {
    expect(
      describeChanges({
        priceInclVat: { before: euros(100), after: euros(120) },
        email: { changed: true },
        name: 'Cola',
        products: [3, 5],
      }),
    ).toEqual([
      {
        field: 'priceInclVat',
        value: {
          kind: 'change',
          before: { kind: 'money', cents: 100 },
          after: { kind: 'money', cents: 120 },
        },
      },
      { field: 'email', value: { kind: 'changed' } },
      { field: 'name', value: { kind: 'text', text: 'Cola' } },
      {
        field: 'products',
        value: {
          kind: 'list',
          items: [{ kind: 'reference', text: '#3' }, { kind: 'reference', text: '#5' }],
        },
      },
    ]);
  });

  it.each([[null], [undefined], [''], [[]], [{}]])('shows %j as nothing', (value) => {
    expect(valueOf('attention', value)).toEqual({ kind: 'none' });
    expect(valueOf('attention', { before: value, after: 'Jan' })).toEqual({
      kind: 'change',
      before: { kind: 'none' },
      after: { kind: 'text', text: 'Jan' },
    });
  });

  it('keeps zero and false apart from nothing', () => {
    expect(valueOf('alcoholPercentage', 0)).toEqual({ kind: 'text', text: '0' });
    expect(valueOf('active', false)).toEqual({ kind: 'boolean', value: false });
  });

  it('marks numbers that point to an object, but not counts or settings', () => {
    expect(valueOf('ownerId', 12)).toEqual({ kind: 'reference', text: '#12' });
    expect(valueOf('highVatGroupId', -1)).toEqual({ kind: 'text', text: '-1' });
    expect(valueOf('revision', 12)).toEqual({ kind: 'text', text: '12' });
  });

  it('calls a plain amount a quantity and a Dinero amount money', () => {
    expect(describeChanges({ amount: 2 })[0]).toEqual({
      field: 'quantity',
      value: { kind: 'text', text: '2' },
    });
    expect(describeChanges({ amount: euros(-250) })[0]).toEqual({
      field: 'amount',
      value: { kind: 'money', cents: -250 },
    });
  });

  it.each([
    [{ amount: 100, currency: 'USD', precision: 2 }],
    [{ amount: 100, currency: 'EUR', precision: 3 }],
    [{ amount: '100', currency: 'EUR', precision: 2 }],
    [{ ...euros(100), note: 'x' }],
  ])('does not show %j as euros', (value) => {
    expect(valueOf('price', value).kind).toBe('record');
  });

  it('translates only options it knows and keeps other text as it is', () => {
    expect(valueOf('state', 'SENT')).toEqual({ kind: 'option', field: 'state', option: 'SENT' });
    expect(valueOf('state', 'NEW_STATE')).toEqual({ kind: 'text', text: 'NEW_STATE' });
    expect(valueOf('description', 'SENT')).toEqual({ kind: 'text', text: 'SENT' });
    expect(valueOf('constructor', 'SENT')).toEqual({ kind: 'text', text: 'SENT' });
  });

  it('recognises instants, not every text with a date', () => {
    expect(valueOf('date', '2025-03-01T11:00:00.000Z')).toEqual({
      kind: 'moment',
      iso: '2025-03-01T11:00:00.000Z',
    });
    expect(valueOf('reference', '2025-03-01')).toEqual({ kind: 'text', text: '2025-03-01' });
  });

  it('describes lists of objects, also with a change inside', () => {
    const fines = valueOf('fines', [
      { fineId: 4, amount: euros(500), waivedAmount: { before: euros(500), after: null } },
    ]);
    expect(fines).toEqual({
      kind: 'list',
      items: [
        {
          kind: 'record',
          fields: [
            { field: 'fineId', value: { kind: 'reference', text: '#4' } },
            { field: 'amount', value: { kind: 'money', cents: 500 } },
            {
              field: 'waivedAmount',
              value: { kind: 'change', before: { kind: 'money', cents: 500 }, after: { kind: 'none' } },
            },
          ],
        },
      ],
    });
  });

  it('keeps unknown fields and shapes readable', () => {
    expect(valueOf('somethingNew', { nested: { deep: true } })).toEqual({
      kind: 'record',
      fields: [
        {
          field: 'nested',
          value: { kind: 'record', fields: [{ field: 'deep', value: { kind: 'boolean', value: true } }] },
        },
      ],
    });
    expect(valueOf('odd', { before: 1, after: 2, extra: 3 }).kind).toBe('record');
    expect(valueOf('odd', { changed: false }).kind).toBe('record');
  });
});

describe('isBlockValue', () => {
  it('puts only values with objects on lines of their own', () => {
    expect(isBlockValue(valueOf('products', { before: [1], after: [1, 2] }))).toBe(false);
    expect(isBlockValue(valueOf('permission', { entity: 'Product', action: 'get' }))).toBe(true);
    expect(isBlockValue(valueOf('rows', [{ productId: 1 }]))).toBe(true);
    expect(isBlockValue(valueOf('rows', { before: [], after: [{ productId: 1 }] }))).toBe(true);
  });
});
