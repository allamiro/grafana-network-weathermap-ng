import { Box, placeLegends } from './legendPlacement';

// placeLegends decides where the user-placed legends go (#620). The panel
// tests check it on real maps; these check its rules on many random layouts.

const GAP = 4;
type Size = { width: number; height: number };

const overlap = (a: Box, b: Box) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
const inside = (b: Box, room: Size) =>
  b.left >= 0 && b.top >= 0 && b.left + b.width <= room.width && b.top + b.height <= room.height;
const fits = (b: Box, room: Size) => b.width <= room.width && b.height <= room.height;
// A legend's box where placeLegends puts it.
const placedAt = (saved: Box, spot?: { left?: number; top?: number }): Box => ({
  ...saved,
  left: spot?.left ?? saved.left,
  top: spot?.top ?? saved.top,
});
// Grown by the gap on every side: what "clear of it by the gap" means.
const grown = (b: Box): Box => ({
  left: b.left - GAP,
  top: b.top - GAP,
  width: b.width + 2 * GAP,
  height: b.height + 2 * GAP,
});

// A small deterministic random source, so a failure reproduces.
const random = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

describe('placeLegends', () => {
  test('a legend that fits where it was put stays there', () => {
    const room = { width: 800, height: 554 };
    expect(
      placeLegends(
        room,
        {
          colorScale: { left: 10, top: 10, width: 130, height: 270 },
          statusLegend: { left: 600, top: 10, width: 120, height: 60 },
        },
        GAP
      )
    ).toEqual({ colorScale: undefined, statusLegend: undefined });
  });

  test('only the side that runs over is moved', () => {
    const room = { width: 600, height: 400 };
    expect(placeLegends(room, { colorScale: { left: 546, top: 40, width: 130, height: 270 } }, GAP)).toEqual({
      colorScale: { left: 470 },
    });
    expect(placeLegends(room, { colorScale: { left: 40, top: 320, width: 130, height: 270 } }, GAP)).toEqual({
      colorScale: { top: 130 },
    });
  });

  test('a legend bigger than the room keeps its top-left corner in it', () => {
    expect(
      placeLegends({ width: 100, height: 100 }, { colorScale: { left: 30, top: 30, width: 130, height: 270 } }, GAP)
    ).toEqual({ colorScale: { left: 0, top: 0 } });
  });

  test('the status legend keeps its spot when nothing clear of the color scale is left', () => {
    // The color scale fills the room: the status legend is only kept inside.
    expect(
      placeLegends(
        { width: 200, height: 200 },
        {
          colorScale: { left: 0, top: 0, width: 200, height: 200 },
          statusLegend: { left: 150, top: 150, width: 100, height: 40 },
        },
        GAP
      )
    ).toEqual({ colorScale: undefined, statusLegend: { left: 100 } });
  });

  // The rules, on random layouts with whole-pixel sizes. Each failure message
  // carries the layout.
  test('on 300 random layouts: inside the room, clear of each other, and moved the least', () => {
    const next = random(469);
    const int = (max: number) => Math.floor(next() * max);
    // How many layouts took each path, so the test can't pass by never
    // reaching one.
    const seen = { colorScaleMoved: 0, statusStayed: 0, statusMovedClear: 0, statusNowhereClear: 0 };
    for (let i = 0; i < 300; i++) {
      const room = { width: 40 + int(120), height: 40 + int(90) };
      const colorScale = {
        left: int(room.width + 20),
        top: int(room.height + 20),
        width: 10 + int(70),
        height: 10 + int(60),
      };
      const statusLegend = {
        left: int(room.width + 20),
        top: int(room.height + 20),
        width: 10 + int(60),
        height: 10 + int(40),
      };
      const spots = placeLegends(room, { colorScale, statusLegend }, GAP);
      const cs = placedAt(colorScale, spots.colorScale);
      const sl = placedAt(statusLegend, spots.statusLegend);
      const layout = JSON.stringify({ room, colorScale, statusLegend, spots });

      // The color scale: kept where it was put if it fits there, else moved
      // by exactly how far it ran over.
      if (fits(colorScale, room)) {
        seen.colorScaleMoved += spots.colorScale ? 1 : 0;
        expect([layout, inside(cs, room)]).toEqual([layout, true]);
        const overRight = Math.max(0, colorScale.left + colorScale.width - room.width);
        const overBottom = Math.max(0, colorScale.top + colorScale.height - room.height);
        expect([layout, colorScale.left - cs.left, colorScale.top - cs.top]).toEqual([layout, overRight, overBottom]);
      }
      if (!fits(statusLegend, room)) {
        continue;
      }
      expect([layout, inside(sl, room)]).toEqual([layout, true]);

      // The status legend: the nearest spot in the room clear of the color
      // scale by the gap, searched pixel by pixel.
      // Where it is once kept inside the room, before it keeps clear.
      const kept = {
        ...statusLegend,
        left: Math.max(0, Math.min(statusLegend.left, room.width - statusLegend.width)),
        top: Math.max(0, Math.min(statusLegend.top, room.height - statusLegend.height)),
      };
      let nearest = Infinity;
      for (let left = 0; left + sl.width <= room.width; left++) {
        for (let top = 0; top + sl.height <= room.height; top++) {
          const spot = { ...sl, left, top };
          if (!overlap(spot, grown(cs))) {
            nearest = Math.min(nearest, Math.abs(left - kept.left) + Math.abs(top - kept.top));
          }
        }
      }
      if (!overlap(kept, cs)) {
        // Clear where it was kept: it stays there.
        seen.statusStayed++;
        expect([layout, sl.left, sl.top]).toEqual([layout, kept.left, kept.top]);
      } else if (nearest < Infinity) {
        seen.statusMovedClear++;
        expect([layout, overlap(sl, grown(cs))]).toEqual([layout, false]);
        expect([layout, Math.abs(sl.left - kept.left) + Math.abs(sl.top - kept.top)]).toEqual([layout, nearest]);
      } else {
        // Nowhere to go: it stays where it was kept inside the room.
        seen.statusNowhereClear++;
        expect([layout, sl.left, sl.top]).toEqual([layout, kept.left, kept.top]);
      }
    }
    expect(Math.min(...Object.values(seen))).toBeGreaterThanOrEqual(10);
  });
});
