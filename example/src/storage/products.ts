import { z } from 'zod';

import { PHOTOS_NEEDED, type PhotoState, type Product } from '@/shop';

import { placeholders } from './photos';
import { type Database } from './types';

const EMBEDDING_BYTES: number = 192 * Float32Array.BYTES_PER_ELEMENT;

const anyProduct = z.object({
  id: z.string(),
  name: z.string(),
  barcode: z.string().nullable(),
  picture: z.string().nullable(),
  photo_count: z.int(),
  usable_photo_count: z.int(),
  empty_photo_count: z.int(),
});

const productRow = z
  .discriminatedUnion('sold_by', [
    anyProduct.extend({
      sold_by: z.enum(['item', 'weight']),
      price: z.int().nonnegative(),
    }),
    anyProduct.extend({ sold_by: z.literal('typed'), price: z.null() }),
  ])
  .transform((row): Product => {
    const { photo_count, usable_photo_count, empty_photo_count, sold_by, price, ...product } = row;
    return {
      ...product,
      pricing: sold_by === 'typed' ? { kind: sold_by } : { kind: sold_by, price },
      photos: photoState(photo_count, usable_photo_count, empty_photo_count),
    };
  });

const lessonRow = z.object({
  product_id: z.string(),
  embedding: z.instanceof(Uint8Array).refine(({ length }) => length === EMBEDDING_BYTES),
  views: z.instanceof(Uint8Array).nullable(),
});

/** One damaged row costs one product or photo, not the whole shop. */
const readable = <Row>(schema: z.ZodType<Row>, rows: readonly unknown[]): readonly Row[] =>
  rows.flatMap((row) => {
    const read = schema.safeParse(row);
    if (read.success) return [read.data];
    console.error('A damaged row was left out', read.error);
    return [];
  });

const photoState = (all: number, usable: number, empty: number): PhotoState => {
  if (all === 0) return 'none';
  const isMissingSome = usable + empty < all || (empty > 0 && usable < PHOTOS_NEEDED);
  return isMissingSome ? 'outdated' : 'taught';
};

type TaughtPhoto = Readonly<{
  embedding: Uint8Array;
  /** File name of the photo. Kept so that a later model can describe it again. */
  picture: string;
  /** Null if it could not be saved and should be tried again. No file if the outline was unclear. */
  cutOut: Readonly<{ file: string | null }> | null;
}>;

type PhotoUpdate = Readonly<{
  modelVersion: string;
  taken: readonly TaughtPhoto[];
  removedIds: readonly number[];
}>;

/** `usable` are the model versions whose embeddings the scanner can compare. */
const loadProducts = async (
  database: Database,
  usable: readonly string[],
): Promise<readonly Product[]> => {
  const rows = await database.all(
    `SELECT products.id, name, sold_by, price, barcode, products.picture,
       count(photos.id) AS photo_count,
       count(CASE WHEN model_version IN (${placeholders(usable)}) AND shows_nothing = 0 THEN 1 END)
         AS usable_photo_count,
       count(CASE WHEN shows_nothing = 1 THEN 1 END) AS empty_photo_count
     FROM products LEFT JOIN photos ON photos.product_id = products.id
     GROUP BY products.id`,
    usable,
  );
  return readable(productRow, rows);
};

type Lesson = Readonly<{
  embeddings: readonly Uint8Array[];
  /** One item for each photo that was also described turned, leaned and in dim light. */
  views: readonly Uint8Array[];
}>;

/** Leaves out photos that other models described. They would match the wrong products. */
const loadLessons = async (
  database: Database,
  usable: readonly string[],
): Promise<ReadonlyMap<string, Lesson>> =>
  lessonsIn(await database.all(selectLessons(usable), [...usable, ...usable]));

/** Empty if none of its photos can be used. */
const loadLesson = async (
  database: Database,
  usable: readonly string[],
  productId: string,
  withoutIds: readonly number[] = [],
): Promise<Lesson> => {
  const only = `AND product_id = ? AND id NOT IN (${placeholders(withoutIds)})`;
  const rows = await database.all(selectLessons(usable, only), [
    ...usable,
    ...usable,
    productId,
    ...withoutIds,
  ]);
  return lessonsIn(rows).get(productId) ?? { embeddings: [], views: [] };
};

/** Takes the usable versions twice, then what `also` needs. */
const selectLessons = (usable: readonly string[], also: string = ''): string => {
  const isUsable = `IN (${placeholders(usable)})`;
  return `SELECT product_id, embedding, CASE WHEN views_model ${isUsable} THEN views END AS views
    FROM photos WHERE model_version ${isUsable} AND shows_nothing = 0 ${also} ORDER BY id`;
};

const lessonsIn = (rows: readonly unknown[]): ReadonlyMap<string, Lesson> => {
  const byProduct = new Map<string, { embeddings: Uint8Array[]; views: Uint8Array[] }>();
  for (const { product_id, embedding, views } of readable(lessonRow, rows)) {
    const lesson = byProduct.get(product_id) ?? { embeddings: [], views: [] };
    lesson.embeddings.push(embedding);
    if (views !== null) lesson.views.push(views);
    byProduct.set(product_id, lesson);
  }
  return byProduct;
};

/** Does nothing if the product was changed or erased in the meantime. */
const replacePicture = (
  database: Database,
  productId: string,
  before: string,
  after: string,
): Promise<void> =>
  database.run('UPDATE products SET picture = ? WHERE id = ? AND picture = ?', [
    after,
    productId,
    before,
  ]);

/** New photos go after those that stay. */
const storeProduct = (
  database: Database,
  { id, name, pricing, barcode, picture }: Product,
  photos: PhotoUpdate | null,
): Promise<void> =>
  database.transaction(async (transaction) => {
    await transaction.run(
      `INSERT INTO products (id, name, sold_by, price, barcode, picture) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         name = excluded.name, sold_by = excluded.sold_by, price = excluded.price,
         barcode = excluded.barcode, picture = excluded.picture`,
      [id, name, pricing.kind, pricing.kind === 'typed' ? null : pricing.price, barcode, picture],
    );
    if (photos === null) return;

    const { modelVersion, taken, removedIds } = photos;
    await transaction.run(
      `DELETE FROM photos WHERE product_id = ? AND id IN (${placeholders(removedIds)})`,
      [id, ...removedIds],
    );
    for (const { embedding, picture: photo, cutOut } of taken) {
      await transaction.run(
        `INSERT INTO photos (product_id, model_version, embedding, picture, cut_out, cut_out_model)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          id,
          modelVersion,
          embedding,
          photo,
          cutOut?.file ?? null,
          cutOut === null ? null : modelVersion,
        ],
      );
    }
  });

const eraseProduct = (database: Database, id: string): Promise<void> =>
  database.transaction(async (transaction) => {
    await transaction.run('DELETE FROM photos WHERE product_id = ?', [id]);
    await transaction.run('DELETE FROM products WHERE id = ?', [id]);
  });

export {
  eraseProduct,
  loadLesson,
  loadLessons,
  loadProducts,
  photoState,
  replacePicture,
  storeProduct,
  type Lesson,
  type PhotoUpdate,
  type TaughtPhoto,
};
