import { type FC } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { spacing } from '@/theme';

import { Button, type ButtonProps } from './Button';

/** "Products" at the normal text size. */
const LONGEST_WORD: number = 80;

interface ButtonPairProps {
  readonly first: ButtonProps;
  readonly second: ButtonProps;
}

/** Side by side, or below each other once the text is so large that words would break. */
const ButtonPair: FC<ButtonPairProps> = ({ first, second }) => {
  const { fontScale } = useWindowDimensions();
  const half = [styles.half, { flexBasis: LONGEST_WORD * fontScale + 2 * spacing.s }];
  return (
    <View style={styles.pair}>
      <Button {...first} style={half} />
      <Button {...second} style={half} />
    </View>
  );
};

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.s },
  half: { flexGrow: 1, paddingHorizontal: spacing.s },
});

export { ButtonPair };
