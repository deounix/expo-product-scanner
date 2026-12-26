import { currencyOrDefault, priceIn, type Basket, type Product, type Sale } from '@/shop';

import { loadBasket, storeBasket } from '../basket';
import { loadCurrencyCode, storeCurrency, storeCurrencyCode } from '../currency';
import { migrate, MIGRATIONS } from '../migrations';
import {
  loadPhotos,
  loadPhotosWithoutViews,
  loadUnfinishedPhotos,
  markAsEmpty,
  storeCutOut,
  storeEmbedding,
  storeViews,
  type UnfinishedPhoto,
} from '../photos';
import {
  eraseProduct,
  loadLesson,
  loadLessons,
  loadProducts,
  replacePicture,
  storeProduct,
  type Lesson,
  type PhotoUpdate,
  type TaughtPhoto,
} from '../products';
import { storeSale } from '../sales';
import { type Database } from '../types';
import { loadWeightUnit, storeWeightUnit } from '../weightUnit';
import { databaseInMemory } from './databaseInMemory';

const MODEL: string = 'pe-core-t16-384-4';
const COMPARABLE = ['pe-core-t16-384-3', 'pe-core-t16-384-2'] as const;
const USABLE = [MODEL, ...COMPARABLE];

const milk: Product = {
  id: 'milk',
  name: 'Milk 1 L',
  pricing: { kind: 'item', price: 129 },
  barcode: '4006381333931',
  picture: 'milk.jpg',
  photos: 'taught',
};

const embedding = (value: number): Uint8Array =>
  new Uint8Array(new Float32Array(192).fill(value).buffer);

const photo = (value: number, picture: string = `${value}.jpg`): TaughtPhoto => ({
  embedding: embedding(value),
  picture,
  cutOut: { file: `cut-out-${picture}` },
});

const lesson = (modelVersion: string, ...taken: readonly TaughtPhoto[]): PhotoUpdate => ({
  modelVersion,
  taken,
  removedIds: [],
});

const outdatedPhotos = async (modelVersion: string): Promise<readonly UnfinishedPhoto[]> =>
  (await loadUnfinishedPhotos(database, modelVersion)).filter(({ isOutdated }) => isOutdated);

const teachingPhotos = async (id: string): Promise<readonly (string | null)[]> =>
  (await loadPhotos(database, USABLE, id)).map(({ teachingPhoto }) => teachingPhoto);

let database: Database;

beforeEach(async () => {
  database = databaseInMemory();
  await migrate(database);
});

it('migrates once', async () => {
  await storeProduct(database, milk, null);
  await migrate(database);
  expect(await loadProducts(database, USABLE)).toHaveLength(1);
});

