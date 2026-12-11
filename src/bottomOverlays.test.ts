import { Box, boxesOverlap, clearOf, placeBottomOverlays, shiftStyle } from './bottomOverlays';

// The placement rules behind #544. WeathermapPanel.bottomOverlays.test.tsx
// covers the panel; these cover the geometry on its own.

const panel = { width: 600, height: 400 };
const GAP = 4;
const at = (b: Box, s?: { x: number; y: number }): Box => (s ? { ...b, left: b.left + s.x, top: b.top + s.y } : b);
const inside = (b: Box, p = panel) =>
  b.left >= 0 && b.top >= 0 && b.left + b.width <= p.width && b.top + b.height <= p.height;

describe('clearOf', () => {
  const timestamp: Box = { left: 380, top: 379, width: 210, height: 16 };

  test('an overlay that covers nothing stays where it is', () => {
    expect(clearOf(timestamp, 'right', [{ left: 0, top: 0, width: 100, height: 100 }], panel, GAP)).toBeUndefined();
    expect(clearOf(timestamp, 'right', [], panel, GAP)).toBeUndefined();
  });

  test('touching is not covering', () => {
    const beside: Box = { left: 300, top: 379, width: 80, height: 16 };
    expect(clearOf(timestamp, 'right', [beside], panel, GAP)).toBeUndefined();
  });

  test('it slides along the bottom edge, away from its corner, when there is room', () => {
    const legend: Box = { left: 520, top: 300, width: 80, height: 100 };
    const shift = clearOf(timestamp, 'right', [legend], panel, GAP)!;
    expect(shift).toEqual({ x: 520 - GAP - 590, y: 0 });
    expect(boxesOverlap(at(timestamp, shift), legend)).toBe(false);

    const animationLegend: Box = { left: 6, top: 352, width: 200, height: 44 };
    const low: Box = { left: 10, top: 300, width: 100, height: 100 };
    expect(clearOf(animationLegend, 'left', [low], panel, GAP)).toEqual({ x: 110 + GAP - 6, y: 0 });
  });

  test('it goes up, above what it covers, when the bottom edge has no room', () => {
    const animationLegend: Box = { left: 6, top: 352, width: 470, height: 44 };
    const shift = clearOf(timestamp, 'right', [animationLegend], panel, GAP)!;
    expect(shift).toEqual({ x: 0, y: 352 - GAP - 395 });
    expect(boxesOverlap(at(timestamp, shift), animationLegend)).toBe(false);
  });

  test('it goes up only as far as it must, then slides along', () => {
    // FTTx at 600 px: the animation legend across the bottom-left, the
    // color legend in the bottom-right corner. Just above the animation
    // legend and left of the color legend is free, and far lower than above
    // the color legend.
    const p = { width: 550, height: 922 };
    const animationLegend: Box = { left: 6, top: 864, width: 486, height: 52 };
    const legend: Box = { left: 510, top: 710, width: 100, height: 160 };
    const ts: Box = { left: 330, top: 901, width: 210, height: 16 };
    const shift = clearOf(ts, 'right', [animationLegend, legend], p, GAP)!;
    expect(shift.y).toBe(864 - GAP - 917);
    expect(shift.x).toBe(510 - GAP - 540);
    const moved = at(ts, shift);
    expect(boxesOverlap(moved, animationLegend) || boxesOverlap(moved, legend)).toBe(false);
  });

  test('it clears several obstacles in a row', () => {
    const a: Box = { left: 500, top: 370, width: 100, height: 30 };
    const b: Box = { left: 300, top: 380, width: 150, height: 20 };
    const shift = clearOf({ left: 380, top: 379, width: 210, height: 16 }, 'right', [a, b], panel, GAP)!;
    const moved = at(timestamp, shift);
    expect(boxesOverlap(moved, a) || boxesOverlap(moved, b)).toBe(false);
    expect(inside(moved)).toBe(true);
  });

  test('it stays put when no spot inside the panel is free', () => {
    const wall: Box = { left: 0, top: 10, width: 600, height: 390 };
    expect(clearOf(timestamp, 'right', [wall], panel, GAP)).toBeUndefined();
  });

  test('shifts are whole pixels', () => {
    const legend: Box = { left: 520.4, top: 300.6, width: 80, height: 100 };
    const shift = clearOf({ ...timestamp, left: 380.3 }, 'right', [legend], panel, GAP)!;
    expect(Number.isInteger(shift.x)).toBe(true);
    expect(Number.isInteger(shift.y)).toBe(true);
  });
});

