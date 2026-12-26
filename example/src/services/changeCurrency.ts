import { pricedProducts, priceIn, withProduct, type Currency } from '@/shop';
import { openDatabase, storeCurrency } from '@/storage';
import { inTurn, useCurrencyStore, useProductStore } from '@/store';

const reprice = async (to: Currency): Promise<void> => {
  const from = useCurrencyStore.getState().currency;
  const { catalogue } = useProductStore.getState();
  const repriced = pricedProducts(catalogue).flatMap((product) => {
    const price = priceIn(to, product.pricing.price, from);
    return price === product.pricing.price
      ? []
      : [{ ...product, pricing: { ...product.pricing, price } }];
  });
  await storeCurrency(
    await openDatabase(),
    to,
    repriced.map(({ id, pricing: { price } }) => ({ id, price })),
  );
  useProductStore.setState({ catalogue: repriced.reduce(withProduct, catalogue) });
  useCurrencyStore.setState({ currency: to });
};

/** Prices and currency change together, or a price would be read at the wrong scale. */
const changeCurrency = (to: Currency): Promise<void> => inTurn(() => reprice(to));

export { changeCurrency };