describe('products', () => {
  it('come back as they were stored', async () => {
    await storeProduct(database, milk, lesson(MODEL, photo(0.5)));
    expect(await loadProducts(database, USABLE)).toEqual([milk]);
  });

  it('are outdated when another model described their photos', async () => {
    await storeProduct(database, milk, lesson('model-1', photo(1)));
    expect(await loadProducts(database, USABLE)).toEqual([{ ...milk, photos: 'outdated' }]);
    expect((await loadLessons(database, USABLE)).size).toBe(0);
  });

  it.each(COMPARABLE)(
    'stay taught by photos from %s, which are described again',
    async (earlier) => {
      await storeProduct(database, milk, lesson(earlier, photo(0.5)));
      expect(await loadProducts(database, USABLE)).toEqual([milk]);
      expect((await loadLessons(database, USABLE)).get('milk')?.embeddings).toEqual([
        embedding(0.5),
      ]);
      expect(await outdatedPhotos(MODEL)).toMatchObject([{ teachingPhoto: '0.5.jpg' }]);
    },
  );

  it('keep a photo that was taken again while the old one was being described', async () => {
    await storeProduct(database, milk, lesson(COMPARABLE[0], photo(0.5)));
    const [old] = await outdatedPhotos(MODEL);
    const retaken = {
      ...lesson(MODEL, photo(0.75)),
      removedIds: [old?.id ?? 0],
    };
    await storeProduct(database, milk, retaken);
    await storeEmbedding(database, old?.id ?? 0, MODEL, embedding(0.5));
    expect((await loadLessons(database, USABLE)).get('milk')?.embeddings).toEqual([
      embedding(0.75),
    ]);
  });

  it('get a new picture only in place of the one it was made from', async () => {
    await storeProduct(database, milk, null);
    await replacePicture(database, 'milk', 'other.jpg', 'wrong.jpg');
    expect(await loadProducts(database, USABLE)).toMatchObject([{ picture: 'milk.jpg' }]);
    await replacePicture(database, 'milk', 'milk.jpg', 'cut-out.jpg');
    expect(await loadProducts(database, USABLE)).toMatchObject([{ picture: 'cut-out.jpg' }]);
  });

  it('are outdated when their photos are from the first version of the app', async () => {
    await storeProduct(database, milk, null);
    await database.run(
      'INSERT INTO photos (product_id, model_version, embedding) VALUES (?, ?, ?)',
      ['milk', 'model-1', new Uint8Array(2048)],
    );
    expect(await loadProducts(database, USABLE)).toEqual([{ ...milk, photos: 'outdated' }]);
    expect((await loadLessons(database, USABLE)).size).toBe(0);
    expect(await teachingPhotos('milk')).toEqual([null]);
    expect(await outdatedPhotos(MODEL)).toMatchObject([
      { teachingPhoto: null, listPicture: 'milk.jpg' },
    ]);
  });

  it('stay outdated until the new model has described every photo', async () => {
    await storeProduct(
      database,
      milk,
      lesson('model-1', photo(1, 'front.jpg'), photo(2, 'back.jpg')),
    );
    const [front, back] = await outdatedPhotos(MODEL);
    expect(front).toMatchObject({ teachingPhoto: 'front.jpg', listPicture: 'milk.jpg' });
    expect(back).toMatchObject({ teachingPhoto: 'back.jpg', listPicture: null });

    await storeEmbedding(database, front?.id ?? 0, MODEL, embedding(0.5));
    expect(await loadProducts(database, USABLE)).toEqual([{ ...milk, photos: 'outdated' }]);
    expect((await loadLessons(database, USABLE)).get('milk')?.embeddings).toEqual([embedding(0.5)]);

    await storeEmbedding(database, back?.id ?? 0, MODEL, embedding(0.75));
    expect(await loadProducts(database, USABLE)).toEqual([milk]);
    expect(await outdatedPhotos(MODEL)).toEqual([]);
  });

  it('have no photos when saved without any', async () => {
    await storeProduct(database, milk, null);
    expect(await loadProducts(database, USABLE)).toEqual([{ ...milk, photos: 'none' }]);
  });

  it('keep their photos when only the price changes', async () => {
    await storeProduct(database, milk, lesson(MODEL, photo(0.25)));
    const dearer: Product = { ...milk, pricing: { kind: 'item', price: 139 } };
    await storeProduct(database, dearer, null);
    expect(await loadProducts(database, USABLE)).toEqual([dearer]);
    expect((await loadLessons(database, USABLE)).get('milk')?.embeddings).toEqual([
      embedding(0.25),
    ]);
  });

  it('get new photos after the old ones, except for those that are removed', async () => {
    await storeProduct(database, milk, lesson(MODEL, photo(0.25), photo(0.5)));
    await storeProduct(database, { ...milk, id: 'tea', barcode: null }, lesson(MODEL, photo(1)));
    const [first] = await loadPhotos(database, USABLE, 'milk');
    const [other] = await loadPhotos(database, USABLE, 'tea');
    const removedIds = [first?.id ?? 0, other?.id ?? 0];
    await storeProduct(database, milk, {
      ...lesson(MODEL, photo(0.75)),
      removedIds,
    });
    expect(await teachingPhotos('milk')).toEqual(['0.5.jpg', '0.75.jpg']);
    expect(await teachingPhotos('tea')).toEqual(['1.jpg']);
    expect((await loadLesson(database, USABLE, 'milk')).embeddings).toEqual([
      embedding(0.5),
      embedding(0.75),
    ]);
  });

  it('can be looked up without some of their photos', async () => {
    await storeProduct(database, milk, lesson(MODEL, photo(0.25), photo(0.5)));
    const [first] = await loadPhotos(database, USABLE, 'milk');
    const known = await loadLesson(database, USABLE, 'milk', [first?.id ?? 0]);
    expect(known.embeddings).toEqual([embedding(0.5)]);
    expect((await loadLesson(database, USABLE, 'gone')).embeddings).toEqual([]);
  });

  it('cannot share a barcode, and a failed save changes nothing', async () => {
    await storeProduct(database, milk, null);
    const copy = { ...milk, id: 'copy' };
    const photos = lesson(MODEL, photo(1));
    await expect(storeProduct(database, copy, photos)).rejects.toThrow();
    expect(await loadProducts(database, USABLE)).toHaveLength(1);
    expect(await database.all('SELECT id FROM photos')).toHaveLength(0);
  });

  it('get the other views of each photo later, and keep them until a new model makes its own', async () => {
    const views = new Uint8Array(24).fill(7);
    const viewsOf = async (): Promise<Lesson['views'] | undefined> =>
      (await loadLessons(database, USABLE)).get('milk')?.views;
    await storeProduct(database, milk, lesson(MODEL, photo(0.5), photo(0.75)));
    const [first] = await loadPhotosWithoutViews(database, MODEL);
    if (first === undefined) throw new Error('No photo was found');
    expect(first.picture).toBe('0.5.jpg');
    expect(await viewsOf()).toEqual([]);

    await storeViews(database, { ...first, picture: 'an-earlier-one.jpg' }, MODEL, views);
    expect(await viewsOf()).toEqual([]);
    await storeViews(database, first, MODEL, views);
    expect(await viewsOf()).toEqual([views]);
    expect(await loadPhotosWithoutViews(database, MODEL)).toMatchObject([{ picture: '0.75.jpg' }]);

    await storeEmbedding(database, first.id, 'model-9', embedding(0.25));
    expect(await loadPhotosWithoutViews(database, 'model-9')).toEqual([first]);
    expect(first.productId).toBe('milk');
    const viewsFor = async (usable: readonly string[]): Promise<Lesson['views'] | undefined> =>
      (await loadLessons(database, usable)).get('milk')?.views;
    expect(await viewsFor(['model-9', MODEL])).toEqual([views]);
    expect(await viewsFor(['model-9'])).toEqual([]);
  });

  it('are not recognised by a photo with nothing in it, and may need new ones', async () => {
    const taken = Array.from({ length: 6 }, (_, at) => photo((at + 1) / 8));
    const markFirst = async (): Promise<void> => {
      const [first] = await loadPhotosWithoutViews(database, MODEL);
      if (first === undefined) throw new Error('No photo was found');
      await markAsEmpty(database, first);
    };
    await storeProduct(database, milk, lesson(MODEL, ...taken));
    await markFirst();
    expect(await loadPhotosWithoutViews(database, MODEL)).toHaveLength(5);
    expect((await loadLesson(database, USABLE, 'milk')).embeddings).toHaveLength(5);
    expect((await loadLessons(database, USABLE)).get('milk')?.embeddings).toHaveLength(5);
    expect(await loadProducts(database, USABLE)).toEqual([milk]);

    await markFirst();
    expect(await loadProducts(database, USABLE)).toEqual([{ ...milk, photos: 'outdated' }]);
    // A later model may see something after all.
    for (const { id } of await outdatedPhotos('model-9')) {
      await storeEmbedding(database, id, 'model-9', embedding(0.5));
    }
    expect(await loadPhotosWithoutViews(database, 'model-9')).toHaveLength(6);
    expect(await loadProducts(database, ['model-9'])).toEqual([milk]);
  });

  it('take their photos with them when erased', async () => {
    await storeProduct(database, milk, lesson(MODEL, photo(1)));
    await eraseProduct(database, 'milk');
    expect(await loadProducts(database, USABLE)).toEqual([]);
    expect(await database.all('SELECT id FROM photos')).toEqual([]);
  });

  describe('and the cut-outs of their photos', () => {
    const untried: TaughtPhoto = { ...photo(0.5), cutOut: null };
    const unclear: TaughtPhoto = { ...photo(0.75), cutOut: { file: null } };
    const cutOuts = (): Promise<readonly unknown[]> =>
      database.all('SELECT cut_out, cut_out_model FROM photos ORDER BY id');

    it('are stored, and asked for again only when nobody tried or a new model can', async () => {
      await storeProduct(database, milk, lesson(MODEL, photo(0.25), untried, unclear));
      expect(await cutOuts()).toMatchObject([
        { cut_out: 'cut-out-0.25.jpg', cut_out_model: MODEL },
        { cut_out: null, cut_out_model: null },
        { cut_out: null, cut_out_model: MODEL },
      ]);
      expect(await loadUnfinishedPhotos(database, MODEL)).toMatchObject([
        { teachingPhoto: '0.5.jpg', isOutdated: false, needsCutOut: true },
      ]);
      expect(await loadUnfinishedPhotos(database, 'model-9')).toMatchObject([
        { teachingPhoto: '0.25.jpg', isOutdated: true, needsCutOut: false },
        { teachingPhoto: '0.5.jpg', isOutdated: true, needsCutOut: true },
        { teachingPhoto: '0.75.jpg', isOutdated: true, needsCutOut: true },
      ]);
    });

    it('are stored later, but not for another photo that got the same id', async () => {
      await storeProduct(database, milk, lesson(MODEL, untried));
      const [stored] = await loadUnfinishedPhotos(database, MODEL);
      const { id } = stored ?? { id: 0 };
      const earlier = { id, teachingPhoto: 'earlier.jpg' };
      await storeCutOut(database, earlier, MODEL, 'wrong.jpg');
      expect(await loadUnfinishedPhotos(database, MODEL)).toHaveLength(1);

      await storeCutOut(database, { id, teachingPhoto: '0.5.jpg' }, MODEL, null);
      expect(await loadUnfinishedPhotos(database, MODEL)).toEqual([]);
    });
  });

  it('list the picture of the first photo, not of another one', async () => {
    const listed = async (): Promise<readonly (string | null)[]> =>
      (await loadPhotos(database, USABLE, 'milk')).map(({ listPicture }) => listPicture);
    await storeProduct(database, milk, lesson(MODEL, photo(0.25), photo(0.5)));
    expect(await listed()).toEqual(['milk.jpg', null]);
    await storeProduct(database, { ...milk, picture: '0.5.jpg' }, null);
    expect(await listed()).toEqual([null, null]);
  });

  it('remember how they are sold', async () => {
    const plain: Product = { ...milk, barcode: null, photos: 'none' };
    const products: readonly Product[] = [
      { ...plain, id: 'a', pricing: { kind: 'item', price: 129 } },
      { ...plain, id: 'b', pricing: { kind: 'weight', price: 249 } },
      { ...plain, id: 'c', pricing: { kind: 'typed' } },
    ];
    for (const product of products) await storeProduct(database, product, null);
    expect(await loadProducts(database, USABLE)).toEqual(products);

    const changed: Product = { ...plain, id: 'a', pricing: { kind: 'typed' } };
    await storeProduct(database, changed, null);
    expect(await loadProducts(database, USABLE)).toContainEqual(changed);
  });

  it('cannot have a price that is typed each time, or miss one they need', async () => {
    const insert = 'INSERT INTO products (id, name, sold_by, price) VALUES (?, ?, ?, ?)';
    await expect(database.run(insert, ['a', 'A', 'typed', 100])).rejects.toThrow();
    await expect(database.run(insert, ['a', 'A', 'weight', null])).rejects.toThrow();
    await expect(database.run(insert, ['a', 'A', 'dozen', 100])).rejects.toThrow();
  });

  describe('with a damaged row', () => {
    beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
    afterEach(() => jest.restoreAllMocks());

    it('lose that photo and keep the others', async () => {
      const damaged: TaughtPhoto = {
        ...photo(1),
        embedding: new Uint8Array(3),
      };
      await storeProduct(database, milk, lesson(MODEL, damaged, photo(0.5)));
      expect((await loadLessons(database, USABLE)).get('milk')?.embeddings).toEqual([
        embedding(0.5),
      ]);
    });

    it('lose that product and keep the others', async () => {
      const tea: Product = { ...milk, id: 'tea', barcode: null, photos: 'none' };
      await storeProduct(database, milk, null);
      await storeProduct(database, tea, null);
      await database.run('PRAGMA ignore_check_constraints = ON');
      await database.run("UPDATE products SET price = -5 WHERE id = 'milk'");
      expect(await loadProducts(database, USABLE)).toEqual([tea]);
    });
  });
});

