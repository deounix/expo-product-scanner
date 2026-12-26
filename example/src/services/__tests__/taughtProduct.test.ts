import { z } from 'zod';

import { type ProductPhoto } from 'expo-product-scanner';

import { type Product } from '@/shop';
import type * as Storage from '@/storage';
import type * as Store from '@/store';

import { databaseInMemory } from '../../storage/__tests__/databaseInMemory';
import type * as Upkeep from '../photoUpkeep';
import type * as Taught from '../taughtProduct';
import { filesInMemory } from './filesInMemory';

let mockDatabase: Storage.Database;
const mockFiles = new Map<string, string>();
let mockBeforeCopy: (to: string) => Promise<void>;
const mockFileSystem = filesInMemory(mockFiles, (to) => mockBeforeCopy(to));
let mockIds: number = 0;
const mockScanner = {
  modelVersion: 'model-3',
  comparableVersions: ['model-2'],
  describePhoto: jest.fn<Promise<ProductPhoto>, [string]>(),
  describeViews: jest.fn<Promise<Uint8Array>, [string]>(),
  loadProducts: jest.fn<Promise<readonly string[]>, [readonly { id: string }[]]>(),
  putProduct: jest.fn<Promise<void>, [{ embeddings: readonly Uint8Array[] }]>(),
  removeProduct: jest.fn<Promise<void>, [string]>(),
};

jest.mock('expo-product-scanner', () => ({ ProductScanner: mockScanner }));
jest.mock('expo-crypto', () => ({ randomUUID: (): string => `id-${++mockIds}` }));
jest.mock('expo-file-system', () => mockFileSystem);
jest.mock('@/storage', () => ({
  ...jest.requireActual<typeof Storage>('@/storage'),
  openDatabase: async (): Promise<Storage.Database> => mockDatabase,
}));

// Not imported above: loading it takes the files in memory, which have to be there first.
const storage = (): typeof Storage => jest.requireActual<typeof Storage>('@/storage');

const milk: Product = {
  id: 'milk',
  name: 'Milk',
  pricing: { kind: 'item', price: 129 },
  barcode: null,
  picture: null,
  photos: 'none',
};
const dearer: Product = { ...milk, pricing: { kind: 'item', price: 139 } };
const NEVER = new Promise<void>(() => undefined);
const SIDES = ['front', 'back', 'far', 'left', 'elsewhere'];

const describedAs = (uri: string): ProductPhoto => {
  const shown = mockFiles.get(uri);
  if (shown === undefined || shown === 'half a photo') throw new Error(`Unreadable: ${uri}`);
  const cutOut = shown.includes('unclear') ? null : `cache/${++mockIds}-cut.jpg`;
  if (cutOut !== null) mockFiles.set(cutOut, `${shown} cut out`);
  return { uri, cutOut, embedding: new Uint8Array(768).fill(shown.length) };
};

const take = (...sides: readonly string[]): readonly ProductPhoto[] =>
  sides.map((side) => {
    const uri = `cache/${++mockIds}.jpg`;
    mockFiles.set(uri, side);
    return describedAs(uri);
  });

type App = typeof Store &
  typeof Upkeep &
  typeof Taught &
  Readonly<{
    save: (change: Partial<Taught.PhotoChange>, product?: Product) => Promise<void>;
    listed: () => Product | undefined;
  }>;

/** What the app does when it opens, with nothing left in memory from before. */
const openApp = async (): Promise<App> => {
  jest.resetModules();
  mockBeforeCopy = async (): Promise<void> => undefined;
  const store = jest.requireActual<typeof Store>('@/store');
  const upkeep = jest.requireActual<typeof Upkeep>('../photoUpkeep');
  const taught = jest.requireActual<typeof Taught>('../taughtProduct');
  await store.loadCatalogue();
  const save: App['save'] = (change, product = milk) =>
    taught.saveTaughtProduct(product, { added: [], removedIds: [], ...change });
  const listed: App['listed'] = () => store.useProductStore.getState().catalogue.byId.get('milk');
  return { ...store, ...upkeep, ...taught, save, listed };
};

