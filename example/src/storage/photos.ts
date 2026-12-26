import { z } from 'zod';

import { type Database, type SqlValue } from './types';

const photosWithoutViews = z.array(
  z
    .object({ id: z.int(), product_id: z.string(), picture: z.string() })
    .transform(({ id, product_id, picture }) => ({ id, productId: product_id, picture })),
);

type PhotoWithoutViews = Readonly<z.infer<typeof photosWithoutViews>[number]>;

const flag = z.literal([0, 1]).transform((value) => value === 1);

const storedPhotoRows = z.array(
  z
    .object({
      id: z.int(),
      teaching_photo: z.string().nullable(),
      list_picture: z.string().nullable(),
      is_usable: flag,
      shows_nothing: flag,
    })
    .transform(({ id, teaching_photo, list_picture, is_usable, shows_nothing }) => ({
      id,
      teachingPhoto: teaching_photo,
      listPicture: list_picture,
      isUsable: is_usable,
      showsNothing: shows_nothing,
    })),
);

type StoredPhoto = Readonly<z.infer<typeof storedPhotoRows>[number]>;

const unfinishedPhotoRows = z.array(
  z
    .object({
      id: z.int(),
      product_id: z.string(),
      teaching_photo: z.string().nullable(),
      list_picture: z.string().nullable(),
      is_outdated: flag,
      needs_cut_out: flag,
    })
    .transform(({ id, product_id, teaching_photo, list_picture, is_outdated, needs_cut_out }) => ({
      id,
      productId: product_id,
      teachingPhoto: teaching_photo,
      listPicture: list_picture,
      isOutdated: is_outdated,
      needsCutOut: needs_cut_out,
    })),
);

const fileNames = z
  .array(z.object({ picture: z.string() }))
  .transform((rows) => new Set(rows.map(({ picture }) => picture)));

const productIds = z.array(z.object({ id: z.string() }).transform(({ id }) => id));

type UnfinishedPhoto = Readonly<z.infer<typeof unfinishedPhotoRows>[number]>;

/** For the first photo, the picture in the product list. Null if that shows another photo. */
const LIST_PICTURE: string = `CASE
  WHEN photos.id = (SELECT min(id) FROM photos AS own WHERE own.product_id = products.id)
    AND NOT EXISTS (SELECT 1 FROM photos AS other WHERE other.product_id = products.id
      AND other.id <> photos.id AND other.picture = products.picture)
  THEN products.picture END`;

const placeholders = (values: readonly SqlValue[]): string => values.map(() => '?').join(', ');

const loadPhotosWithoutViews = async (
  database: Database,
  modelVersion: string,
): Promise<readonly PhotoWithoutViews[]> => {
  const rows = await database.all(
    `SELECT id, product_id, picture FROM photos
     WHERE (views IS NULL OR views_model IS NOT ?1) AND shows_nothing = 0
       AND picture IS NOT NULL AND model_version = ?1
     ORDER BY id`,
    [modelVersion],
  );
  return photosWithoutViews.parse(rows);
};

/** Leaves a photo alone that was taken again in the meantime: SQLite may have reused the id. */
const storeViews = (
  database: Database,
  { id, picture }: PhotoWithoutViews,
  modelVersion: string,
  views: Uint8Array,
): Promise<void> =>
  database.run('UPDATE photos SET views = ?, views_model = ? WHERE id = ? AND picture = ?', [
    views,
    modelVersion,
    id,
    picture,
  ]);

/** Learnt from such a photo, the camera would take an empty counter for the product. */
const markAsEmpty = (database: Database, { id, picture }: PhotoWithoutViews): Promise<void> =>
  database.run('UPDATE photos SET shows_nothing = 1 WHERE id = ? AND picture = ?', [id, picture]);