const everyKind: Basket = [
  { kind: 'item', id: '1', productId: 'milk', name: 'Milk 1 L', price: 129, quantity: 2 },
  { kind: 'weight', id: '2', productId: 'figs', name: 'Figs', price: 249, unit: 'kg', weight: 350 },
  { kind: 'typed', id: '3', productId: null, name: 'Other item', amount: 50 },
];
const sale: Sale = {
  id: 'sale',
  soldAt: new Date(1_000),
  currencyCode: 'EUR',
  lines: everyKind,
  total: 395,
  cashReceived: 400,
};

it('stores a sale with every kind of line', async () => {
  await storeSale(database, sale);
  expect(await database.all('SELECT * FROM sales')).toMatchObject([
    { id: 'sale', sold_at: 1_000, currency: 'EUR', total: 395, cash_received: 400 },
  ]);
  expect(await database.all('SELECT * FROM sale_lines ORDER BY position')).toMatchObject([
    {
      position: 0,
      sold_by: 'item',
      product_id: 'milk',
      price: 129,
      quantity: 2,
      weight: null,
      weight_unit: null,
      total: 258,
    },
    {
      position: 1,
      sold_by: 'weight',
      product_id: 'figs',
      price: 249,
      quantity: null,
      weight: 350,
      weight_unit: 'kg',
      total: 87,
    },
    { position: 2, sold_by: 'typed', product_id: null, name: 'Other item', price: null, total: 50 },
  ]);
});

