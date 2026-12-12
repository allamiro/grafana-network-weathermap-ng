import { tooltipFlips, tooltipNudge } from './tooltipPlacement';

// #572: a hover tooltip opens next to the cursor (right and below; left of it
// in the right third of the panel, above it below the first 120 px), and is
// then moved only as far as it takes to stay inside the panel.
const W = 600;
const H = 400;
const nudge = (x: number, y: number, width: number, height: number) =>
  tooltipNudge({ x, y, width, height, boundsWidth: W, boundsHeight: H });

describe('tooltipFlips', () => {
  test('opens right and down near the top left', () => {
    expect(tooltipFlips(100, 50, W)).toEqual({ left: false, up: false });
  });
  test('opens left in the right third and up below 120 px', () => {
    expect(tooltipFlips(500, 300, W)).toEqual({ left: true, up: true });
  });
});

describe('tooltipNudge', () => {
  test('a tooltip that fits is not moved', () => {
    expect(nudge(100, 150, 200, 100)).toEqual({ dx: 0, dy: 0 });
    expect(nudge(500, 300, 200, 100)).toEqual({ dx: 0, dy: 0 });
    expect(nudge(100, 50, 200, 100)).toEqual({ dx: 0, dy: 0 });
  });

  test('top edge: a tall tooltip opening upwards flips below the cursor when that fits', () => {
    // Natural top: 150 - 10 - 250 = -110. Below the cursor: 140 .. 390, fits.
    expect(nudge(100, 150, 200, 250)).toEqual({ dx: 0, dy: 250 });
  });

  test('top edge: when neither side fits it is clamped to the top, header first', () => {
    // 350 tall at y=200: above runs -160, below runs to 540 > 400.
    expect(nudge(100, 200, 200, 350)).toEqual({ dx: 0, dy: 160 + 0 - 0 });
    // Taller than the panel: pinned to the top.
    expect(nudge(100, 200, 200, 500)).toEqual({ dx: 0, dy: 310 });
  });

  test('bottom edge: a tooltip opening downwards near the top flips up or is clamped', () => {
    // y=100 opens down: 90 .. 440 > 400. Above: -260, does not fit: clamp to H - h = 50.
    expect(nudge(100, 100, 200, 350)).toEqual({ dx: 0, dy: -40 });
  });

  test('right edge: a tooltip opening right flips left when that fits', () => {
    // x=350 (left of the 65% line) opens right: 364 .. 664 > 600. Left: 64 .. 364.
    expect(nudge(350, 150, 300, 100)).toEqual({ dx: -300, dy: 0 });
  });

  test('left edge: a tooltip opening left is moved back inside', () => {
    // x=400 (> 390, the 65% line) opens left: 414 - 500 = -86. Right: 414 .. 914, no. Clamp to 0.
    expect(nudge(400, 150, 500, 100)).toEqual({ dx: 86, dy: 0 });
  });

  test('wider than the panel: pinned to the left edge', () => {
    expect(nudge(100, 150, 700, 100)).toEqual({ dx: -114, dy: 0 });
  });

  test('no size measured yet (0 x 0) leaves the placement alone', () => {
    expect(nudge(590, 5, 0, 0)).toEqual({ dx: 0, dy: 0 });
  });
});
