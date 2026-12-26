import { useFocusEffect } from 'expo-router';
import { useCallback, type FC } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BasketBar, CameraFrame, SightingPanel } from '@/components';
import { scanAgain, see } from '@/store';
import { colors } from '@/theme';
import { cameraHeight, sideCamera } from '@/utils';

const TillScreen: FC = () => {
  const screen = useWindowDimensions();
  const { top, bottom, right } = useSafeAreaInsets();
  const side = sideCamera(screen);

  useFocusEffect(useCallback<() => void>(() => scanAgain(), []));

  return (
    <View style={[styles.screen, side !== null && styles.sideways]}>
      <View style={side !== null && [styles.side, { width: side }]}>
        <CameraFrame
          task="scan"
          onSighting={see}
          withoutCamera="You can still find products by name."
          height={side ?? cameraHeight(screen, bottom)}
        />
      </View>
      <View style={[styles.panel, side !== null && { paddingTop: top, paddingRight: right }]}>
        <SightingPanel />
        <BasketBar />
      </View>
      <View
        pointerEvents="none"
        style={[styles.statusBar, { height: top }, side !== null && styles.besidePanel]}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ground },
  sideways: { flexDirection: 'row' },
  side: { justifyContent: 'center', backgroundColor: colors.ink },
  panel: { flex: 1 },
  statusBar: { position: 'absolute', width: '100%', backgroundColor: colors.shade },
  // The status bar icons are white and unreadable on the light panel.
  besidePanel: { backgroundColor: colors.ink },
});

export { TillScreen as default };
