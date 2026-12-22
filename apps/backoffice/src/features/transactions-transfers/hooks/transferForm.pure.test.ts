import { ApiError } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  buildTransferRequest,
  mapTransferError,
  parseAccountId,
  parseEurosToCents,
  transferAccountOptions,
  transferFormDefaults,
  transferFormSchema,
} from './transferForm.pure';

describe('transfer form', () => {
  it('validates amounts, descriptions and required distinct sides', () => {
    expect(parseEurosToCents('5')).toBe(500);
    expect(parseEurosToCents('5,50')).toBe(550);
    expect(parseEurosToCents('0')).toBeNull();
    expect(parseEurosToCents('-1')).toBeNull();
    expect(parseEurosToCents('abc')).toBeNull();
    expect(parseAccountId('7')).toBe(7);
    expect(parseAccountId('0')).toBeUndefined();
    expect(parseAccountId('x')).toBeUndefined();

    expect(
      transferFormSchema.safeParse({
        direction: 'credit',
        toId: '2',
        amount: '5.00',
        description: '  Refund  ',
      }).success,
    ).toBe(true);
    expect(
      transferFormSchema.safeParse({
        direction: 'credit',
        amount: '5.00',
        description: 'Refund',
      }).success,
    ).toBe(false);
    expect(
      transferFormSchema.safeParse({
        direction: 'debit',
        amount: '5.00',
        description: 'Refund',
      }).success,
    ).toBe(false);
    expect(
      transferFormSchema.safeParse({
        direction: 'between',
        amount: '5.00',
        description: 'Refund',
      }).success,
    ).toBe(false);
    expect(
      transferFormSchema.safeParse({
        direction: 'between',
        fromId: '2',
        amount: '5.00',
        description: 'Refund',
      }).success,
    ).toBe(false);
    expect(
      transferFormSchema.safeParse({
        direction: 'between',
        toId: '2',
        amount: '5.00',
        description: 'Refund',
      }).success,
    ).toBe(false);
    expect(
      transferFormSchema.safeParse({
        direction: 'between',
        fromId: '2',
        toId: '2',
        amount: '5.00',
        description: 'Refund',
      }).success,
    ).toBe(false);
    expect(
      transferFormSchema.safeParse({
        direction: 'debit',
        fromId: '2',
        amount: '0',
        description: '   ',
      }).success,
    ).toBe(false);
    expect(
      transferFormSchema.safeParse({
        direction: 'credit',
        toId: '2',
        amount: '5',
        description: 'x'.repeat(256),
      }).success,
    ).toBe(false);
  });

  it('builds schema-only transfer requests without createdAt or vatId', () => {
    expect(
      buildTransferRequest({
        direction: 'credit',
        toId: '4',
        amount: '5.00',
        description: '  Refund for broken glass deposit  ',
      }),
    ).toEqual({
      description: 'Refund for broken glass deposit',
      amount: { amount: 500, currency: 'EUR', precision: 2 },
      toId: 4,
    });
    expect(
      buildTransferRequest({
        direction: 'debit',
        fromId: '3',
        amount: '2.50',
        description: 'Correction',
      }),
    ).toEqual({
      description: 'Correction',
      amount: { amount: 250, currency: 'EUR', precision: 2 },
      fromId: 3,
    });
    expect(
      buildTransferRequest({
        direction: 'between',
        fromId: '3',
        toId: '4',
        amount: '4',
        description: 'Shared',
      }),
    ).toEqual({
      description: 'Shared',
      amount: { amount: 400, currency: 'EUR', precision: 2 },
      fromId: 3,
      toId: 4,
    });
    expect(transferFormDefaults()).toMatchObject({ direction: 'credit', amount: '', description: '' });
    expect(
      buildTransferRequest({
        direction: 'credit',
        fromId: '4',
        toId: '5',
        amount: '',
        description: 'Refund',
      } as never),
    ).toEqual({
      description: 'Refund',
      amount: { amount: 0, currency: 'EUR', precision: 2 },
      toId: 5,
    });
    expect(
      buildTransferRequest({
        direction: 'debit',
        fromId: '4',
        toId: '5',
        amount: '1.00',
        description: 'Debit',
      } as never),
    ).toEqual({
      description: 'Debit',
      amount: { amount: 100, currency: 'EUR', precision: 2 },
      fromId: 4,
    });
    expect(
      buildTransferRequest({
        direction: 'between',
        toId: '5',
        amount: '1.00',
        description: 'Between',
      }),
    ).toEqual({
      description: 'Between',
      amount: { amount: 100, currency: 'EUR', precision: 2 },
      toId: 5,
    });
  });

  it('maps server error codes to the field they concern', () => {
    const error = (code: string) => new ApiError(400, 'bad', { code });
    expect(mapTransferError(error('SAME_PARTY')).field).toBe('accounts');
    expect(mapTransferError(error('MISSING_PARTY')).field).toBe('accounts');
    expect(mapTransferError(error('USER_NOT_FOUND')).field).toBe('accounts');
    expect(mapTransferError(error('USER_TYPE_NOT_ALLOWED')).field).toBe('accounts');
    expect(mapTransferError(error('INVALID_AMOUNT')).field).toBe('amount');
    expect(mapTransferError(error('DESCRIPTION_REQUIRED')).field).toBe('description');
    expect(mapTransferError(error('DESCRIPTION_TOO_LONG')).field).toBe('description');
    expect(mapTransferError(error('VALIDATION_ERROR')).field).toBe('general');
    expect(mapTransferError(new Error('nope')).field).toBe('general');
    expect(mapTransferError(new ApiError(400, 'bad', { code: 'SAME_PARTY' })).key).toBe('transfer.errors.same_party');
    expect(mapTransferError(new ApiError(400, 'bad', 'details' as never)).field).toBe('general');
    expect(mapTransferError(new ApiError(400, 'bad', { other: 1 } as never)).field).toBe('general');
    expect(mapTransferError(new ApiError(400, 'bad', { code: 5 } as never)).field).toBe('general');
  });

  it('offers non-deleted allowed account types for manual transfer sides', () => {
    const users = [
      { id: 1, firstName: 'Anna', lastName: 'A', type: 'MEMBER', deleted: false },
      { id: 2, firstName: 'BAC', lastName: '', type: 'ORGAN', deleted: false },
      { id: 3, firstName: 'Till', lastName: '', type: 'POINT_OF_SALE', deleted: false },
      { id: 4, firstName: 'Gone', lastName: '', type: 'MEMBER', deleted: true },
      { id: 5, firstName: '', lastName: '', nickname: 'Nick', type: 'INVOICE', deleted: false },
      { id: 6, firstName: '', lastName: '', type: 'MEMBER', deleted: false },
      { id: 7, firstName: '  ', lastName: ' ', type: undefined, deleted: false },
    ];
    expect(transferAccountOptions(users, 'between')).toEqual([
      { id: 1, label: 'Anna A' },
      { id: 2, label: 'BAC' },
      { id: 5, label: 'Nick' },
      { id: 6, label: '#6' },
      { id: 7, label: '#7' },
    ]);
  });
});
