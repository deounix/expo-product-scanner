import { type FC } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IMAGE_MODEL_LICENCES, MATCHER_LICENCES } from '@/licences';
import { spacing, typography } from '@/theme';

const LicencesScreen: FC = () => {
  const { bottom } = useSafeAreaInsets();

  return (
    <ScrollView contentContainerStyle={[styles.page, { paddingBottom: bottom + spacing.l }]}>
      <Text style={typography.body}>The model that recognises products builds on this work.</Text>
      <Text selectable style={typography.quiet}>
        {IMAGE_MODEL_LICENCES}
      </Text>
      <Text style={typography.body}>The code that compares products builds on this work.</Text>
      <Text selectable style={typography.quiet}>
        {MATCHER_LICENCES}
      </Text>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  page: { padding: spacing.l, gap: spacing.l },
});

export { LicencesScreen as default };
