import { type Candidate, type Sighting } from 'expo-product-scanner';

/** What the scanner says about a product it judges by its looks. */
type Looks = Exclude<Sighting, { kind: 'barcode' }>;

const candidatesIn = (looks: Looks): readonly Candidate[] => {
  switch (looks.kind) {
    case 'sure':
      return [...looks.products, ...looks.doubtful.flat()];
    case 'unsure':
    case 'guess':
      return looks.choices;
    case 'unknown':
    case 'empty':
      return [];
  }
};

const isIn = (looks: Looks, id: string): boolean =>
  candidatesIn(looks).some(({ productId }) => productId === id);

/** How many of a product the camera sees side by side. */
const countIn = (looks: Looks | null, id: string): number => {
  if (looks?.kind !== 'sure') return 0;
  return looks.products.find(({ productId }) => productId === id)?.count ?? 0;
};

export { candidatesIn, countIn, isIn, type Looks };
