import { unbrokenEnd } from '../unbrokenEnd';

it('keeps a short unit on the line of its number', () => {
  expect(unbrokenEnd('Yoghurt 4 x 125 g')).toBe('Yoghurt 4 x 125\u00a0g');
  expect(unbrokenEnd('Olive Oil 500 ml')).toBe('Olive Oil 500\u00a0ml');
});

it('leaves other names as they are', () => {
  expect(unbrokenEnd('Kent Silver')).toBe('Kent Silver');
  expect(unbrokenEnd('7')).toBe('7');
});
