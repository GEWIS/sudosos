import { describe, expect, it } from 'vitest';
import { container, pointOfSale, product } from '../checkout.fixtures';
import { categoriesOf, visibleProducts } from './products.pure';

const everything = { categoryId: null, search: '' };
const snacks = { id: 2, name: 'Snacks' };
const till = pointOfSale([
  container(2, 800, [product(20, 'Bitterballen', 250, { category: snacks }), product(10, 'Cola', 110)]),
  container(1, 900, [
    product(12, 'Zoute drop', 90, { category: snacks }),
    product(10, 'Cola', 110),
    product(11, 'Äppelwoi', 180),
    product(13, 'Apple Juice', 155),
    product(14, 'Weizen', 200, { preferred: true, featured: true, image: 'weizen.png' }),
  ]),
]);

function names(filter: Parameters<typeof visibleProducts>[1]): string[] {
  return visibleProducts(till, filter).map(({ name }) => name);
}

describe('visibleProducts', () => {
  it('puts preferred products first and sorts the rest by name, with Ä beside A', () => {
    expect(names(everything)).toEqual([
      'Weizen',
      'Äppelwoi',
      'Apple Juice',
      'Bitterballen',
      'Cola',
      'Cola',
      'Zoute drop',
    ]);
  });

  it('keeps its order when the server lists containers and products differently', () => {
    const reversed = pointOfSale(
      [...till.containers].reverse().map((c) => ({ ...c, products: [...c.products].reverse() })),
    );
    expect(visibleProducts(reversed, everything)).toEqual(visibleProducts(till, everything));
  });

  it('gives a tile what it shows and what a tap needs', () => {
    expect(visibleProducts(till, everything)[0]).toEqual({
      containerId: 1,
      productId: 14,
      name: 'Weizen',
      priceCents: 200,
      image: 'weizen.png',
      featured: true,
    });
  });

  it('filters on category and name together', () => {
    expect(names({ categoryId: 2, search: '' })).toEqual(['Bitterballen', 'Zoute drop']);
    expect(names({ categoryId: 2, search: 'drop' })).toEqual(['Zoute drop']);
    expect(names({ categoryId: 1, search: 'drop' })).toEqual([]);
  });

  it('searches without minding case, accents or spaces around the text', () => {
    expect(names({ categoryId: null, search: ' APP ' })).toEqual(['Äppelwoi', 'Apple Juice']);
    expect(names({ categoryId: null, search: 'äpp' })).toEqual(['Äppelwoi', 'Apple Juice']);
  });
});

describe('categoriesOf', () => {
  it('names every category of the till once, by name and id', () => {
    expect(categoriesOf(till)).toEqual([{ id: 1, name: 'Drinks' }, snacks]);
    const duplicateName = pointOfSale([
      container(1, 900, [
        product(1, 'A', 100, { category: { id: 5, name: 'Snacks' } }),
        product(2, 'B', 100, { category: { id: 2, name: 'Snacks' } }),
      ]),
    ]);
    expect(categoriesOf(duplicateName)).toEqual([
      { id: 2, name: 'Snacks' },
      { id: 5, name: 'Snacks' },
    ]);
  });
});
