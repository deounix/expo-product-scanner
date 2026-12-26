import { type FC } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';

import { typography } from '@/theme';

interface SumLineProps {
  readonly label: string;
  readonly sum: string;
  readonly sumStyle?: StyleProp<TextStyle>;
  readonly maxFontSizeMultiplier?: number;
}

/** Read out as one. With large text the sum goes under its label. */
const SumLine: FC<SumLineProps> = ({ label, sum, sumStyle, maxFontSizeMultiplier }) => (
  <View accessible style={styles.line}>
    <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={typography.heading}>
      {label}
    </Text>
    <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[typography.sum, sumStyle]}>
      {sum}
    </Text>
  </View>
);

const styles = StyleSheet.create({
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
});

export { SumLine };