const inFolder = (folder: string): string[] =>
  [...mockFiles].filter(([uri]) => uri.startsWith(folder)).map(([, shown]) => shown);
const taughtFiles = (): string[] => inFolder('documents/teaching-photos/');
const listFiles = (): string[] => inFolder('documents/pictures/');
const both = (...sides: readonly string[]): string[] =>
  sides.flatMap((side) => [side, `${side} cut out`]);

const photoRows = z.array(z.object({ picture: z.string(), cut_out: z.string().nullable() }));

/** What is stored of each photo, with the names replaced by what is on the files. */
const rows = async (): Promise<readonly (readonly (string | null | undefined)[])[]> =>
  photoRows
    .parse(await mockDatabase.all('SELECT picture, cut_out FROM photos ORDER BY id'))
    .map(({ picture, cut_out }) =>
      [picture, cut_out].map((name) =>
        name === null ? null : mockFiles.get(`documents/teaching-photos/${name}`),
      ),
    );

beforeEach(async () => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  mockFiles.clear();
  mockBeforeCopy = async (): Promise<void> => undefined;
  mockDatabase = databaseInMemory();
  await storage().migrate(mockDatabase);
  mockScanner.describePhoto.mockImplementation(async (uri) => describedAs(uri));
  mockScanner.describeViews.mockResolvedValue(new Uint8Array(24));
  mockScanner.loadProducts.mockResolvedValue([]);
  mockScanner.putProduct.mockResolvedValue(undefined);
  mockScanner.removeProduct.mockResolvedValue(undefined);
});

afterEach(() => jest.restoreAllMocks());

const noRoomFor = (name: RegExp): void => {
  mockBeforeCopy = async (to): Promise<void> => {
    if (name.test(to)) throw new Error('No space left');
  };
};

/** Resolves when the app has got that far, and then goes no further. */
const killedAt = (name: RegExp): Promise<void> =>
  new Promise((reached): void => {
    mockBeforeCopy = (to): Promise<void> => {
      if (!name.test(to)) return Promise.resolve();
      reached();
      return NEVER;
    };
  });

describe('new photos', () => {
  it('are kept with their cut-outs, and the list shows the first as it was taken', async () => {
    const app = await openApp();
    await app.save({ added: take(...SIDES) });
    expect(await rows()).toEqual(SIDES.map((side) => [side, `${side} cut out`]));
    expect(listFiles()).toEqual(['front']);
    expect(inFolder('cache/')).toEqual([]);
    expect(app.listed()?.photos).toBe('taught');
    expect((await app.loadSavedPhotos('milk')).map(({ uri }) => mockFiles.get(uri ?? ''))).toEqual(
      SIDES,
    );
  });

  it('teach without a cut-out when the outline is unclear, and it is not tried again', async () => {
    const app = await openApp();
    await app.save({ added: take('unclear', 'back') });
    expect(await rows()).toEqual([
      ['unclear', null],
      ['back', 'back cut out'],
    ]);
    await app.finishSavedPhotos();
    expect(mockScanner.describePhoto).not.toHaveBeenCalled();
  });

  it('are saved when only the cut-out does not fit, which is made at the next start', async () => {
    const app = await openApp();
    noRoomFor(/cut-out/);
    await app.save({ added: take('front', 'back') });
    expect(await rows()).toEqual([
      ['front', null],
      ['back', null],
    ]);
    expect(taughtFiles()).toEqual(['front', 'back']);

    await (await openApp()).finishSavedPhotos();
    expect(await rows()).toEqual([
      ['front', 'front cut out'],
      ['back', 'back cut out'],
    ]);
    expect(listFiles()).toEqual(['front']);
  });

  it('leave nothing behind when the phone is full, and can be saved again', async () => {
    const app = await openApp();
    await app.save({ added: take('front') });
    const added = take('back', 'far');
    noRoomFor(/id-1002/);
    mockIds = 1000;
    await expect(app.save({ added })).rejects.toThrow('No space left');
    expect(taughtFiles()).toEqual(both('front'));
    expect(listFiles()).toEqual(['front']);

    mockBeforeCopy = async (): Promise<void> => undefined;
    await app.save({ added });
    expect((await rows()).map(([shown]) => shown)).toEqual(['front', 'back', 'far']);
  });

  it('change nothing when storing them fails', async () => {
    const app = await openApp();
    await app.save({ added: take('front', 'back') });
    const [front] = await app.loadSavedPhotos('milk');
    mockScanner.putProduct.mockRejectedValueOnce(new Error('no scanner'));
    const change = { added: take('far'), removedIds: [front?.id ?? 0] };
    await expect(app.save(change)).rejects.toThrow('no scanner');
    expect(taughtFiles()).toEqual(both('front', 'back'));
    expect(listFiles()).toEqual(['front']);
    expect(app.listed()?.picture).not.toBeNull();
  });

  it('are not half there when the app was closed while they were being kept', async () => {
    const app = await openApp();
    await app.save({ added: take('front') });
    const killed = killedAt(/cut-out/);
    void app.save({ added: take('back') });
    await killed;
    const next = await openApp();
    expect(await next.loadSavedPhotos('milk')).toHaveLength(1);
    expect(next.listed()).toMatchObject({ photos: 'taught' });
  });
});

