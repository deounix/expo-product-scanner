import { type Ref } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';

type Candidate = Readonly<{
  productId: string;
  /** How alike they look. 1 is identical. */
  score: number;
}>;

type SeenProduct = Candidate &
  Readonly<{
    /** How many of it are in view, 1 or more. Packs that are hidden or not clear are left out. */
    count: number;
  }>;

/** Why the camera may see too little. */
type SightingHint = 'tooDark' | 'tooFar';

type Sighting =
  | Readonly<{ kind: 'barcode'; code: string }>
  | Readonly<{
      kind: 'sure';
      /** Every product in view. */
      products: readonly SeenProduct[];
      /** Other things beside them, each with the products it could be. */
      doubtful: readonly (readonly Candidate[])[];
    }>
  /** One thing that could be any of these. */
  | Readonly<{ kind: 'unsure'; choices: readonly Candidate[] }>
  /** One thing that looks a little like these. */
  | Readonly<{ kind: 'guess'; choices: readonly Candidate[] }>
  /** Something lies there, and it is none of the taught products. */
  | Readonly<{ kind: 'unknown'; hint: SightingHint | null }>
  /** Nothing lies there, or only what already lay beside the last product. */
  | Readonly<{ kind: 'empty'; hint: SightingHint | null }>;

/** What would be on a photo taken now. */
type Framing = 'empty' | 'oneThing' | 'severalThings';

type ScannerTask =
  /** Reports products and barcodes, and lights the products up. */
  | 'scan'
  | 'barcode'
  /** Lights up the thing in the middle, and reports whether other things lie around it. */
  | 'teach';

type ProductPhoto = Readonly<{
  /** `takePhoto` saves a JPEG of the square in the cache directory. Move or delete it. */
  uri: string;
  /** A JPEG of the product alone on white, also in the cache. Null when its outline was not clear. */
  cutOut: string | null;
  /** 192 little-endian float32 values. Store them with `modelVersion`. */
  embedding: Uint8Array;
}>;

type TaughtProduct = Readonly<{
  id: string;
  /** One for each photo. */
  embeddings: readonly Uint8Array[];
  /** What `describeViews` returned for each photo it was asked about. */
  views: readonly Uint8Array[];
}>;

type ProductScannerViewRef = Readonly<{
  /** Rejects when there is nothing in the square, which `isNothingInSquare` tells from other errors. */
  takePhoto: () => Promise<ProductPhoto>;
}>;

interface ProductScannerViewProps {
  readonly ref?: Ref<ProductScannerViewRef>;
  /** Whether the camera runs. Only one view can have it at a time. */
  readonly active: boolean;
  readonly task: ScannerTask;
  /** Hex colour of the light on a product. */
  readonly lightColor: string;
  /** Hex colour of what goes dark around it, and of the edges of the light. */
  readonly shadeColor: string;
  /** Only when it changes. */
  readonly onSighting?: ((sighting: Sighting) => void) | undefined;
  /** Only when it changes, and only while teaching. */
  readonly onFraming?: ((framing: Framing) => void) | undefined;
  /** The message is in English. */
  readonly onCameraError?: ((message: string) => void) | undefined;
  readonly style?: StyleProp<ViewStyle>;
}

export {
  type Candidate,
  type Framing,
  type ProductPhoto,
  type ProductScannerViewProps,
  type ProductScannerViewRef,
  type ScannerTask,
  type SeenProduct,
  type Sighting,
  type SightingHint,
  type TaughtProduct,
};
