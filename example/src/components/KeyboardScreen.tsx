import { useHeaderHeight } from 'expo-router/react-navigation';
import { type FC, type ReactNode } from 'react';
import { KeyboardAvoidingView, StyleSheet } from 'react-native';

import { colors } from '@/theme';

interface KeyboardScreenProps {
  readonly children: ReactNode;
}

/** A screen below a header that shrinks to make room for the keyboard. */
const KeyboardScreen: FC<KeyboardScreenProps> = ({ children }) => {
  const headerHeight = useHeaderHeight();
  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={styles.screen}
      keyboardVerticalOffset={headerHeight}
    >
      {children}
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ground },
});

export { KeyboardScreen };