describe('files that nothing names', () => {
  it('go at the next start, and no others', async () => {
    const app = await openApp();
    await app.save({ added: take(...SIDES) });
    const before = [...mockFiles];
    const killed = killedAt(/pictures/);
    const later = { ...milk, id: 'later' };
    void app.save({ added: take('front', 'back') }, later);
    await killed;
    expect(mockFiles.size).toBeGreaterThan(before.length + 4);

    const next = await openApp();
    await next.tidyFiles();
    expect([...mockFiles].filter(([uri]) => !uri.startsWith('cache/'))).toEqual(before);
  });

  it('stay while the product is still being saved', async () => {
    const app = await openApp();
    await Promise.all([app.save({ added: take(...SIDES) }), app.tidyFiles()]);
    expect(taughtFiles()).toEqual(both(...SIDES));
    expect(listFiles()).toEqual(['front']);
  });

  it('stay when the names cannot be read', async () => {
    const app = await openApp();
    await app.save({ added: take('front') });
    const before = [...mockFiles];
    await mockDatabase.run('ALTER TABLE products RENAME TO gone');
    await expect(app.tidyFiles()).rejects.toThrow();
    expect([...mockFiles]).toEqual(before);
  });

  it('are photos that were taken and not saved', async () => {
    const taken = 'cache/product-0b3f6c2e-1d7a-4f0e-9c55-2a9d1f3b7e10.jpg';
    mockFiles.set(taken, 'front').set('cache/other.jpg', 'something else');
    storage().discardForgottenPhotos();
    expect([...mockFiles.keys()]).toEqual(['cache/other.jpg']);
  });
});

