import { type FC } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { usePriceText } from '@/hooks';
import { type PhotoState, type Product } from '@/shop';
import { colors, LARGEST_LIST_SCALE, spacing, typography } from '@/theme';
import { unbrokenEnd } from '@/utils';

import { ProductPicture } from './ProductPicture';

/** With larger text a price like "$2.49 per lb" leaves too little room for a word beside it. */
const LARGEST_SIDE_BY_SIDE: number = 1.4;

interface ProductRowProps {
  readonly product: Product;
  readonly onPress: (product: Product) => void;
}

const photoNote = (photos: PhotoState): string | null => {
  switch (photos) {
    case 'taught':
      return null;
    case 'outdated':
      return 'Needs new photos';
    case 'none':
      return 'No photos yet';
  }
};

const ProductRow: FC<ProductRowProps> = ({ product, onPress }) => {
  const { fontScale } = useWindowDimensions();
  const priceText = usePriceText();
  const price = priceText(product.pricing);
  const note = photoNote(product.photos);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[product.name, price, note].filter((part) => part !== null).join(', ')}
      onPress={() => onPress(product)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <ProductPicture product={product} size={52} />
      <View style={[styles.words, fontScale > LARGEST_SIDE_BY_SIDE && styles.below]}>
        <View style={styles.name}>
          <Text style={typography.strong}>{unbrokenEnd(product.name)}</Text>
          {note !== null && <Text style={typography.quiet}>{note}</Text>}
        </View>
        <Text maxFontSizeMultiplier={LARGEST_LIST_SCALE} style={typography.price}>
          {price}
        </Text>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m,
    minHeight: 72,
    paddingVertical: spacing.s,
    borderBottomWidth: 1,
    borderColor: colors.line,
  },
  pressed: { opacity: 0.6 },
  words: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: spacing.m,
  },
  below: { flexDirection: 'column', alignItems: 'flex-start' },
  name: { flexGrow: 1, flexShrink: 1 },
});

export { ProductRow };
