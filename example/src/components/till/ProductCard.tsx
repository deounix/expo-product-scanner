import { type FC } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { useMoney, usePieces, usePriceText } from '@/hooks';
import { ONE_UNIT, quantityOf, type Product } from '@/shop';
import { useBasketStore, useWeightUnitStore } from '@/store';
import { colors, spacing, typography } from '@/theme';
import { buttonTextScale, hasRoomForPictures, unbrokenEnd } from '@/utils';

import { Button } from '../Button';
import { InBasket } from './InBasket';
import { PieceStepper } from './PieceStepper';
import { UnitPrice } from './UnitPrice';
import { ProductPicture } from '../products/ProductPicture';
import { WeightButton } from '../weight/WeightButton';

/** More than fits on one line beside the price. */
const LONG_NAME: number = 24;
/** "Kent Silver" or "Tomatoes" without a break. */
const SHORT_NAME_WIDTH: number = 110;

interface ProductCardProps {
  readonly product: Product;
  /** Everything in view of it is in the basket. */
  readonly added: boolean;
  /** Whether a button below adds this one together with the others. */
  readonly withOthers: boolean;
  /** Puts the buttons under the picture too, on a small screen or with large text. */
  readonly narrow: boolean;
  readonly onAdd: (product: Product) => void;
  readonly onWeigh: (product: Product) => void;
}

/** One of several products in view. */
const ProductCard: FC<ProductCardProps> = ({
  product,
  added,
  withOthers,
  narrow,
  onAdd,
  onWeigh,
}) => {
  const { name, pricing } = product;
  const unit = useWeightUnitStore((store) => store.unit);
  const inBasket = useBasketStore(({ basket }) => quantityOf(basket, product.id));
  const { pieces, most } = usePieces(product);
  const money = useMoney();
  const priceText = usePriceText();

  const screen = useWindowDimensions();
  const textScale = buttonTextScale(screen);
  const minWidth = SHORT_NAME_WIDTH * Math.min(screen.fontScale, textScale);

  const isDone = added && pricing.kind === 'item';
  const sum =
    pricing.kind === 'item' && !isDone && pieces > 1
      ? money.price(pricing.price * pieces)
      : undefined;
  const label = addLabel(product, added, pieces);
  const amount = pricing.kind === 'weight' ? `1 ${unit}, ` : '';
  const buttons = (
    <View style={styles.buttons}>
      {isDone && (
        <View style={styles.rest}>
          <InBasket quantity={inBasket} />
        </View>
      )}
      {pricing.kind === 'item' && !isDone && (
        <PieceStepper product={product} pieces={pieces} most={most} />
      )}
      {pricing.kind === 'weight' && (
        <WeightButton
          name={name}
          weight={ONE_UNIT}
          unit={unit}
          onPress={() => onWeigh(product)}
          smaller
        />
      )}
      <Button
        kind={isDone ? 'plain' : withOthers || added ? 'outline' : 'main'}
        label={label}
        sum={sum}
        spokenLabel={`${label}, ${name}, ${amount}${sum ?? priceText(pricing)}, ${inBasket} in basket`}
        disabled={pricing.kind === 'item' && most === 0}
        maxFontSizeMultiplier={textScale}
        onPress={() => onAdd(product)}
        style={[styles.add, !isDone && styles.rest]}
      />
    </View>
  );

  return (
    <Animated.View
      entering={FadeIn.duration(140)}
      exiting={FadeOut.duration(100)}
      layout={LinearTransition.duration(160)}
      style={styles.card}
    >
      <View style={styles.product}>
        {hasRoomForPictures(screen) && <ProductPicture product={product} size={56} />}
        <View style={styles.side}>
          <View accessible style={styles.print}>
            <View style={name.length > LONG_NAME ? styles.longName : [styles.name, { minWidth }]}>
              <Text maxFontSizeMultiplier={textScale} style={typography.strong}>
                {unbrokenEnd(name)}
              </Text>
              {inBasket > 0 && !isDone && (
                <Text maxFontSizeMultiplier={1.3} style={typography.quiet}>
                  {inBasket} in basket
                </Text>
              )}
            </View>
            <View style={styles.price}>
              <UnitPrice pricing={pricing} textScale={textScale} />
            </View>
          </View>
          {!narrow && buttons}
        </View>
      </View>
      {narrow && buttons}
    </Animated.View>
  );
};

const addLabel = ({ pricing }: Product, added: boolean, pieces: number): string => {
  switch (pricing.kind) {
    case 'item':
      if (added) return 'Add 1 more';
      return pieces > 1 ? `Add ${pieces}` : 'Add';
    case 'weight':
      return 'Add';
    case 'typed':
      return 'Type price';
  }
};

const styles = StyleSheet.create({
  card: {
    flexGrow: 1,
    gap: spacing.s,
    paddingVertical: spacing.s,
    borderBottomWidth: 1,
    borderColor: colors.line,
  },
  product: { flexDirection: 'row', gap: spacing.m },
  side: { flex: 1, justifyContent: 'center', gap: spacing.xs },
  print: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.s },
  // A long name has the line to itself. A long price goes under any name.
  name: { flexGrow: 1, flexShrink: 1 },
  longName: { width: '100%' },
  price: { marginStart: 'auto' },
  buttons: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.s },
  rest: { flex: 1 },
  add: { minHeight: 52, paddingHorizontal: spacing.xs, paddingVertical: spacing.xs },
});

export { ProductCard };
