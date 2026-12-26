import { type FC } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { LARGEST_LIST_SCALE, spacing, typography } from '@/theme';
import { unbrokenEnd } from '@/utils';

interface ProductPrintProps {
  readonly name: string;
  readonly price: string;
  readonly inBasket: number;
  /** How many go in with one tap. */
  readonly pieces: number;
}

const ProductPrint: FC<ProductPrintProps> = ({ name, price, inBasket, pieces }) => (
  <View style={styles.print}>
    <Text maxFontSizeMultiplier={LARGEST_LIST_SCALE} style={typography.strong}>
      {unbrokenEnd(name)}
    </Text>
    <View style={styles.numbers}>
      <Text maxFontSizeMultiplier={LARGEST_LIST_SCALE} style={typography.price}>
        {price}
      </Text>
      {pieces > 1 && (
        <Text maxFontSizeMultiplier={LARGEST_LIST_SCALE} style={typography.price}>
          ×{pieces}
        </Text>
      )}
      {inBasket > 0 && (
        <Text maxFontSizeMultiplier={1.3} style={typography.quiet}>
          {inBasket} in basket
        </Text>
      )}
    </View>
  </View>
);

const styles = StyleSheet.create({
  print: { flex: 1 },
  numbers: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: spacing.s },
});

export { ProductPrint };
