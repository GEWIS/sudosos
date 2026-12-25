import { expect, it } from 'vitest';
import { payoutsSearchSchema } from './search.pure';

it.each([
  [{}, { page: 1, request: undefined }],
  [{ page: '2', request: '14' }, { page: 2, request: 14 }],
  [{ page: '0', request: '-1' }, { page: 1, request: undefined }],
  [{ page: 'x', request: '1.5' }, { page: 1, request: undefined }],
])('reads %j', (raw, expected) => {
  expect(payoutsSearchSchema.parse(raw)).toEqual(expected);
});
