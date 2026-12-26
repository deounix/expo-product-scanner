import { router, useLocalSearchParams } from 'expo-router';
import { type FC } from 'react';

import { GoneMessage, WeightForm } from '@/components';
import { changeWeight, useBasketStore } from '@/store';

const ChangeWeightScreen: FC = () => {
  const { line: id } = useLocalSearchParams<{ line: string }>();
  const line = useBasketStore(({ basket }) => basket.find((other) => other.id === id));

  if (line?.kind !== 'weight') {
    return <GoneMessage text="This is no longer in the basket." />;
  }
  return (
    <WeightForm
      name={line.name}
      price={line.price}
      unit={line.unit}
      startWeight={line.weight}
      buttonLabel="Change weight"
      onDone={(weight) => {
        changeWeight(id, weight);
        router.dismissTo('/basket');
      }}
    />
  );
};

export { ChangeWeightScreen as default };
