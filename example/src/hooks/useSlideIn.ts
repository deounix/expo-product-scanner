import { useEffect } from 'react';
import { type ViewStyle } from 'react-native';
import {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type AnimatedStyle,
} from 'react-native-reanimated';

const SLIDE_FROM: number = 28;

/** Moves up into place whenever another product is shown. */
const useSlideIn = (id: string | null): AnimatedStyle<ViewStyle> => {
  const reducedMotion = useReducedMotion();
  const offset = useSharedValue<number>(0);

  useEffect(() => {
    if (id === null || reducedMotion) return;
    offset.set(SLIDE_FROM);
    offset.set(withTiming(0, { duration: 140 }));
  }, [id, offset, reducedMotion]);

  return useAnimatedStyle<ViewStyle>(() => ({ transform: [{ translateY: offset.get() }] }));
};

export { useSlideIn };