it('stores a sale once, as it was when it was tried last', async () => {
  await storeSale(database, sale);
  await storeSale(database, sale);
  expect(await database.all('SELECT * FROM sales')).toHaveLength(1);
  expect(await database.all('SELECT * FROM sale_lines')).toHaveLength(3);

  await storeSale(database, { ...sale, lines: everyKind.slice(2), total: 50, cashReceived: 60 });
  expect(await database.all('SELECT * FROM sales')).toMatchObject([
    { id: 'sale', total: 50, cash_received: 60 },
  ]);
  expect(await database.all('SELECT * FROM sale_lines')).toMatchObject([
    { position: 0, sold_by: 'typed', total: 50 },
  ]);
});

describe('the unfinished basket', () => {
  const shop = { currencyCode: 'EUR', weightUnit: 'kg' } as const;

  it('comes back with every kind of line', async () => {
    expect(await loadBasket(database, shop)).toEqual([]);
    await storeBasket(database, everyKind, shop);
    expect(await loadBasket(database, shop)).toEqual(everyKind);
  });

  it('goes together with the sale', async () => {
    await storeBasket(database, everyKind, shop);
    await expect(storeSale(database, { ...sale, total: 0.5 })).rejects.toThrow();
    expect(await loadBasket(database, shop)).toEqual(everyKind);
    await storeSale(database, sale);
    expect(await loadBasket(database, shop)).toEqual([]);
  });

  it('is left behind when the shop changed its currency or weight unit', async () => {
    await storeBasket(database, everyKind, shop);
    expect(await loadBasket(database, { ...shop, currencyCode: 'USD' })).toEqual([]);
    expect(await loadBasket(database, { ...shop, weightUnit: 'lb' })).toEqual([]);
  });

  it.each(['{', '{}', '{"currencyCode":"EUR","weightUnit":"kg","lines":[{"kind":"item"}]}'])(
    'is empty when it cannot be read: %s',
    async (damaged) => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
      await database.run("INSERT INTO settings VALUES ('basket', ?)", [damaged]);
      expect(await loadBasket(database, shop)).toEqual([]);
      jest.restoreAllMocks();
    },
  );
});

