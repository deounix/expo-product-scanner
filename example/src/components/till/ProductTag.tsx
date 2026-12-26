import { type FC } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  useAnnouncement,
  useMoney,
  usePieces,
  usePriceText,
  useSlideIn,
  useWeightFormat,
} from '@/hooks';
import { hasPrice, ONE_UNIT, quantityOf, type Product } from '@/shop';
import { useBasketStore, useWeightUnitStore } from '@/store';
import { colors, spacing, typography } from '@/theme';
import { buttonTextScale, cardPrint, unbrokenEnd } from '@/utils';

import { Button } from '../Button';
import { Price } from '../Price';
import { InBasket } from './InBasket';
import { PieceStepper } from './PieceStepper';
import { ProductPicture } from '../products/ProductPicture';
import { WeightButton } from '../weight/WeightButton';

const LONG_NAME: number = 30;
/** With less, the price and the larger buttons do not fit beside each other. */
const ROOM_FOR_LARGER: number = 350;
/** The same for a price at its largest, which has a single digit. */
const ROOM_FOR_LARGEST_PRICE: number = 380;
const SETTLE_MS: number = 700;

interface ProductTagProps {
  /** Null hides the tag but keeps it mounted, so showing the next one costs less. */
  readonly product: Product | null;
  /** Everything in view of it is in the basket. */
  readonly added: boolean;
  readonly onAdd: (product: Product) => void;
  /** Opens the number pad for its weight. */
  readonly onWeigh: (product: Product) => void;
  readonly onDismiss: () => void;
}

const addLabel = (product: Product | null, isDone: boolean, pieces: number): string => {
  if (product?.pricing.kind === 'typed') return 'Type the price';
  if (isDone) return 'Add 1 more';
  return product?.pricing.kind === 'item' && pieces > 1 ? `Add ${pieces}` : 'Add';
};

const spoken = (
  name: string,
  price: string,
  isDone: boolean,
  pieces: number,
  sum: string | undefined,
): string => {
  if (isDone) return `${name}, in the basket`;
  return sum === undefined ? `${name}, ${price}` : `${pieces} ${name}, ${price} each, ${sum}`;
};

const ProductTag: FC<ProductTagProps> = ({ product, added, onAdd, onWeigh, onDismiss }) => {
  const id = product?.id ?? null;
  const money = useMoney();
  const inBasket = useBasketStore(({ basket }) => (id === null ? 0 : quantityOf(basket, id)));
  const { pieces, most } = usePieces(product);
  const slide = useSlideIn(id);
  const priceText = usePriceText();
  const unit = useWeightUnitStore((store) => store.unit);
  const weights = useWeightFormat(unit);
  const price = product !== null && hasPrice(product) ? product.pricing.price : 0;
  const weighed = product?.pricing.kind === 'weight';
  const typed = product?.pricing.kind === 'typed';
  const isItem = product?.pricing.kind === 'item';
  const isDone = isItem && added;
  const screen = useWindowDimensions();
  const textScale = buttonTextScale(screen);
  const parts = money.parts(price);
  const { picture, largestPrice, compact } = cardPrint(screen, useSafeAreaInsets());
  const several = isItem && !isDone && pieces > 1;
  const sum = several ? money.price(price * pieces) : undefined;
  const amount = weighed ? `${weights.full(ONE_UNIT)}, ` : '';
  const label = addLabel(product, isDone, pieces);
  useAnnouncement(
    product === null ? null : spoken(product.name, priceText(product.pricing), isDone, pieces, sum),
    SETTLE_MS,
  );

  return (
    <Animated.View
      style={[styles.tag, compact && styles.compact, product === null && styles.hidden, slide]}
    >
      <ScrollView alwaysBounceVertical={false} contentContainerStyle={styles.print}>
        <View
          accessible
          accessibilityLabel={
            product === null ? '' : `${product.name}, ${priceText(product.pricing)}`
          }
          style={styles.title}
        >
          {product !== null && <ProductPicture product={product} size={picture} />}
          <View style={styles.name}>
            <Text
              maxFontSizeMultiplier={1.5}
              style={
                (product?.name.length ?? 0) > LONG_NAME ? typography.strong : typography.heading
              }
            >
              {unbrokenEnd(product?.name ?? '')}
            </Text>
            {product !== null && (weighed || typed) && (
              <Text maxFontSizeMultiplier={1.3} style={[typography.quiet, styles.howSold]}>
                {priceText(product.pricing)}
                {inBasket > 0 && `, ${inBasket} in basket`}
              </Text>
            )}
            {isItem && !isDone && inBasket > 0 && (
              <Text maxFontSizeMultiplier={1.3} style={[typography.quiet, styles.howSold]}>
                {inBasket} in basket
              </Text>
            )}
          </View>
        </View>
        <View style={[styles.price, typed && styles.hidden]}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Price
              parts={parts}
              smaller={weighed || parts.whole.length > 1 || screen.width < ROOM_FOR_LARGEST_PRICE}
              largest={largestPrice}
              {...(isItem && { per: 'each' })}
            />
          </View>
          {product !== null && weighed && (
            <WeightButton
              key={id}
              name={product.name}
              weight={ONE_UNIT}
              unit={unit}
              onPress={() => onWeigh(product)}
            />
          )}
          {isDone && <InBasket quantity={inBasket} />}
          {product !== null && isItem && !isDone && (
            <PieceStepper
              product={product}
              pieces={pieces}
              most={most}
              larger={screen.width >= ROOM_FOR_LARGER}
            />
          )}
        </View>
      </ScrollView>
      {/* New buttons for every product, so a press that began on the last one does not add this one. */}
      <View key={id} style={styles.actions}>
        <Button
          kind="plain"
          label="Not this"
          spokenLabel="Not this product"
          maxFontSizeMultiplier={textScale}
          onPress={onDismiss}
          style={styles.dismiss}
        />
        <Button
          kind={isDone ? 'outline' : 'main'}
          label={label}
          sum={sum}
          spokenLabel={`${label}, ${product?.name ?? ''}, ${amount}${sum === undefined ? '' : `${sum}, `}${inBasket} in basket`}
          disabled={isItem && most === 0}
          maxFontSizeMultiplier={textScale}
          onPress={() => {
            if (product !== null) onAdd(product);
          }}
          style={styles.add}
        />
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  // Only the print scrolls. Add stays in view on a small phone and with large text.
  tag: {
    flex: 1,
    gap: spacing.s,
    margin: spacing.m,
    padding: spacing.l,
    borderRadius: 3,
    backgroundColor: colors.label,
  },
  compact: { margin: spacing.s, padding: spacing.m },
  hidden: { display: 'none' },
  print: { gap: spacing.xs },
  title: { flexDirection: 'row', alignItems: 'center', gap: spacing.m },
  name: { flex: 1 },
  howSold: { color: colors.ink },
  price: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.s,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.s },
  dismiss: { paddingHorizontal: spacing.s },
  add: { flexGrow: 1, width: 140, minHeight: 68, paddingHorizontal: spacing.s },
});

export { ProductTag };