describe('placeBottomOverlays', () => {
  test('nothing collides: no shifts at all', () => {
    expect(
      placeBottomOverlays({
        panel: { width: 1200, height: 600 },
        fixed: [{ left: 10, top: 10, width: 110, height: 250 }],
        animationLegend: { left: 12, top: 550, width: 470, height: 44 },
        timestamp: { left: 980, top: 579, width: 210, height: 16 },
        gap: GAP,
      })
    ).toEqual({ animationLegend: undefined, timestamp: undefined });
  });

  test('the timestamp keeps clear of where the animation legend went', () => {
    const legend: Box = { left: 18, top: 300, width: 110, height: 250 };
    const shifts = placeBottomOverlays({
      panel: { width: 800, height: 500 },
      fixed: [legend],
      animationLegend: { left: 8, top: 451, width: 470, height: 44 },
      timestamp: { left: 580, top: 479, width: 210, height: 16 },
      gap: GAP,
    });
    const anim = at({ left: 8, top: 451, width: 470, height: 44 }, shifts.animationLegend);
    const ts = at({ left: 580, top: 479, width: 210, height: 16 }, shifts.timestamp);
    expect(shifts.animationLegend).toEqual({ x: 128 + GAP - 8, y: 0 });
    expect(boxesOverlap(anim, legend)).toBe(false);
    expect(boxesOverlap(ts, anim)).toBe(false);
    expect(boxesOverlap(ts, legend)).toBe(false);
  });

  // The rule for any layout: a moved overlay lands inside the panel and
  // covers nothing; an overlay that covered nothing is not moved.
  test('across random layouts, a moved overlay never covers anything and a free one never moves', () => {
    let seed = 544;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const int = (lo: number, hi: number) => Math.floor(lo + rand() * (hi - lo));
    for (let i = 0; i < 2000; i++) {
      const p = { width: int(200, 1800), height: int(150, 1000) };
      const fixed: Box[] = Array.from({ length: int(0, 4) }, () => ({
        left: int(-50, p.width),
        top: int(-50, p.height),
        width: int(20, 300),
        height: int(20, 400),
      }));
      const aw = int(100, 500);
      const animationLegend: Box | undefined =
        rand() < 0.6 ? { left: p.width * 0.01, top: p.height * 0.99 - 44, width: aw, height: 44 } : undefined;
      const tw = int(80, 230);
      const timestamp: Box = { left: p.width - tw - 10, top: p.height - 21, width: tw, height: 16 };
      const shifts = placeBottomOverlays({ panel: p, fixed, animationLegend, timestamp, gap: GAP });

      const placed = [...fixed];
      if (animationLegend) {
        const anim = at(animationLegend, shifts.animationLegend);
        if (shifts.animationLegend) {
          expect(inside(anim, p)).toBe(true);
          expect(fixed.some((f) => boxesOverlap(anim, f))).toBe(false);
        } else if (!fixed.some((f) => boxesOverlap(animationLegend, f))) {
          expect(anim).toEqual(animationLegend);
        }
        placed.push(anim);
      }
      const ts = at(timestamp, shifts.timestamp);
      if (shifts.timestamp) {
        expect(inside(ts, p)).toBe(true);
        expect(placed.some((f) => boxesOverlap(ts, f))).toBe(false);
      }
      if (!placed.some((f) => boxesOverlap(timestamp, f))) {
        expect(shifts.timestamp).toBeUndefined();
      }
    }
  });
});

test('shiftStyle: no shift, no style', () => {
  expect(shiftStyle(undefined)).toBeUndefined();
  expect(shiftStyle({ x: -12, y: 0 })).toEqual({ transform: 'translate(-12px, 0px)' });
});
