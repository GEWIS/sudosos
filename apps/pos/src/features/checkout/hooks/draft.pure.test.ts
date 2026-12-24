import { describe, expect, it } from 'vitest';
import { container, pointOfSale, product } from '../checkout.fixtures';
import { draftAfterCover, emptyDraft, workOf, type Draft } from './draft.pure';
import { addProduct } from './order.pure';
import type { SaleState } from './sale-state.pure';

const till = pointOfSale([container(1, 900, [product(10, 'Cola', 110)])]);
const attempt = { key: 'key', request: {} as never };
const checking: SaleState = { at: 'checking', attempt, since: 0, signIn: true };
const withOrder = (sale: SaleState): Draft => ({
  ...emptyDraft(1, sale),
  order: addProduct(emptyDraft(1).order, till, 1, 10),
});

describe('workOf', () => {
  it.each([
    ['sale', withOrder({ at: 'recording', attempt })],
    ['sale', withOrder(checking)],
    ['order', withOrder({ at: 'picking-cashier' })],
    ['order', withOrder({ at: 'refused', reason: 'sign-in' })],
    ['none', emptyDraft(1, { at: 'refused', reason: 'deleted' })],
    ['none', emptyDraft(1)],
  ])('is %s', (work, draft) => {
    expect(workOf(draft)).toBe(work);
  });
});

describe('draftAfterCover', () => {
  it('forgets who was needed once the screen was covered, and keeps the order and the attempt', () => {
    const draft = withOrder(checking);
    const after = draftAfterCover(draft, 2, false);
    expect(after).toEqual({ ...draft, cover: 2, sale: { ...checking, signIn: false } });
  });

  it.each([1, 0])('changes nothing for the same or an older cover: %i', (cover) => {
    const draft = withOrder(checking);
    expect(draftAfterCover(draft, cover, false)).toBe(draft);
  });
});
