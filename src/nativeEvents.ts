import {
  type Candidate,
  type Framing,
  type SeenProduct,
  type Sighting,
  type SightingHint,
} from './types';

const isCandidate = (value: unknown): value is Candidate =>
  typeof value === 'object' &&
  value !== null &&
  'productId' in value &&
  typeof value.productId === 'string' &&
  'score' in value &&
  typeof value.score === 'number';

const isSeenProduct = (value: unknown): value is SeenProduct =>
  isCandidate(value) && 'count' in value && typeof value.count === 'number';

const isListOf = <Item>(
  value: unknown,
  isItem: (item: unknown) => item is Item,
): value is readonly Item[] => Array.isArray(value) && value.every(isItem);

const isChoice = (value: unknown): value is readonly Candidate[] => isListOf(value, isCandidate);

const readHint = (hint: unknown): SightingHint | null =>
  hint === 'tooDark' || hint === 'tooFar' ? hint : null;

/** Expo records cannot express a union, so a sighting arrives flat. Null if it is not one. */
const readSighting = (event: unknown): Sighting | null => {
  if (typeof event !== 'object' || event === null || !('kind' in event)) return null;
  const { kind } = event;
  switch (kind) {
    case 'barcode':
      return 'code' in event && typeof event.code === 'string' ? { kind, code: event.code } : null;
    case 'sure': {
      if (!('products' in event) || !('doubtful' in event)) return null;
      const { products, doubtful } = event;
      return isListOf(products, isSeenProduct) && isListOf(doubtful, isChoice)
        ? { kind, products, doubtful }
        : null;
    }
    case 'unsure':
    case 'guess':
      return 'choices' in event && isChoice(event.choices)
        ? { kind, choices: event.choices }
        : null;
    case 'unknown':
    case 'empty':
      return { kind, hint: readHint('hint' in event ? event.hint : null) };
    default:
      return null;
  }
};

const readFraming = (event: unknown): Framing | null => {
  if (typeof event !== 'object' || event === null || !('framing' in event)) return null;
  const { framing } = event;
  return framing === 'empty' || framing === 'oneThing' || framing === 'severalThings'
    ? framing
    : null;
};

const readCameraError = (event: unknown): string =>
  typeof event === 'object' &&
  event !== null &&
  'message' in event &&
  typeof event.message === 'string'
    ? event.message
    : 'The camera stopped';

export { readCameraError, readFraming, readSighting };
