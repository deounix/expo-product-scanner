import { StyleSheet } from 'react-native';

import { colors } from './colors';

const TEXT: string = 'Barlow';
const PRICE: string = 'Barlow Condensed';

/** Below 1.2 times the size, Android cuts off the lower part of g and p. */
const typography = StyleSheet.create({
  body: { fontFamily: TEXT, fontWeight: '400', fontSize: 18, lineHeight: 25, color: colors.ink },
  quiet: {
    fontFamily: TEXT,
    fontWeight: '400',
    fontSize: 16,
    lineHeight: 22,
    color: colors.softInk,
  },
  strong: { fontFamily: TEXT, fontWeight: '600', fontSize: 18, lineHeight: 25, color: colors.ink },
  heading: { fontFamily: TEXT, fontWeight: '600', fontSize: 24, lineHeight: 30, color: colors.ink },
  action: { fontFamily: TEXT, fontWeight: '600', fontSize: 20, lineHeight: 26, color: colors.ink },
  price: { fontFamily: PRICE, fontWeight: '600', fontSize: 26, lineHeight: 33, color: colors.ink },
  sum: { fontFamily: PRICE, fontWeight: '700', fontSize: 40, lineHeight: 50, color: colors.ink },
});

const priceFont = { fontFamily: PRICE, fontWeight: '700' } as const;

/** As far as the price follows the text size of the phone. */
const LARGEST_PRICE_SCALE: number = 1.15;
/** As far as the names and prices in a list do. */
const LARGEST_LIST_SCALE: number = 1.4;
/** Digits have nothing below the line. */
const DIGIT_LINE_HEIGHT: number = 0.94;

export { DIGIT_LINE_HEIGHT, LARGEST_LIST_SCALE, LARGEST_PRICE_SCALE, priceFont, typography };
