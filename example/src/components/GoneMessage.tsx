import { type FC } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { spacing, typography } from '@/theme';

interface GoneMessageProps {
  readonly text: string;
}

/** Instead of a screen whose product or basket line was deleted meanwhile. */
const GoneMessage: FC<GoneMessageProps> = ({ text }) => (
  <View style={styles.message}>
    <Text style={typography.heading}>{text}</Text>
  </View>
);

const styles = StyleSheet.create({
  message: { flex: 1, padding: spacing.l },
});

export { GoneMessage };