/** In the order they were taken. Photos from before the app kept them have no file of their own. */
const loadPhotos = async (
  database: Database,
  usable: readonly string[],
  productId: string,
): Promise<readonly StoredPhoto[]> => {
  const rows = await database.all(
    `SELECT photos.id, photos.picture AS teaching_photo, ${LIST_PICTURE} AS list_picture,
       model_version IN (${placeholders(usable)}) AND shows_nothing = 0 AS is_usable, shows_nothing
     FROM photos JOIN products ON products.id = photos.product_id
     WHERE product_id = ? ORDER BY photos.id`,
    [...usable, productId],
  );
  return storedPhotoRows.parse(rows);
};

/** The names of every photo, cut-out left out, and of every picture in the product list. */
const loadFileNames = async (
  database: Database,
): Promise<Readonly<{ photos: ReadonlySet<string>; pictures: ReadonlySet<string> }>> => {
  const photos = await database.all('SELECT picture FROM photos WHERE picture IS NOT NULL');
  const pictures = await database.all('SELECT picture FROM products WHERE picture IS NOT NULL');
  return { photos: fileNames.parse(photos), pictures: fileNames.parse(pictures) };
};

/** Products whose picture in the list is none of their photos, such as a cut-out. */
const loadProductsListedOtherwise = async (database: Database): Promise<readonly string[]> => {
  const rows = await database.all(
    `SELECT id FROM products WHERE picture IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM photos WHERE product_id = products.id
         AND (photos.picture IS NULL OR photos.picture = products.picture))`,
  );
  return productIds.parse(rows);
};

const filesOf = (photos: readonly StoredPhoto[]): readonly string[] =>
  photos.flatMap(({ teachingPhoto }) => (teachingPhoto === null ? [] : [teachingPhoto]));

/**
 * Photos that an earlier model described, or whose cut-out is missing. One with an unclear outline
 * comes back only for a new model.
 */
const loadUnfinishedPhotos = async (
  database: Database,
  modelVersion: string,
): Promise<readonly UnfinishedPhoto[]> => {
  const rows = await database.all(
    `SELECT * FROM (
       SELECT photos.id, product_id, photos.picture AS teaching_photo,
         ${LIST_PICTURE} AS list_picture, model_version <> ?1 AS is_outdated,
         cut_out IS NULL AND cut_out_model IS NOT ?1 AS needs_cut_out
       FROM photos JOIN products ON products.id = photos.product_id
     ) WHERE is_outdated OR needs_cut_out ORDER BY id`,
    [modelVersion],
  );
  return unfinishedPhotoRows.parse(rows);
};

/** Marks the photo as tried also when there is no cut-out. */
const storeCutOut = (
  database: Database,
  { id, teachingPhoto }: Readonly<{ id: number; teachingPhoto: string }>,
  modelVersion: string,
  cutOut: string | null,
): Promise<void> =>
  database.run('UPDATE photos SET cut_out = ?, cut_out_model = ? WHERE id = ? AND picture = ?', [
    cutOut,
    modelVersion,
    id,
    teachingPhoto,
  ]);

/**
 * Leaves a photo alone that was taken again in the meantime: SQLite may have reused the id. Its other
 * views stay in use until there are new ones, which can take an hour in a large shop.
 */
const storeEmbedding = (
  database: Database,
  photoId: number,
  modelVersion: string,
  embedding: Uint8Array,
): Promise<void> =>
  database.run(
    `UPDATE photos SET model_version = ?1, embedding = ?2, shows_nothing = 0
     WHERE id = ?3 AND model_version <> ?1`,
    [modelVersion, embedding, photoId],
  );

/** Gives a photo a file of its own, for when only the product list had one. */
const storeTeachingPhoto = (database: Database, photoId: number, picture: string): Promise<void> =>
  database.run('UPDATE photos SET picture = ? WHERE id = ? AND picture IS NULL', [
    picture,
    photoId,
  ]);

export {
  filesOf,
  loadFileNames,
  loadPhotos,
  loadPhotosWithoutViews,
  loadProductsListedOtherwise,
  loadUnfinishedPhotos,
  markAsEmpty,
  placeholders,
  storeCutOut,
  storeEmbedding,
  storeTeachingPhoto,
  storeViews,
  type PhotoWithoutViews,
  type StoredPhoto,
  type UnfinishedPhoto,
};
