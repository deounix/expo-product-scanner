import { useEffect, useRef } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * For the screen reader, as React Native's live regions only work on Android. What the camera sees can
 * flicker, so a sentence waits `settleMs` and is not repeated when the view changes back.
 */
const useAnnouncement = (sentence: string | null, settleMs: number = 0): void => {
  const said = useRef<string | null>(null);

  useEffect(() => {
    const announce = (): void => {
      if (sentence !== null && sentence !== said.current) {
        AccessibilityInfo.announceForAccessibility(sentence);
      }
      said.current = sentence;
    };
    if (settleMs === 0) {
      announce();
      return undefined;
    }
    const waiting = setTimeout(announce, settleMs);
    return (): void => clearTimeout(waiting);
  }, [sentence, settleMs]);
};

export { useAnnouncement };
