import { type FC } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { usePieces, usePriceText } from '@/hooks';
import { hasPrice, ONE_UNIT, quantityOf, type Product } from '@/shop';
import { useBasketStore, useWeightUnitStore } from '@/store';
import { colors, spacing } from '@/theme';

import { ProductPrint } from './ProductPrint';
import { ProductPicture } from '../products/ProductPicture';
import { WeightButton } from '../weight/WeightButton';

interface ProductChoiceProps {
  readonly product: Product;
  readonly onAdd: (product: Product) => void;
  readonly onWeigh: (product: Product) => void;
}

/** One of the products that something could be. A tap adds it. */
const ProductChoice: FC<ProductChoiceProps> = ({ product, onAdd, onWeigh }) => {
  const unit = useWeightUnitStore((store) => store.unit);
  const inBasket = useBasketStore(({ basket }) => quantityOf(basket, product.id));
  const { pieces } = usePieces(product);
  const priceText = usePriceText();
  const price = priceText(product.pricing);
  const weighed = product.pricing.kind === 'weight';
  const amount = weighed ? `, 1 ${unit}` : '';
  const number = pieces > 1 ? `${pieces} ` : '';
  return (
    <View style={styles.choice}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${hasPrice(product) ? 'Add' : 'Type the price of'} ${number}${product.name}${amount}, ${price}, ${inBasket} in basket`}
        onPress={() => onAdd(product)}
        style={({ pressed }) => [styles.pick, pressed && styles.pressed]}
      >
        <ProductPicture product={product} size={48} />
        <ProductPrint name={product.name} price={price} inBasket={inBasket} pieces={pieces} />
      </Pressable>
      {weighed && (
        <WeightButton
          name={product.name}
          weight={ONE_UNIT}
          unit={unit}
          onPress={() => onWeigh(product)}
          smaller
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  choice: { flexDirection: 'row', alignItems: 'center', gap: spacing.s },
  // Under each other, with room for the whole name: two sizes often differ only at its end.
  pick: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m,
    padding: spacing.s,
    borderWidth: 2,
    borderRadius: 3,
    borderColor: colors.ink,
  },
  pressed: { opacity: 0.6 },
});

export { ProductChoice };
