import { lineTotal, type BasketLine, type Sale } from '@/shop';

import { eraseBasket } from './basket';
import { type Database, type SqlValue } from './types';

/** Price, quantity, weight and weight unit. */
const howSold = (line: BasketLine): readonly SqlValue[] => {
  switch (line.kind) {
    case 'item':
      return [line.price, line.quantity, null, null];
    case 'weight':
      return [line.price, null, line.weight, line.unit];
    case 'typed':
      return [null, null, null, null];
  }
};

/**
 * Takes the place of the same sale if that is already stored: it may have been reported as failed, and
 * the basket changed since. The saved basket goes with it, so what was paid for cannot come back.
 */
const storeSale = (database: Database, sale: Sale): Promise<void> =>
  database.transaction(async (transaction) => {
    await transaction.run('DELETE FROM sale_lines WHERE sale_id = ?', [sale.id]);
    await transaction.run('DELETE FROM sales WHERE id = ?', [sale.id]);
    await transaction.run(
      'INSERT INTO sales (id, sold_at, currency, total, cash_received) VALUES (?, ?, ?, ?, ?)',
      [sale.id, sale.soldAt.getTime(), sale.currencyCode, sale.total, sale.cashReceived],
    );
    for (const [position, line] of sale.lines.entries()) {
      await transaction.run(
        `INSERT INTO sale_lines (sale_id, position, sold_by, product_id, name, total,
           price, quantity, weight, weight_unit)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          sale.id,
          position,
          line.kind,
          line.productId,
          line.name,
          lineTotal(line),
          ...howSold(line),
        ],
      );
    }
    await eraseBasket(transaction);
  });

export { storeSale };
