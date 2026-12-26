import { useIsFocused } from 'expo-router';
import { type FC, type Ref } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import {
  GUIDE_SHARE,
  ProductScannerView,
  type Framing,
  type ProductScannerViewRef,
  type ScannerTask,
  type Sighting,
} from 'expo-product-scanner';

import { useCameraAccess } from '@/hooks';
import { allowCameraInSettings, reportBrokenCamera, tryCameraAgain, useCameraStore } from '@/store';
import { colors, spacing, typography } from '@/theme';
import { cameraWidth, roomAboveGuide } from '@/utils';

import { Button } from '../Button';

/** One line of it at the largest text size, and the gap above. */
const INSTRUCTION_HEIGHT: number = 46;
/** What went wrong, what to do meanwhile, and the button. */
const MESSAGE_HEIGHT: number = 220;
/** As far as the words in place of the picture follow the text size of the phone. */
const LARGEST_MESSAGE_SCALE: number = 1.3;

interface CameraFrameProps {
  readonly ref?: Ref<ProductScannerViewRef>;
  readonly task: ScannerTask;
  readonly onSighting?: (sighting: Sighting) => void;
  readonly onFraming?: (framing: Framing) => void;
  /** What that means here, shown when there is no camera to use. */
  readonly withoutCamera: string;
  /** What to do with the square, written above it. Left out on a small screen, where it would cover it. */
  readonly instruction?: string;
  /** Must not be taller than 4:3, or the guide no longer matches what is cropped. */
  readonly height: number;
}

const CameraFrame: FC<CameraFrameProps> = ({
  ref = null,
  task,
  onSighting,
  onFraming,
  withoutCamera,
  instruction,
  height,
}) => {
  const access = useCameraAccess();
  const problem = useCameraStore((store) => store.problem);
  const { width: screenWidth, fontScale } = useWindowDimensions();
  const width = cameraWidth(screenWidth, height);
  const focused = useIsFocused();

  if (access === 'refused') {
    return (
      <View style={[styles.frame, styles.message, { height }]}>
        <Text
          maxFontSizeMultiplier={LARGEST_MESSAGE_SCALE}
          style={[typography.strong, styles.light]}
        >
          Till is not allowed to use the camera.
        </Text>
        <Button
          kind="outline"
          label="Open settings"
          maxFontSizeMultiplier={LARGEST_MESSAGE_SCALE}
          onPress={allowCameraInSettings}
          style={styles.lightButton}
        />
      </View>
    );
  }

  if (access === 'broken') {
    return (
      <View style={[styles.frame, styles.message, { height }]}>
        <Text
          maxFontSizeMultiplier={LARGEST_MESSAGE_SCALE}
          style={[typography.strong, styles.light]}
        >
          {problem ?? 'The camera isn’t working'}
        </Text>
        {height >= MESSAGE_HEIGHT * Math.min(fontScale, LARGEST_MESSAGE_SCALE) && (
          <Text
            maxFontSizeMultiplier={LARGEST_MESSAGE_SCALE}
            style={[typography.body, styles.light]}
          >
            {withoutCamera}
          </Text>
        )}
        <Button
          kind="outline"
          label="Try the camera again"
          maxFontSizeMultiplier={LARGEST_MESSAGE_SCALE}
          onPress={tryCameraAgain}
          style={styles.lightButton}
        />
      </View>
    );
  }

  return (
    <View style={[styles.frame, { height }]}>
      <View style={[styles.picture, { width }]}>
        {access === 'allowed' && (
          <ProductScannerView
            ref={ref}
            active={focused}
            task={task}
            lightColor={colors.label}
            shadeColor={colors.ink}
            onSighting={onSighting}
            onFraming={onFraming}
            onCameraError={reportBrokenCamera}
            style={StyleSheet.absoluteFill}
          />
        )}
        <View pointerEvents="none" style={styles.guide} />
        {instruction !== undefined && roomAboveGuide(screenWidth, height) >= INSTRUCTION_HEIGHT && (
          <View pointerEvents="none" style={styles.instruction}>
            <Text
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
              style={[typography.strong, styles.light]}
            >
              {instruction}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.ink,
  },
  picture: { height: '100%', alignItems: 'center', justifyContent: 'center' },
  message: { padding: spacing.l, gap: spacing.m },
  light: { color: colors.ground, textAlign: 'center' },
  lightButton: { backgroundColor: colors.ground },
  // The picture is as wide as the frame's short side, or a square, so this is 70% of that side.
  guide: {
    width: `${GUIDE_SHARE * 100}%`,
    aspectRatio: 1,
    borderWidth: 3,
    borderRadius: 3,
    borderColor: colors.ground,
    boxShadow: `0 0 0 1.5px ${colors.shade}, inset 0 0 0 1.5px ${colors.shade}`,
  },
  instruction: {
    position: 'absolute',
    top: spacing.s,
    maxWidth: '94%',
    paddingHorizontal: spacing.m,
    paddingVertical: spacing.xs,
    borderRadius: 3,
    backgroundColor: colors.ink,
  },
});

export { CameraFrame };
