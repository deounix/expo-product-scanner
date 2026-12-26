import { type FC, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, spacing } from '@/theme';

interface FooterProps {
  readonly children: ReactNode;
}

/** The total and the button below the part of a screen that scrolls. */
const Footer: FC<FooterProps> = ({ children }) => {
  const { bottom } = useSafeAreaInsets();
  return <View style={[styles.footer, { paddingBottom: bottom + spacing.l }]}>{children}</View>;
};

const styles = StyleSheet.create({
  footer: {
    padding: spacing.l,
    gap: spacing.m,
    borderTopWidth: 2,
    borderColor: colors.ink,
  },
});

export { Footer };
