import { useBasketStore, useProductStore, useTillStore } from '@/store';
import { addableOn, together, type Together } from '@/utils';

/** What the button for everything on the list would add. */
const useTogether = (): Together => {
  const shown = useTillStore((store) => store.shown);
  const packs = useTillStore((store) => store.packs);
  const catalogue = useProductStore((store) => store.catalogue);
  const basket = useBasketStore((store) => store.basket);
  return together(addableOn(shown, catalogue), packs, basket);
};

export { useTogether };