describe('changing the photos', () => {
  it('adds to those there, and teaches the scanner all of them', async () => {
    const app = await openApp();
    await app.save({ added: take(...SIDES) });
    await app.save({ added: take('right') });
    expect(taughtFiles()).toEqual(both(...SIDES, 'right'));
    expect(listFiles()).toEqual(['front']);
    expect(mockScanner.putProduct.mock.lastCall?.[0].embeddings).toHaveLength(6);
  });

  it('removes one with its cut-out, and lists the next when it was the first', async () => {
    const app = await openApp();
    await app.save({ added: take(...SIDES, 'right') });
    const [first] = await app.loadSavedPhotos('milk');
    await app.save({ removedIds: [first?.id ?? 0] });
    expect(taughtFiles()).toEqual(both('back', 'far', 'left', 'elsewhere', 'right'));
    expect(listFiles()).toEqual(['back']);
    expect(app.listed()?.photos).toBe('taught');
  });

  it('starts again without leaving a file of the old package', async () => {
    const app = await openApp();
    await app.save({ added: take(...SIDES) });
    const old = await app.loadSavedPhotos('milk');
    await app.save({
      added: take('new front'),
      removedIds: old.map(({ id }) => id),
    });
    expect(taughtFiles()).toEqual(both('new front'));
    expect(listFiles()).toEqual(['new front']);
  });

  it('gives a product without photos its first ones', async () => {
    const app = await openApp();
    await app.saveProduct(milk);
    expect(await app.loadSavedPhotos('milk')).toEqual([]);
    await app.save({ added: take('front') });
    expect(app.listed()?.photos).toBe('taught');
    expect(listFiles()).toEqual(['front']);
  });

  it('knows which old photos are of no use', async () => {
    const app = await openApp();
    await app.save({ added: take('front', 'back', 'far', 'left') });
    const [, back, far, left] = await app.loadSavedPhotos('milk');
    await mockDatabase.run('UPDATE photos SET shows_nothing = 1 WHERE id = ?', [back?.id ?? 0]);
    await mockDatabase.run("UPDATE photos SET model_version = 'model-1' WHERE id >= ?", [
      far?.id ?? 0,
    ]);
    mockFiles.delete(left?.uri ?? '');
    const useful = (await app.loadSavedPhotos('milk')).map(({ isUseful }) => isUseful);
    expect(useful).toEqual([true, false, true, false]);
  });

  it('forgets the listed picture with its photo on a phone that has no other', async () => {
    const app = await openApp();
    await app.save({ added: take(...SIDES, 'right') });
    for (const uri of mockFiles.keys()) if (uri.includes('teaching')) mockFiles.delete(uri);
    const [first] = await app.loadSavedPhotos('milk');
    expect(first?.uri).not.toBeNull();
    await app.save({ removedIds: [first?.id ?? 0] });
    expect([...mockFiles]).toEqual([]);
    expect(app.listed()?.picture).toBeNull();
    const left = await app.loadSavedPhotos('milk');
    expect(left.map(({ uri }) => uri)).toEqual(SIDES.map(() => null));

    await app.save({ added: take('top') });
    expect(listFiles()).toEqual(['top']);
  });

  it('keeps the listed picture while its photo is lost and another goes', async () => {
    const app = await openApp();
    await app.save({ added: take(...SIDES, 'right') });
    for (const uri of mockFiles.keys()) if (uri.includes('teaching')) mockFiles.delete(uri);
    const saved = await app.loadSavedPhotos('milk');
    await app.save({ removedIds: [saved[1]?.id ?? 0] });
    expect(listFiles()).toEqual(['front']);
  });

  it('deletes every file with the product', async () => {
    const app = await openApp();
    await app.save({ added: take(...SIDES) });
    await app.deleteProduct(milk);
    expect([...mockFiles]).toEqual([]);
  });
});

