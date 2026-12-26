import { roomFor, type Product } from '@/shop';
import { useBasketStore, useTillStore } from '@/store';
import { isCounted, piecesOf } from '@/utils';

type Pieces = Readonly<{
  /** What a tap on Add puts in the basket. */
  pieces: number;
  most: number;
}>;

/** Follows one product, so that a new number redraws only its own card. */
const usePieces = (product: Product | null): Pieces => {
  const id = product?.id ?? '';
  const most = useBasketStore(({ basket }) => roomFor(basket, id));
  const pieces = useTillStore(({ shown, packs }) =>
    isCounted(shown, id) ? piecesOf(packs.get(id)) : 1,
  );
  return { pieces: Math.min(pieces, most), most };
};

export { usePieces };
