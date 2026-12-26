import { useLocalSearchParams } from 'expo-router';
import { type FC, type ReactNode } from 'react';

import { type Product } from '@/shop';
import { useProductStore } from '@/store';

import { GoneMessage } from '../GoneMessage';

interface WithProductProps {
  readonly children: (product: Product) => ReactNode;
}

/** Passes on the product whose id is in the route. */
const WithProduct: FC<WithProductProps> = ({ children }) => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const product = useProductStore(({ catalogue }) => catalogue.byId.get(id));
  if (product === undefined) return <GoneMessage text="This product has been deleted." />;
  return children(product);
};

export { WithProduct };
