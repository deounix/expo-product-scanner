import { type Currency } from '@/shop';

import { loadSetting, storeSetting } from './settings';
import { type Database, type Queries } from './types';

const loadCurrencyCode = (database: Database): Promise<string | null> =>
  loadSetting(database, 'currency');

const storeCurrencyCode = (database: Queries, code: string): Promise<void> =>
  storeSetting(database, 'currency', code);

type NewPrice = Readonly<{ id: string; price: number }>;

/** The products come with their prices in the new currency. */
const storeCurrency = (
  database: Database,
  { code }: Currency,
  repriced: readonly NewPrice[],
): Promise<void> =>
  database.transaction(async (transaction) => {
    await storeCurrencyCode(transaction, code);
    for (const { id, price } of repriced) {
      await transaction.run('UPDATE products SET price = ? WHERE id = ?', [price, id]);
    }
  });

export { loadCurrencyCode, storeCurrency, storeCurrencyCode };