describe('a product from before photos were kept twice', () => {
  /** The list shows a cut-out, and the photos have none of their own. */
  const oldShop = async (version: number, ...sides: readonly string[]): Promise<void> => {
    mockDatabase = databaseInMemory();
    const { migrate, MIGRATIONS } = storage();
    for (const statement of MIGRATIONS.slice(0, version).flat()) await mockDatabase.run(statement);
    await mockDatabase.run(`PRAGMA user_version = ${version}`);
    await mockDatabase.run(
      "INSERT INTO products VALUES ('milk', 'Milk', 'item', 129, NULL, 'listed.jpg')",
    );
    mockFiles.set('documents/pictures/listed.jpg', 'front cut out');
    for (const side of sides) {
      mockFiles.set(`documents/teaching-photos/${side}.jpg`, side);
      await mockDatabase.run(
        `INSERT INTO photos (product_id, model_version, embedding, picture)
         VALUES ('milk', 'model-3', ?, ?)`,
        [new Uint8Array(768), `${side}.jpg`],
      );
    }
    await migrate(mockDatabase);
  };

  it.each([3, 5])(
    'gets the photo in the list and its cut-outs, once (version %i)',
    async (version) => {
      await oldShop(version, 'front', 'unclear');
      const app = await openApp();
      await app.finishSavedPhotos();
      expect(listFiles()).toEqual(['front']);
      expect(app.listed()?.picture).toBe('front.jpg');
      expect(await rows()).toEqual([
        ['front', 'front cut out'],
        ['unclear', null],
      ]);
      expect(inFolder('cache/')).toEqual([]);
      expect(mockScanner.describePhoto).toHaveBeenCalledTimes(2);

      await (await openApp()).finishSavedPhotos();
      expect(mockScanner.describePhoto).toHaveBeenCalledTimes(2);
    },
  );

  it.each([/pictures/, /cut-out-front/, /cut-out-back/])(
    'is finished at the next start when the app is closed at %s',
    async (place) => {
      await oldShop(5, 'front', 'back');
      const app = await openApp();
      const killed = killedAt(place);
      void app.finishSavedPhotos();
      await killed;

      const next = await openApp();
      expect(next.listed()?.photos).toBe('taught');
      await next.finishSavedPhotos();
      expect(listFiles()).toEqual(['front']);
      expect(taughtFiles().sort()).toEqual(both('front', 'back').sort());
      expect(await rows()).toEqual([
        ['front', 'front cut out'],
        ['back', 'back cut out'],
      ]);
    },
  );

  it('waits for room on a full phone, and keeps its picture', async () => {
    await oldShop(5, 'front');
    const app = await openApp();
    noRoomFor(/pictures/);
    await app.finishSavedPhotos();
    expect(listFiles()).toEqual(['front cut out']);
    expect(app.listed()?.picture).toBe('listed.jpg');
    mockBeforeCopy = async (): Promise<void> => undefined;
    await app.finishSavedPhotos();
    expect(listFiles()).toEqual(['front']);
  });

  it('is described by a new model also when there is no room for the cut-out', async () => {
    await oldShop(5, 'front');
    await mockDatabase.run("UPDATE photos SET model_version = 'model-2'");
    const app = await openApp();
    noRoomFor(/./);
    await app.finishSavedPhotos();
    expect(await mockDatabase.all('SELECT model_version, cut_out_model FROM photos')).toMatchObject(
      [{ model_version: 'model-3', cut_out_model: null }],
    );
    expect(mockScanner.loadProducts).toHaveBeenCalledTimes(1);
  });

  it('keeps its picture when the photos did not come along to a new phone', async () => {
    await oldShop(5, 'front', 'back');
    mockFiles.delete('documents/teaching-photos/front.jpg');
    mockFiles.delete('documents/teaching-photos/back.jpg');
    const app = await openApp();
    await app.finishSavedPhotos();
    expect(mockScanner.describePhoto).not.toHaveBeenCalled();
    expect(listFiles()).toEqual(['front cut out']);
    const saved = await app.loadSavedPhotos('milk');
    expect(saved.map(({ uri, isUseful }) => [uri === null, isUseful])).toEqual([
      [false, true],
      [true, true],
    ]);

    await app.save({ added: take('far') });
    expect(listFiles()).toEqual(['far']);
    await app.save({ removedIds: saved.map(({ id }) => id) });
    expect(listFiles()).toEqual(['far']);
  });

  it('lists another photo when the first is missing', async () => {
    await oldShop(5, 'front', 'back');
    mockFiles.delete('documents/teaching-photos/front.jpg');
    const app = await openApp();
    await app.finishSavedPhotos();
    expect(listFiles()).toEqual(['back']);
    expect(app.listed()?.picture).toBe('back.jpg');
  });

  it('gets the photo in the list before the model has read any', async () => {
    await oldShop(5, 'front', 'back');
    const app = await openApp();
    let listedThen: readonly string[] = [];
    mockScanner.describePhoto.mockImplementationOnce(async (uri) => {
      listedThen = listFiles();
      return describedAs(uri);
    });
    await app.finishSavedPhotos();
    expect(listedThen).toEqual(['front']);
  });

  it('is recognised from other sides until there are new views', async () => {
    await oldShop(5, 'front');
    await mockDatabase.run(
      "UPDATE photos SET model_version = 'model-2', views = ?, views_model = 'model-2'",
      [new Uint8Array(24).fill(2)],
    );
    const app = await openApp();
    await app.finishSavedPhotos();
    const views = (): Readonly<{ id: string }> | undefined =>
      mockScanner.loadProducts.mock.lastCall?.[0][0];
    expect(views()).toMatchObject({ views: [new Uint8Array(24).fill(2)] });
    await app.learnOtherViews();
    await app.teachScanner();
    expect(views()).toMatchObject({ views: [new Uint8Array(24)] });
  });

  it('gives a photo that only the list had a file of its own', async () => {
    await oldShop(5);
    mockFiles.set('documents/pictures/listed.jpg', 'front');
    await mockDatabase.run(
      "INSERT INTO photos (product_id, model_version, embedding) VALUES ('milk', 'model-1', ?)",
      [new Uint8Array(2048)],
    );
    const app = await openApp();
    await app.finishSavedPhotos();
    expect(await rows()).toEqual([['front', 'front cut out']]);
    expect(listFiles()).toEqual(['front']);
    expect(app.listed()?.photos).toBe('taught');
  });

  it('can get a new price meanwhile, or from a screen that opened before', async () => {
    await oldShop(5, 'front');
    const app = await openApp();
    await Promise.all([app.saveProduct(dearer), app.finishSavedPhotos()]);
    expect(app.listed()).toMatchObject({
      pricing: dearer.pricing,
      picture: 'front.jpg',
    });
    await app.saveProduct({ ...milk, picture: 'listed.jpg' });
    expect(app.listed()).toMatchObject({
      pricing: milk.pricing,
      picture: 'front.jpg',
    });
    expect(listFiles()).toEqual(['front']);
  });

  it('can be deleted while a photo is being read', async () => {
    await oldShop(5, 'front', 'back');
    const app = await openApp();
    mockScanner.describePhoto.mockImplementationOnce(async (uri) => {
      const described = describedAs(uri);
      await app.deleteProduct({ ...milk, picture: 'listed.jpg' });
      return described;
    });
    await app.finishSavedPhotos();
    expect([...mockFiles]).toEqual([]);
    expect(app.listed()).toBeUndefined();
  });

  it('can be deleted while a cut-out is being kept', async () => {
    await oldShop(5, 'front');
    const app = await openApp();
    let deleting: Promise<void> = Promise.resolve();
    mockBeforeCopy = async (to): Promise<void> => {
      if (to.includes('cut-out')) deleting = app.deleteProduct(milk);
      await new Promise((done) => setImmediate(done));
    };
    await app.finishSavedPhotos();
    await deleting;
    expect([...mockFiles]).toEqual([]);
  });

  it('can lose a photo while its cut-out is being made', async () => {
    await oldShop(5, 'front', 'back');
    const app = await openApp();
    const [front] = await app.loadSavedPhotos('milk');
    mockScanner.describePhoto.mockImplementationOnce(async (uri) => {
      const described = describedAs(uri);
      await app.save({ removedIds: [front?.id ?? 0], added: take('far') });
      return described;
    });
    await app.finishSavedPhotos();
    expect(taughtFiles().sort()).toEqual(both('back', 'far').sort());
    expect(listFiles()).toEqual(['back']);
  });
});