it('refuses a sale line that mixes two ways of selling', async () => {
  const insert = `INSERT INTO sale_lines
    (sale_id, position, sold_by, product_id, name, price, quantity, weight, weight_unit, total)
    VALUES ('s', 0, ?, ?, 'Figs', ?, ?, ?, ?, 100)`;
  await expect(database.run(insert, ['item', 'figs', 100, 1, 350, 'kg'])).rejects.toThrow();
  await expect(database.run(insert, ['weight', 'figs', 100, null, 350, null])).rejects.toThrow();
  await expect(database.run(insert, ['typed', null, 100, null, null, null])).rejects.toThrow();
  await database.run(insert, ['weight', 'figs', 100, null, 350, 'kg']);
});

describe('a shop that comes from an earlier version', () => {
  const shopOn = async (version: number): Promise<Database> => {
    const old = databaseInMemory();
    for (const statement of MIGRATIONS.slice(0, version).flat()) await old.run(statement);
    await old.run(`PRAGMA user_version = ${version}`);
    await old.run(
      `INSERT INTO products (id, name, price, barcode, picture)
       VALUES ('milk', 'Milk 1 L', 129, '4006381333931', 'milk.jpg'), ('salt', 'Salt', 0, NULL, NULL)`,
    );
    await old.run(
      "INSERT INTO photos (product_id, model_version, embedding) VALUES ('milk', ?, ?)",
      [MODEL, embedding(0.5)],
    );
    await old.run(
      "INSERT INTO sales VALUES ('s1', 1000, 'EUR', 387, 400), ('s2', 2000, 'EUR', 5, 5)",
    );
    await old.run(
      `INSERT INTO sale_lines (sale_id, position, product_id, name, price, quantity)
       VALUES ('s1', 0, 'milk', 'Milk 1 L', 129, 3), ('s2', 0, 'gone', 'Gum', 5, 1)`,
    );
    await old.run("INSERT INTO settings VALUES ('currency', 'EUR')");
    return old;
  };

  it.each([1, 2])('keeps everything from version %i', async (version) => {
    const old = await shopOn(version);
    await migrate(old);
    expect(await old.all('PRAGMA user_version')).toMatchObject([
      { user_version: MIGRATIONS.length },
    ]);
    const salt: Product = {
      ...milk,
      id: 'salt',
      name: 'Salt',
      pricing: { kind: 'item', price: 0 },
      barcode: null,
      picture: null,
      photos: 'none',
    };
    expect(await loadProducts(old, USABLE)).toEqual([milk, salt]);
    expect((await loadLessons(old, USABLE)).get('milk')?.embeddings).toEqual([embedding(0.5)]);
    expect(await loadCurrencyCode(old)).toBe('EUR');
    expect(await old.all('SELECT * FROM sales')).toHaveLength(2);
    expect(await old.all('SELECT * FROM sale_lines ORDER BY sale_id')).toMatchObject([
      { sale_id: 's1', sold_by: 'item', product_id: 'milk', price: 129, quantity: 3, total: 387 },
      { sale_id: 's2', sold_by: 'item', product_id: 'gone', price: 5, quantity: 1, total: 5 },
    ]);
  });

  it.each([3, 5])(
    'keeps the photos from version %i, and has their cut-outs made',
    async (version) => {
      const old = databaseInMemory();
      for (const statement of MIGRATIONS.slice(0, version).flat()) await old.run(statement);
      await old.run(`PRAGMA user_version = ${version}`);
      await old.run(
        "INSERT INTO products VALUES ('milk', 'Milk 1 L', 'item', 129, '4006381333931', 'milk.jpg')",
      );
      await old.run(
        `INSERT INTO photos (product_id, model_version, embedding, picture)
       VALUES ('milk', ?1, ?2, 'front.jpg'), ('milk', ?1, ?2, 'back.jpg')`,
        [MODEL, embedding(0.5)],
      );
      await storeBasket(old, everyKind, {
        currencyCode: 'EUR',
        weightUnit: 'kg',
      });
      await migrate(old);
      expect(await loadProducts(old, USABLE)).toEqual([milk]);
      expect(await loadUnfinishedPhotos(old, MODEL)).toMatchObject([
        {
          teachingPhoto: 'front.jpg',
          listPicture: 'milk.jpg',
          isOutdated: false,
          needsCutOut: true,
        },
        {
          teachingPhoto: 'back.jpg',
          listPicture: null,
          isOutdated: false,
          needsCutOut: true,
        },
      ]);
      expect(await loadBasket(old, { currencyCode: 'EUR', weightUnit: 'kg' })).toEqual(everyKind);
    },
  );

  it.each([4, 5, 6])('keeps the other views of the photos from version %i', async (version) => {
    const old = databaseInMemory();
    for (const statement of MIGRATIONS.slice(0, version).flat()) await old.run(statement);
    await old.run(`PRAGMA user_version = ${version}`);
    const views = new Uint8Array(24).fill(7);
    await old.run(
      `INSERT INTO photos (product_id, model_version, embedding, picture, views)
       VALUES ('milk', ?1, ?2, 'front.jpg', ?3), ('milk', ?1, ?2, 'back.jpg', NULL)`,
      [MODEL, embedding(0.5), views],
    );
    await migrate(old);
    expect((await loadLessons(old, USABLE)).get('milk')?.views).toEqual([views]);
    expect(await loadPhotosWithoutViews(old, MODEL)).toMatchObject([{ picture: 'back.jpg' }]);
  });

  it('still refuses the same barcode twice', async () => {
    const old = await shopOn(2);
    await migrate(old);
    await expect(storeProduct(old, { ...milk, id: 'copy' }, null)).rejects.toThrow();
  });
});

