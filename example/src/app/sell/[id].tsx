import { randomUUID } from 'expo-crypto';
import { Redirect, router } from 'expo-router';
import { useState, type FC } from 'react';

import { AmountForm, WeightForm, WithProduct } from '@/components';
import { ONE_UNIT, type BasketLine, type Product } from '@/shop';
import { sell, useWeightUnitStore } from '@/store';

const sellAndLeave = (line: BasketLine): void => {
  sell(line);
  router.dismissTo('/');
};

interface SellProps {
  readonly product: Product;
}

/** Asks for the weight or the price of a product. The camera is off meanwhile. */
const Sell: FC<SellProps> = ({ product }) => {
  const { id: productId, name, pricing } = product;
  const unit = useWeightUnitStore((store) => store.unit);
  const [id] = useState<string>(() => randomUUID());

  switch (pricing.kind) {
    case 'item':
      return <Redirect href="/" />;
    case 'weight':
      return (
        <WeightForm
          name={name}
          price={pricing.price}
          unit={unit}
          startWeight={ONE_UNIT}
          buttonLabel="Add"
          onDone={(weight) => sellAndLeave({ id, productId, name, ...pricing, unit, weight })}
        />
      );
    case 'typed':
      return (
        <AmountForm
          title={name}
          onDone={(amount) => sellAndLeave({ id, productId, name, ...pricing, amount })}
        />
      );
  }
};

const SellScreen: FC = () => <WithProduct>{(product) => <Sell product={product} />}</WithProduct>;

export { SellScreen as default };
