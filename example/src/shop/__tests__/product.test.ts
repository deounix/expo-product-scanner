import {
  catalogueOf,
  isScaleLabel,
  namesake,
  searchProducts,
  withoutProduct,
  withProduct,
  type Product,
} from '../product';

const cola: Product = {
  id: 'cola',
  name: 'Cola Zero 330 ml',
  pricing: { kind: 'item', price: 150 },
  barcode: '4006381333931',
  picture: null,
  photos: 'taught',
};
const creme: Product = { ...cola, id: 'creme', name: 'Crème fraîche', barcode: null };

describe('catalogue', () => {
  it('finds a product by its barcode', () => {
    expect(catalogueOf([cola, creme]).byBarcode.get('4006381333931')).toBe(cola);
  });

  it('forgets the old barcode when it changes', () => {
    const changed = withProduct(catalogueOf([cola]), { ...cola, barcode: '73513537' });
    expect([...changed.byBarcode.keys()]).toEqual(['73513537']);
    expect(changed.byId.size).toBe(1);
  });

  it('removes a product and its barcode', () => {
    const left = withoutProduct(catalogueOf([cola, creme]), 'cola');
    expect([...left.byId.keys()]).toEqual(['creme']);
    expect(left.byBarcode.size).toBe(0);
  });
});

describe('search', () => {
  const names = (query: string): string[] =>
    searchProducts([creme, cola], query).map(({ id }) => id);

  it('ignores accents, case and word order', () => {
    expect(names('fraiche CREME')).toEqual(['creme']);
    expect(names('330 cola')).toEqual(['cola']);
  });

  it('accepts a barcode', () => {
    expect(names(' 4006381333931 ')).toEqual(['cola']);
  });

  it('accepts a barcode the way it is printed', () => {
    const tissues: Product = { ...cola, id: 'tissues', name: 'Tissues', barcode: '0036000291452' };
    for (const printed of ['036000291452', '0 36000 29145 2', '0036000291452']) {
      expect(searchProducts([cola, tissues], printed)).toEqual([tissues]);
    }
    expect(names('4 006381 333931')).toEqual(['cola']);
  });

  it('takes a barcode in Arabic digits', () => {
    expect(names('٤٠٠٦٣٨١٣٣٣٩٣١')).toEqual(['cola']);
  });

  it.each([
    ['احمد', 'شاي أحمد'],
    ['قهوه', 'قهوة'],
    ['برتقال', 'بُرتقـــال'],
    ['لبني', 'جبنة لبنى'],
    ['لبنى', 'لبني'],
    ['7', 'سفن أب ٧'],
    ['۷', '7 Up'],
    ['شای', 'شاي'],
    ['7 up', '\u200f7 Up'],
  ])('finds %s in %s', (query, name) => {
    expect(searchProducts([{ ...cola, name }, creme], query)).toHaveLength(1);
  });

  it('lists everything by name when nothing is typed', () => {
    expect(names('')).toEqual(['cola', 'creme']);
  });
});

it('knows when another product has the same name', () => {
  const catalogue = catalogueOf([cola, creme]);
  expect(namesake(catalogue, ' cola  zero 330 ML', null)).toBe(cola);
  expect(namesake(catalogue, 'creme fraiche', 'cola')).toBe(creme);
  expect(namesake(catalogue, 'Cola Zero 330 ml', 'cola')).toBeUndefined();
  expect(namesake(catalogue, 'Cola Zero 500 ml', null)).toBeUndefined();
  expect(namesake(catalogue, ' ', null)).toBeUndefined();
});

it('knows the codes shops print on their own scales', () => {
  for (const code of ['0212345003502', '2012345003502', '2912345003502']) {
    expect(isScaleLabel(code)).toBe(true);
  }
  for (const code of ['4006381333931', '0312345003502', '20123456', '212345003502']) {
    expect(isScaleLabel(code)).toBe(false);
  }
});
