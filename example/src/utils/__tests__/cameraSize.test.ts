import { roomAboveGuide } from '../cameraSize';

it('measures the room above the guide, whichever side of the picture is shorter', () => {
  expect(roomAboveGuide(400, 400)).toBeCloseTo(60);
  // A short phone: the guide keeps its width and moves up to the edge.
  expect(roomAboveGuide(360, 307)).toBeCloseTo(27.5);
  // A tablet held sideways shows a square picture.
  expect(roomAboveGuide(1280, 384)).toBeCloseTo(57.6);
});
