import { useRef, useState, type FC } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  isNothingInSquare,
  type Framing,
  type ProductPhoto,
  type ProductScannerViewRef,
} from 'expo-product-scanner';

import { useAnnouncement, useAskBeforeLeaving, useTeachingCameraHeight } from '@/hooks';
import { type SavedPhoto } from '@/services';
import { PHOTOS_NEEDED } from '@/shop';
import { discardTakenPhotos } from '@/storage';
import { colors, spacing, typography } from '@/theme';
import { MOST_PHOTOS, nextShot, vibrateForPhoto } from '@/utils';

import { Button, type ButtonProps } from '../Button';
import { ButtonPair } from '../ButtonPair';
import { PhotoStrip } from './PhotoStrip';
import { CameraFrame } from '../camera/CameraFrame';

/** What the owner can do with the photos the product already has. */
type EarlierPhotos = Readonly<{
  kept: readonly SavedPhoto[];
  useless: readonly SavedPhoto[];
  /** The owner removed some, so there is something to save without a new photo too. */
  isChanged: boolean;
  onDrop: (photo: SavedPhoto) => void;
  onStartAgain: () => void;
}>;

interface PhotoStepProps {
  /** Left out for a new product. */
  readonly earlier?: EarlierPhotos;
  readonly doneLabel: string;
  readonly onDone: (photos: readonly ProductPhoto[]) => void;
  /** Left out when the photos are the only reason to be here. */
  readonly onSkip?: () => void;
  /** A name or price from before is lost too if the owner leaves now. */
  readonly typed?: boolean;
  readonly saving?: boolean;
}

const PHOTOS_LOST: string = 'The photos you took will be lost.';

const whatIsLost = (typed: boolean, taken: number): string => {
  if (typed) return 'What you typed will be lost.';
  return taken > 0 ? PHOTOS_LOST : 'The photos you removed will stay.';
};

type Missed = 'failed' | 'nothingThere';

const guidanceFor = (
  missed: Missed | null,
  framing: Framing | null,
  kept: number,
  taken: number,
): string => {
  if (kept + taken >= MOST_PHOTOS) return nextShot(kept, taken);
  if (missed === 'failed') return 'That photo didn’t work. Hold still and try again.';
  if (missed === 'nothingThere' && framing !== 'oneThing')
    return 'No photo taken. Put the product inside the square.';
  if (framing === 'severalThings') return 'Take the other things away.';
  if (framing === 'empty') return 'Till can’t see a product yet. Move closer.';
  return nextShot(kept, taken);
};

const PhotoStep: FC<PhotoStepProps> = ({
  earlier,
  doneLabel,
  onDone,
  onSkip,
  typed = false,
  saving = false,
}) => {
  const height = useTeachingCameraHeight();
  const { bottom } = useSafeAreaInsets();
  const camera = useRef<ProductScannerViewRef>(null);
  const [photos, setPhotos] = useState<readonly ProductPhoto[]>([]);
  const [taking, setTaking] = useState<boolean>(false);
  const [missed, setMissed] = useState<Missed | null>(null);
  const [framing, setFraming] = useState<Framing | null>(null);
  const kept = earlier?.kept ?? [];
  const count = kept.length + photos.length;
  const isChanged = photos.length > 0 || (earlier?.isChanged ?? false);
  const guidance = guidanceFor(missed, framing, kept.length, photos.length);
  useAnnouncement(guidance);
  useAskBeforeLeaving((isChanged || typed) && !saving, whatIsLost(typed, photos.length));

  const takePhoto = async (): Promise<void> => {
    if (camera.current === null) {
      setMissed('failed');
      return;
    }
    setTaking(true);
    try {
      const photo = await camera.current.takePhoto();
      setPhotos((taken) => [...taken, photo]);
      setMissed(null);
      vibrateForPhoto();
    } catch (error) {
      const reason = isNothingInSquare(error) ? 'nothingThere' : 'failed';
      if (reason === 'failed') console.warn('Taking a photo failed', error);
      setMissed(reason);
    } finally {
      setTaking(false);
    }
  };

  const dropPhoto = (dropped: ProductPhoto): void => {
    setPhotos((taken) => taken.filter(({ uri }) => uri !== dropped.uri));
    discardTakenPhotos([dropped]);
  };

  const takeAnother: ButtonProps = {
    label: 'Take photo',
    spokenLabel: `Take photo ${count + 1}`,
    disabled: taking || saving || count >= MOST_PHOTOS,
    onPress: () => void takePhoto(),
  };

  const explanation = (
    <Text style={typography.quiet}>
      Put only the product inside the square. If a line appears, it should go around the product.
    </Text>
  );

  return (
    <View style={styles.screen}>
      <CameraFrame
        ref={camera}
        task="teach"
        onFraming={setFraming}
        withoutCamera="Photos can’t be taken without it."
        instruction="Put the product inside the square"
        height={height}
      />
      <ScrollView style={styles.screen} contentContainerStyle={styles.below}>
        <View style={styles.guidance}>
          <Text style={typography.heading}>{guidance}</Text>
          {kept.length === 0 && explanation}
        </View>
        <PhotoStrip
          photos={[
            ...kept.map((photo) => ({
              key: `${photo.id}`,
              uri: photo.uri,
              onDrop: () => earlier?.onDrop(photo),
            })),
            ...photos.map((photo) => ({
              key: photo.uri,
              uri: photo.uri,
              onDrop: () => dropPhoto(photo),
            })),
          ]}
          useless={earlier?.useless ?? []}
          fixed={saving}
        />
        {/* The hint speaks of the photos below it, so on a small phone they come first. */}
        {kept.length > 0 && explanation}
        {earlier !== undefined && kept.length > 0 && (
          <Button
            kind="plain"
            label="The package has changed, start again"
            disabled={saving}
            onPress={earlier.onStartAgain}
          />
        )}
        {photos.length === 0 && onSkip !== undefined && (
          <Button kind="plain" label="Carry on without photos" onPress={onSkip} />
        )}
      </ScrollView>
      <View style={[styles.actions, { paddingBottom: bottom + spacing.m }]}>
        {count < PHOTOS_NEEDED || !isChanged ? (
          <Button {...takeAnother} />
        ) : (
          <ButtonPair
            first={{ kind: 'outline', ...takeAnother }}
            second={{
              label: doneLabel,
              disabled: saving,
              onPress: () => onDone(photos),
            }}
          />
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  below: { padding: spacing.l, gap: spacing.l },
  guidance: { gap: spacing.xs },
  // Outside the scrolling part, so that it is in view on a small phone too.
  actions: {
    paddingHorizontal: spacing.l,
    paddingTop: spacing.m,
    borderTopWidth: 1,
    borderColor: colors.line,
  },
});

export { PhotoStep, whatIsLost };
