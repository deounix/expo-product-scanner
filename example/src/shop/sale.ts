import { basketTotal, type Basket, type BasketLine } from './basket';

type Sale = Readonly<{
  id: string;
  soldAt: Date;
  currencyCode: string;
  lines: readonly BasketLine[];
  total: number;
  cashReceived: number;
}>;

type CashCount =
  Readonly<{ kind: 'short'; missing: number }> | Readonly<{ kind: 'enough'; change: number }>;

const countCash = (total: number, received: number): CashCount =>
  received < total
    ? { kind: 'short', missing: total - received }
    : { kind: 'enough', change: received - total };

const sellForCash = (
  basket: Basket,
  payment: Readonly<{ id: string; soldAt: Date; currencyCode: string; cashReceived: number }>,
): Sale => ({ ...payment, lines: basket, total: basketTotal(basket) });

const NOTE_STEPS: readonly number[] = [1, 2, 5];
const MOST_SUGGESTIONS: number = 3;

/** Round amounts a customer is likely to hand over for this total. */
const likelyCash = (total: number): readonly number[] => {
  if (total <= 0) return [];
  const amounts = new Set<number>();
  for (let power = 1; amounts.size < MOST_SUGGESTIONS; power *= 10) {
    for (const step of NOTE_STEPS) {
      const note = step * power;
      if (note < total / 4) continue;
      const amount = Math.ceil(total / note) * note;
      if (amount > total) amounts.add(amount);
    }
  }
  return [...amounts].sort((a, b) => a - b).slice(0, MOST_SUGGESTIONS);
};

export { countCash, likelyCash, sellForCash, type CashCount, type Sale };