it('remembers the weight unit, and nothing it does not know', async () => {
  expect(await loadWeightUnit(database)).toBeNull();
  await storeWeightUnit(database, 'kg');
  await storeWeightUnit(database, 'lb');
  expect(await loadWeightUnit(database)).toBe('lb');
  await database.run("UPDATE settings SET value = 'stone' WHERE key = 'weight_unit'");
  expect(await loadWeightUnit(database)).toBeNull();
});

describe('currency', () => {
  const euro = currencyOrDefault('EUR');
  const yen = currencyOrDefault('JPY');

  it('is remembered', async () => {
    expect(await loadCurrencyCode(database)).toBeNull();
    await storeCurrencyCode(database, 'USD');
    await storeCurrencyCode(database, 'EUR');
    expect(await loadCurrencyCode(database)).toBe('EUR');
  });

  it('changes together with the prices', async () => {
    const tea: Product = { ...milk, id: 'tea', barcode: null, photos: 'none' };
    await storeProduct(database, milk, null);
    await storeProduct(database, tea, null);
    await storeCurrency(database, yen, [{ id: 'milk', price: priceIn(yen, 129, euro) }]);
    expect(await loadCurrencyCode(database)).toBe('JPY');
    const prices = (await loadProducts(database, USABLE)).map(({ id, pricing }) => [id, pricing]);
    expect(prices).toEqual([
      ['milk', { kind: 'item', price: 1 }],
      ['tea', { kind: 'item', price: 129 }],
    ]);
  });
});
