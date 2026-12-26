import { useEffect, useRef } from 'react';
import { type ViewStyle } from 'react-native';
import {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type AnimatedStyle,
} from 'react-native-reanimated';

const LARGEST: number = 1.3;

/** Grows for a moment when the number changes, but not when another product is shown. */
const usePop = (id: string, number: number): AnimatedStyle<ViewStyle> => {
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue<number>(1);
  const last = useRef<Readonly<{ id: string; number: number }>>({ id, number });

  useEffect(() => {
    const isNewNumber = last.current.id === id && last.current.number !== number;
    last.current = { id, number };
    if (!isNewNumber || reducedMotion) return;
    scale.set(LARGEST);
    scale.set(withTiming(1, { duration: 180 }));
  }, [id, number, reducedMotion, scale]);

  return useAnimatedStyle<ViewStyle>(() => ({ transform: [{ scale: scale.get() }] }));
};

export { usePop };
