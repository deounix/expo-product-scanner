import { z } from 'zod';

import { EMPTY_BASKET, type Basket, type WeightUnit } from '@/shop';

import { loadSetting, storeSetting } from './settings';
import { type Queries } from './types';
import { weightUnit } from './weightUnit';

type Shop = Readonly<{ currencyCode: string; weightUnit: WeightUnit }>;

const line = z.object({ id: z.string(), name: z.string() });
const price = z.int().nonnegative();

/** Read and written whole, so it is one setting and not a table. */
const savedBasket = z.object({
  currencyCode: z.string(),
  weightUnit,
  lines: z.array(
    z.discriminatedUnion('kind', [
      line.extend({
        kind: z.literal('item'),
        productId: z.string(),
        price,
        quantity: z.int().positive(),
      }),
      line.extend({
        kind: z.literal('weight'),
        productId: z.string(),
        price,
        unit: weightUnit,
        weight: z.int().positive(),
      }),
      line.extend({ kind: z.literal('typed'), productId: z.string().nullable(), amount: price }),
    ]),
  ),
});

const fromJson = (text: string): unknown => {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return null;
  }
};

/** Empty when it was filled in another currency or weight unit: its prices would be read wrong. */
const loadBasket = async (database: Queries, shop: Shop): Promise<Basket> => {
  const text = await loadSetting(database, 'basket');
  if (text === null) return EMPTY_BASKET;
  const saved = savedBasket.safeParse(fromJson(text));
  if (!saved.success) {
    console.error('The saved basket cannot be read', saved.error);
    return EMPTY_BASKET;
  }
  const { lines, ...filledIn } = saved.data;
  const fits =
    filledIn.currencyCode === shop.currencyCode && filledIn.weightUnit === shop.weightUnit;
  return fits ? lines : EMPTY_BASKET;
};

const storeBasket = (database: Queries, basket: Basket, shop: Shop): Promise<void> =>
  storeSetting(database, 'basket', JSON.stringify({ ...shop, lines: basket }));

const eraseBasket = (database: Queries): Promise<void> =>
  database.run("DELETE FROM settings WHERE key = 'basket'");

export { eraseBasket, loadBasket, storeBasket, type Shop };
