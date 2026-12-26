import { type FC } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { type PriceParts } from '@/shop';
import {
  colors,
  DIGIT_LINE_HEIGHT,
  LARGEST_PRICE_SCALE,
  priceFont,
  spacing,
  typography,
} from '@/theme';

/** Long prices step down in size so they still fit beside each other on one line. */
const wholeSize = (length: number): number => {
  if (length <= 3) return 116;
  if (length <= 5) return 92;
  return length <= 7 ? 68 : 50;
};

interface PriceProps {
  readonly parts: PriceParts;
  /** Leaves room for a weight next to it, even on a small phone. */
  readonly smaller?: boolean;
  /** The size of the digits where there is little height. */
  readonly largest?: number;
  /** What it buys, under the cents. */
  readonly per?: string;
}

/** The price as shelf labels print it: large units, small raised cents. */
const Price: FC<PriceProps> = ({ parts, smaller = false, largest = 116, per }) => {
  const { before, whole, fraction, after } = parts;
  const fontSize = Math.min(wholeSize(whole.length) * (smaller ? 0.7 : 1), largest);
  const raised = { ...priceFont, fontSize: fontSize * 0.42, lineHeight: fontSize * 0.5 };
  const symbol = before === '' ? after : before;

  return (
    <View style={[styles.row, before === '' && styles.symbolLast]}>
      <Text maxFontSizeMultiplier={LARGEST_PRICE_SCALE} style={[typography.price, styles.symbol]}>
        {symbol}
      </Text>
      <View style={styles.number}>
        <Text
          maxFontSizeMultiplier={LARGEST_PRICE_SCALE}
          style={[
            typography.price,
            priceFont,
            { fontSize, lineHeight: fontSize * DIGIT_LINE_HEIGHT },
          ]}
        >
          {whole}
        </Text>
        <View style={styles.cents}>
          <Text maxFontSizeMultiplier={LARGEST_PRICE_SCALE} style={[typography.price, raised]}>
            {fraction}
          </Text>
          {per !== undefined && (
            <Text
              maxFontSizeMultiplier={LARGEST_PRICE_SCALE}
              style={[typography.quiet, styles.per]}
            >
              {per}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  symbolLast: { flexDirection: 'row-reverse', justifyContent: 'flex-end' },
  symbol: { marginTop: spacing.s },
  cents: { alignSelf: 'stretch', justifyContent: 'space-between' },
  per: { color: colors.ink },
  // Numbers read left to right in every script.
  number: { flexDirection: 'row', alignItems: 'flex-start', gap: 3, direction: 'ltr' },
});

export { Price };
