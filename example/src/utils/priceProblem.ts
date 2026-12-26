import { HIGHEST_PRICE, type MoneyFormat } from '@/shop';

/** Why an amount that can be read is still no price for a product. */
const priceProblem = (amount: number, money: MoneyFormat): string | null => {
  if (amount === 0) return 'The price can’t be zero.';
  if (amount > HIGHEST_PRICE) return `The highest price is ${money.price(HIGHEST_PRICE)}.`;
  return null;
};

export { priceProblem };
