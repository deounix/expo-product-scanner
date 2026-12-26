import { z } from 'zod';

import { type Database } from './types';

/** Append only. A shop's phone may be on any earlier version. */
const MIGRATIONS: readonly (readonly string[])[] = [
  [
    `CREATE TABLE products (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      price INTEGER NOT NULL CHECK (price >= 0),
      barcode TEXT UNIQUE,
      picture TEXT
    ) STRICT`,
    `CREATE TABLE photos (
      id INTEGER PRIMARY KEY,
      product_id TEXT NOT NULL,
      model_version TEXT NOT NULL,
      embedding BLOB NOT NULL
    ) STRICT`,
    'CREATE INDEX photos_by_product ON photos (product_id)',
    `CREATE TABLE sales (
      id TEXT PRIMARY KEY NOT NULL,
      sold_at INTEGER NOT NULL,
      currency TEXT NOT NULL,
      total INTEGER NOT NULL,
      cash_received INTEGER NOT NULL
    ) STRICT`,
    `CREATE TABLE sale_lines (
      sale_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      product_id TEXT NOT NULL,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      PRIMARY KEY (sale_id, position)
    ) STRICT`,
    'CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL) STRICT',
  ],
  ['ALTER TABLE photos ADD COLUMN picture TEXT'],
  [
    `CREATE TABLE products_with_pricing (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      sold_by TEXT NOT NULL CHECK (sold_by IN ('item', 'weight', 'typed')),
      price INTEGER CHECK (price >= 0),
      barcode TEXT UNIQUE,
      picture TEXT,
      CHECK ((sold_by = 'typed') = (price IS NULL))
    ) STRICT`,
    `INSERT INTO products_with_pricing (id, name, sold_by, price, barcode, picture)
     SELECT id, name, 'item', price, barcode, picture FROM products`,
    'DROP TABLE products',
    'ALTER TABLE products_with_pricing RENAME TO products',
    `CREATE TABLE sale_lines_with_pricing (
      sale_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      sold_by TEXT NOT NULL CHECK (sold_by IN ('item', 'weight', 'typed')),
      product_id TEXT,
      name TEXT NOT NULL,
      price INTEGER,
      quantity INTEGER CHECK (quantity > 0),
      weight INTEGER CHECK (weight > 0),
      weight_unit TEXT CHECK (weight_unit IN ('kg', 'lb')),
      total INTEGER NOT NULL,
      PRIMARY KEY (sale_id, position),
      CHECK (sold_by = 'typed' OR product_id IS NOT NULL),
      CHECK ((sold_by = 'typed') = (price IS NULL)),
      CHECK ((sold_by = 'item') = (quantity IS NOT NULL)),
      CHECK ((sold_by = 'weight') = (weight IS NOT NULL)),
      CHECK ((sold_by = 'weight') = (weight_unit IS NOT NULL))
    ) STRICT`,
    `INSERT INTO sale_lines_with_pricing
       (sale_id, position, sold_by, product_id, name, price, quantity, total)
     SELECT sale_id, position, 'item', product_id, name, price, quantity, price * quantity
     FROM sale_lines`,
    'DROP TABLE sale_lines',
    'ALTER TABLE sale_lines_with_pricing RENAME TO sale_lines',
  ],
  ['ALTER TABLE photos ADD COLUMN views BLOB'],
  [
    `ALTER TABLE photos ADD COLUMN shows_nothing INTEGER NOT NULL DEFAULT 0
     CHECK (shows_nothing IN (0, 1))`,
  ],
  [
    'ALTER TABLE photos ADD COLUMN cut_out TEXT',
    // Without a cut-out, the model that found the outline too unclear. Empty until one has tried.
    'ALTER TABLE photos ADD COLUMN cut_out_model TEXT',
  ],
  [
    'ALTER TABLE photos ADD COLUMN views_model TEXT',
    'UPDATE photos SET views_model = model_version WHERE views IS NOT NULL',
  ],
];

const versionRows = z.tuple([z.object({ user_version: z.int() })]);

const migrate = async (database: Database): Promise<void> => {
  const [{ user_version: current }] = versionRows.parse(await database.all('PRAGMA user_version'));
  for (const [index, statements] of MIGRATIONS.entries()) {
    if (index < current) continue;
    await database.transaction(async (transaction) => {
      for (const statement of statements) await transaction.run(statement);
      await transaction.run(`PRAGMA user_version = ${index + 1}`);
    });
  }
};

export { migrate, MIGRATIONS };
