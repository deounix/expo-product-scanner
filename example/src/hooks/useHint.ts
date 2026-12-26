import { type SightingHint } from 'expo-product-scanner';

import { useTillStore } from '@/store';

/** Why the camera may see too little. */
const useHint = (): SightingHint | null =>
  useTillStore(({ looks }) =>
    looks?.kind === 'empty' || looks?.kind === 'unknown' ? looks.hint : null,
  );

export { useHint };
