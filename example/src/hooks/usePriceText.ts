import { type Pricing } from '@/shop';
import { useWeightUnitStore } from '@/store';

import { useMoney } from './useMoney';

/** "$1.50", "$2.49 per kg", or that there is no fixed price. */
const usePriceText = (): ((pricing: Pricing) => string) => {
  const money = useMoney();
  const unit = useWeightUnitStore((store) => store.unit);
  return (pricing): string => {
    switch (pricing.kind) {
      case 'item':
        return money.price(pricing.price);
      case 'weight':
        return `${money.price(pricing.price)} per ${unit}`;
      case 'typed':
        return 'No fixed price';
    }
  };
};

export { usePriceText };
