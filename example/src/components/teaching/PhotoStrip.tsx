import { Image } from 'expo-image';
import { type FC } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PHOTOS_NEEDED } from '@/shop';
import { colors, spacing, typography } from '@/theme';
import { photoCount } from '@/utils';

type StripPhoto = Readonly<{
  key: string;
  /** Null for one that did not come along to this phone. */
  uri: string | null;
  onDrop: () => void;
}>;

interface PhotoStripProps {
  readonly photos: readonly StripPhoto[];
  /** Shown faded. They go when the others are saved. */
  readonly useless: readonly Readonly<{ id: number; uri: string | null }>[];
  readonly fixed: boolean;
}

interface ThumbnailProps {
  readonly uri: string | null;
  readonly mark: string;
}

const Thumbnail: FC<ThumbnailProps> = ({ uri, mark }) => {
  if (uri !== null) return <Image source={uri} style={styles.photo} />;
  return (
    <View style={[styles.photo, styles.gone]}>
      <Text allowFontScaling={false} style={typography.quiet}>
        {mark}
      </Text>
    </View>
  );
};

const PhotoStrip: FC<PhotoStripProps> = ({ photos, useless, fixed }) => {
  const missing = Math.max(0, PHOTOS_NEEDED - photos.length);
  return (
    <View style={styles.strip}>
      {photos.map(({ key, uri, onDrop }, index) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityLabel={`Remove photo ${index + 1}`}
          accessibilityState={{ disabled: fixed }}
          disabled={fixed}
          hitSlop={spacing.xs}
          onPress={onDrop}
        >
          <Thumbnail uri={uri} mark={`${index + 1}`} />
        </Pressable>
      ))}
      {Array.from({ length: missing }, (_, index) => (
        <View key={index} style={[styles.photo, styles.missing]} />
      ))}
      {useless.map(({ id, uri }) => (
        <View key={id} style={styles.useless}>
          <Thumbnail uri={uri} mark="" />
        </View>
      ))}
      <Text style={[typography.quiet, styles.note]}>{photoCount(photos.length)}</Text>
      {photos.some(({ uri }) => uri === null) && (
        <Text style={[typography.quiet, styles.note]}>
          A number stands for a photo from your old phone. The camera still knows it.
        </Text>
      )}
      {useless.length > 0 && (
        <Text style={[typography.quiet, styles.note]}>
          The camera can’t use the faded ones. They are deleted when you save.
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.s },
  photo: { width: 52, height: 52, borderRadius: 2 },
  gone: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line,
  },
  missing: { borderWidth: 2, borderStyle: 'dashed', borderColor: colors.line },
  useless: { opacity: 0.35 },
  note: { width: '100%' },
});

export { PhotoStrip };
