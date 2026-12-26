import { type Product } from './product';
import { weightTotal, type WeightUnit } from './weight';

type Line = Readonly<{ id: string; name: string }>;

type ItemLine = Line &
  Readonly<{ kind: 'item'; productId: string; price: number; quantity: number }>;

type WeighedLine = Line &
  Readonly<{
    kind: 'weight';
    productId: string;
    /** For one kilogram or pound. */
    price: number;
    unit: WeightUnit;
    weight: number;
  }>;

type TypedLine = Line &
  Readonly<{
    kind: 'typed';
    /** Null for something that is not in the product list. */
    productId: string | null;
    amount: number;
  }>;

type BasketLine = ItemLine | WeighedLine | TypedLine;

type Basket = readonly BasketLine[];

const EMPTY_BASKET: Basket = [];
/** Of one product. */
const MOST_PIECES: number = 9999;

const itemLineOf = (basket: Basket, productId: string): ItemLine | undefined =>
  basket.find((line): line is ItemLine => line.kind === 'item' && line.productId === productId);

/** Pieces of one product share a line. Every weighing and every typed amount keeps its own. */
const addLine = (basket: Basket, line: BasketLine): Basket => {
  // A second tap on Add can land before its screen has closed.
  if (basket.some(({ id }) => id === line.id)) return basket;
  if (line.kind === 'item') {
    const pieces = itemLineOf(basket, line.productId);
    if (pieces !== undefined) {
      const joined = { ...line, id: pieces.id, quantity: pieces.quantity + line.quantity };
      return basket.map((other) => (other === pieces ? joined : other));
    }
  }
  return [...basket, line];
};

const removeLine = (basket: Basket, id: string): Basket => basket.filter((line) => line.id !== id);

const setQuantity = (basket: Basket, id: string, quantity: number): Basket => {
  if (quantity < 1) return removeLine(basket, id);
  return basket.map((line) =>
    line.id === id && line.kind === 'item' ? { ...line, quantity } : line,
  );
};

const setWeight = (basket: Basket, id: string, weight: number): Basket =>
  basket.map((line) => (line.id === id && line.kind === 'weight' ? { ...line, weight } : line));

/** Puts a removed line back where it was, unless more pieces were added meanwhile. */
const restoreLine = (basket: Basket, line: BasketLine, position: number): Basket => {
  if (line.kind === 'item') {
    const again = itemLineOf(basket, line.productId);
    if (again !== undefined) return setQuantity(basket, again.id, again.quantity + line.quantity);
  }
  return basket.toSpliced(position, 0, line);
};

/**
 * A corrected name or price also applies to what is already in the basket. A product that is now
 * sold another way keeps its old price there, because the new one is for something else.
 */
const refreshProduct = (basket: Basket, { id, name, pricing }: Product): Basket =>
  basket.map((line) => {
    if (line.productId !== id) return line;
    return line.kind !== 'typed' && line.kind === pricing.kind
      ? { ...line, name, price: pricing.price }
      : { ...line, name };
  });

const lineTotal = (line: BasketLine): number => {
  switch (line.kind) {
    case 'item':
      return line.price * line.quantity;
    case 'weight':
      return weightTotal(line.price, line.weight);
    case 'typed':
      return line.amount;
  }
};

const basketTotal = (basket: Basket): number =>
  basket.reduce((total, line) => total + lineTotal(line), 0);

const itemsOn = (line: BasketLine): number => (line.kind === 'item' ? line.quantity : 1);

const itemCount = (basket: Basket): number =>
  basket.reduce((count, line) => count + itemsOn(line), 0);

const quantityOf = (basket: Basket, productId: string): number =>
  itemCount(basket.filter((line) => line.productId === productId));

/** How many more pieces of a product fit in. */
const roomFor = (basket: Basket, productId: string): number =>
  Math.max(0, MOST_PIECES - (itemLineOf(basket, productId)?.quantity ?? 0));

export {
  addLine,
  basketTotal,
  EMPTY_BASKET,
  itemCount,
  lineTotal,
  MOST_PIECES,
  quantityOf,
  refreshProduct,
  removeLine,
  restoreLine,
  roomFor,
  setQuantity,
  setWeight,
  type Basket,
  type BasketLine,
  type ItemLine,
  type WeighedLine,
};
