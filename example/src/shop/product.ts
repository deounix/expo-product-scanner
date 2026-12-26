import { withoutDirectionMarks, withPlainDigits } from './digits';

type PhotoState =
  /** The camera can recognise it. */
  | 'taught'
  /** Some or all of its photos were described by another model and cannot be compared any more. */
  | 'outdated'
  | 'none';

type Pricing =
  | Readonly<{ kind: 'item'; price: number }>
  /** The price of one kilogram or pound, whichever the shop uses. */
  | Readonly<{ kind: 'weight'; price: number }>
  /** The price is typed at every sale. */
  | Readonly<{ kind: 'typed' }>;

type Product = Readonly<{
  id: string;
  name: string;
  pricing: Pricing;
  barcode: string | null;
  /** File name of the photo shown to the cashier. */
  picture: string | null;
  photos: PhotoState;
}>;

type PricedProduct = Product & Readonly<{ pricing: Exclude<Pricing, Readonly<{ kind: 'typed' }>> }>;

type ItemProduct = Product & Readonly<{ pricing: Extract<Pricing, Readonly<{ kind: 'item' }>> }>;

type Catalogue = Readonly<{
  byId: ReadonlyMap<string, Product>;
  byBarcode: ReadonlyMap<string, Product>;
}>;

const PHOTOS_NEEDED: number = 5;

const hasPrice = (product: Product): product is PricedProduct => product.pricing.kind !== 'typed';

const pricedProducts = ({ byId }: Catalogue): readonly PricedProduct[] =>
  [...byId.values()].filter(hasPrice);

const catalogueOf = (products: Iterable<Product>): Catalogue => {
  const byId = new Map<string, Product>();
  const byBarcode = new Map<string, Product>();
  for (const product of products) {
    byId.set(product.id, product);
    if (product.barcode !== null) byBarcode.set(product.barcode, product);
  }
  return { byId, byBarcode };
};

const withProduct = ({ byId }: Catalogue, product: Product): Catalogue =>
  catalogueOf(new Map(byId).set(product.id, product).values());

const withoutProduct = ({ byId }: Catalogue, id: string): Catalogue =>
  catalogueOf([...byId.values()].filter((product) => product.id !== id));

/** Accents, Arabic vowel signs and hamzas on another letter, and the stroke that only stretches a word. */
const MARKS: RegExp = /[\u0300-\u036f\u0640\u064b-\u065f\u0670]/g;

const searchable = (text: string): string =>
  withPlainDigits(withoutDirectionMarks(text))
    .normalize('NFD')
    .replace(MARKS, '')
    // Letters that Arabic keyboards and spelling habits mix up: teh marbuta, two forms of yeh, kaf.
    .replace(/\u0629/g, '\u0647')
    .replace(/[\u0649\u06cc]/g, '\u064a')
    .replace(/\u06a9/g, '\u0643')
    .toLowerCase();

const comparableName = (name: string): string => searchable(name).trim().replace(/\s+/g, ' ');

/** Another product that search and the cashier could not tell apart by its name. */
const namesake = ({ byId }: Catalogue, name: string, ownId: string | null): Product | undefined => {
  const wanted = comparableName(name);
  if (wanted === '') return undefined;
  return [...byId.values()].find(
    (product) => product.id !== ownId && comparableName(product.name) === wanted,
  );
};

/** Codes left to the shops. Many scales print the price or weight inside, each in its own way. */
const isScaleLabel = (code: string): boolean => /^(?:02|2\d)\d{11}$/.test(code);

/** Codes are stored as EAN, where a 12-digit UPC starts with an extra 0. Packages print gaps. */
const typedBarcode = (query: string): string => {
  const code = withPlainDigits(withoutDirectionMarks(query)).replace(/\s+/g, '');
  return /^\d{12}$/.test(code) ? `0${code}` : code;
};

/** Every typed word must appear in the name, in any order. A barcode also works. */
const searchProducts = (products: readonly Product[], query: string): readonly Product[] => {
  const words = searchable(query).split(/\s+/).filter(Boolean);
  const code = typedBarcode(query);
  return products
    .filter(({ name, barcode }) => {
      const text = searchable(name);
      return words.every((word) => text.includes(word)) || barcode === code;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
};

export {
  catalogueOf,
  hasPrice,
  isScaleLabel,
  namesake,
  PHOTOS_NEEDED,
  pricedProducts,
  searchProducts,
  withoutProduct,
  withProduct,
  type Catalogue,
  type ItemProduct,
  type PhotoState,
  type PricedProduct,
  type Pricing,
  type Product,
};
