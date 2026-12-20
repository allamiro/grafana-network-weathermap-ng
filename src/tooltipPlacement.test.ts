import { tooltipFlips, tooltipLeft, tooltipNudge, TOOLTIP_OFFSET_X } from './tooltipPlacement';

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
    // x=350 (left of the 65% line) opens right: 364 .. 664 > 600. Left of
    // the cursor, 14 px from it (#722): 36 .. 336.
    expect(nudge(350, 150, 300, 100)).toEqual({ dx: -328, dy: 0 });
  });

  test('left edge: a tooltip with no room beside the cursor opens above it, moved back inside', () => {
    // x=400 (> 390, the 65% line) opens left: 386 - 500 = -114. Right: 414 .. 914, no.
    // Over the cursor's column instead, clamped to 0 .. 500, and above it
    // (40 .. 140, 10 px over the cursor at 150), not beside it at 140 (#722).
    expect(nudge(400, 150, 500, 100)).toEqual({ dx: 114, dy: 0 });
  });

  test('near the top-right it opens left of the cursor, not over it (#722)', () => {
    // x=550 (> 390) opens left, y=50 (< 120) opens down: 236 .. 536 across,
    // 40 .. 140 down. It fits, so it is not moved, and the pointer is 14 px
    // right of it. It used to open at 264 .. 564, over the pointer.
    expect(tooltipLeft(550, W)).toBe(550 - TOOLTIP_OFFSET_X);
    expect(nudge(550, 50, 300, 100)).toEqual({ dx: 0, dy: 0 });
  });

  test('top edge with no room beside the cursor: below it, clear of the arrow', () => {
    // 500 wide at x=300: neither side fits. Above (y=60): -50, no. Below: 80 .. 180.
    expect(nudge(300, 60, 500, 100)).toEqual({ dx: -214, dy: 30 });
  });

  test('wider than the panel: pinned to the left edge', () => {
    expect(nudge(100, 150, 700, 100)).toEqual({ dx: -114, dy: 0 });
  });

  test('no size measured yet (0 x 0) leaves the placement alone', () => {
    expect(nudge(590, 5, 0, 0)).toEqual({ dx: 0, dy: 0 });
  });
});

// #722: wherever the pointer is, whatever the tooltip's size, in panels of
// several sizes, the tooltip is never under the pointer (it keeps at least
// 10 px from it), and it is inside the panel whenever there is room for it
// beside, above or below the cursor. The tooltip's box is worked out as the
// panel draws it: at tooltipLeft, flipped by its own size, then nudged.
describe('the tooltip is never under the pointer (#722)', () => {
  const PANELS = [
    { w: 300, h: 200 },
    { w: 470, h: 320 },
    { w: 600, h: 400 },
    { w: 900, h: 500 },
    { w: 1400, h: 700 },
  ];
  const SIZES = [
    { w: 120, h: 60 },
    { w: 280, h: 180 },
    { w: 330, h: 260 },
    { w: 460, h: 300 },
    { w: 700, h: 520 },
  ];
  const STEPS = 14;
  const boxAt = (x: number, y: number, size: { w: number; h: number }, panel: { w: number; h: number }) => {
    const flips = tooltipFlips(x, y, panel.w);
    const { dx, dy } = tooltipNudge({
      x,
      y,
      width: size.w,
      height: size.h,
      boundsWidth: panel.w,
      boundsHeight: panel.h,
    });
    const left = tooltipLeft(x, panel.w) - (flips.left ? size.w : 0) + dx;
    const top = y - 10 - (flips.up ? size.h : 0) + dy;
    return { left, top, right: left + size.w, bottom: top + size.h };
  };
  const cases = PANELS.flatMap((panel) =>
    SIZES.map((size) => [`${size.w}x${size.h} in ${panel.w}x${panel.h}`, panel, size] as const)
  );

  test.each(cases)('%s', (_name, panel, size) => {
    const problems: string[] = [];
    let inside = 0;
    for (let i = 0; i <= STEPS; i++) {
      for (let j = 0; j <= STEPS; j++) {
        const x = (panel.w * i) / STEPS;
        const y = (panel.h * j) / STEPS;
        const box = boxAt(x, y, size, panel);
        const from = Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
        if (from < 10 - 1e-9) {
          problems.push(`pointer ${x},${y}: ${from.toFixed(1)} px from the tooltip`);
        }
        const room =
          (size.h <= panel.h && (x - 14 >= size.w || panel.w - x - 14 >= size.w)) ||
          (size.w <= panel.w && (y - 10 >= size.h || panel.h - y - 20 >= size.h));
        const within = box.left >= -0.5 && box.top >= -0.5 && box.right <= panel.w + 0.5 && box.bottom <= panel.h + 0.5;
        if (room && !within) {
          problems.push(`pointer ${x},${y}: room for it, but it runs out of the panel`);
        }
        inside += within ? 1 : 0;
      }
    }
    expect(problems.slice(0, 5)).toEqual([]);
    // Not vacuous: a tooltip smaller than the panel is inside it somewhere.
    if (size.w < panel.w && size.h < panel.h) {
      expect(inside).toBeGreaterThan(0);
    }
  });
});
