import { Box, measureLegends, placeLegends } from './legendPlacement';
import { WeathermapSettings } from './types';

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

// Scale profiles in use (#469): the color scale blocks are drawn in a stack
// that fits itself into the panel. The status legend keeps clear of it, and
// the stack is never moved here.
describe('the legend stack of scale profiles', () => {
  const stack: Box = { left: 0, top: 0, width: 150, height: 300 };

  test('placeLegends: the status legend keeps clear of the stack, which keeps its place', () => {
    const spots = placeLegends(
      { width: 800, height: 600 },
      { statusLegend: { left: 100, top: 20, width: 120, height: 60 } },
      GAP,
      stack
    );
    expect(spots.colorScale).toBeUndefined();
    // Moved the least: right of the stack, by the gap.
    expect(spots.statusLegend).toEqual({ left: 154 });
  });

  test('measureLegends reads the stack where it is laid out', () => {
    const at = (el: HTMLElement, box: Box) => {
      el.getBoundingClientRect = () =>
        ({ ...box, x: box.left, y: box.top, right: box.left + box.width, bottom: box.top + box.height }) as DOMRect;
    };
    const panel = document.createElement('div');
    at(panel, { left: 10, top: 20, width: 800, height: 600 });
    const stackEl = document.createElement('div');
    stackEl.dataset.testid = 'color-scale-stack';
    at(stackEl, { left: 10, top: 20, width: 150, height: 300 });
    const statusEl = document.createElement('div');
    statusEl.dataset.testid = 'status-legend';
    at(statusEl, { left: 110, top: 40, width: 120, height: 60 });
    panel.append(stackEl, statusEl);
    const settings = {
      scale: { position: { x: 0, y: 0 } },
      statusLegend: { position: { x: 12.5, y: 20 / 6 } },
    } as unknown as WeathermapSettings;

    expect(measureLegends(panel, settings, {}, GAP)).toEqual({ statusLegend: { left: 154 } });
    // Without the stack, it stays where it was put.
    stackEl.remove();
    expect(measureLegends(panel, settings, {}, GAP)).toEqual({});
  });
});

// No legend covers the corner timestamp (#711): the color scale and the status
// legend keep clear of its text wherever they are placed or moved, and the
// animation legend moves off it if it covers it.
describe('placeLegends with the corner timestamp (#711)', () => {
  // A 600 x 400 room with the timestamp's text in its bottom-right corner,
  // inside its 10 px x 5 px padding.
  const room = { width: 600, height: 400 };
  const timestamp = { left: 477, top: 379, width: 113, height: 16 };

  test('a color scale moved into the corner to fit moves up off the timestamp', () => {
    // Saved at 92 % / 92 %: kept inside at 470 / 130, over the timestamp.
    expect(
      placeLegends(room, { colorScale: { left: 552, top: 368, width: 130, height: 270 }, timestamp }, GAP)
    ).toEqual({ colorScale: { left: 470, top: 379 - 270 - GAP } });
  });

  test('a color scale that fits where it was put but covers the timestamp moves the least off it', () => {
    // Up 21 px, rather than left 47.
    expect(
      placeLegends(room, { colorScale: { left: 420, top: 196, width: 100, height: 200 }, timestamp }, GAP)
    ).toEqual({ colorScale: { top: 379 - 200 - GAP } });
  });

  test('the status legend keeps clear of the timestamp and the color scale', () => {
    expect(
      placeLegends(
        room,
        {
          colorScale: { left: 300, top: 100, width: 130, height: 270 },
          statusLegend: { left: 480, top: 340, width: 120, height: 60 },
          timestamp,
        },
        GAP
      )
    ).toEqual({ colorScale: undefined, statusLegend: { top: 379 - 60 - GAP } });
  });

  test('a status legend with no room clear of both keeps clear of the color scale, as before', () => {
    // The color scale fills all but the bottom 60 px, where the timestamp is.
    expect(
      placeLegends(
        { width: 200, height: 200 },
        {
          colorScale: { left: 0, top: 0, width: 200, height: 140 },
          statusLegend: { left: 80, top: 150, width: 120, height: 50 },
          timestamp: { left: 90, top: 180, width: 100, height: 15 },
        },
        GAP
      )
    ).toEqual({ colorScale: undefined, statusLegend: undefined });
  });

  test('the animation legend moves up off the timestamp, by a shift', () => {
    expect(
      placeLegends(room, { animationLegend: { left: 6, top: 350, width: 560, height: 46 }, timestamp }, GAP)
    ).toEqual({ animationLegend: { x: 0, y: 379 - 46 - GAP - 350 } });
  });

  test('the animation legend moved off the timestamp keeps clear of the other legends too', () => {
    // Just above the timestamp is the status legend: it goes above that.
    expect(
      placeLegends(
        room,
        {
          statusLegend: { left: 400, top: 300, width: 120, height: 60 },
          animationLegend: { left: 6, top: 350, width: 560, height: 46 },
          timestamp,
        },
        GAP
      )
    ).toEqual({ statusLegend: undefined, animationLegend: { x: 0, y: 300 - 46 - GAP - 350 } });
  });

  test('an animation legend clear of every other overlay stays', () => {
    expect(
      placeLegends(
        room,
        {
          colorScale: { left: 0, top: 100, width: 130, height: 200 },
          animationLegend: { left: 6, top: 350, width: 300, height: 46 },
          timestamp,
        },
        GAP
      )
    ).toEqual({ colorScale: undefined });
  });

  test('without the timestamp nothing keeps clear of its corner', () => {
    expect(
      placeLegends(
        room,
        {
          colorScale: { left: 552, top: 368, width: 130, height: 270 },
          animationLegend: { left: 6, top: 350, width: 400, height: 46 },
        },
        GAP
      )
    ).toEqual({ colorScale: { left: 470, top: 130 } });
  });

  // The rules, on random layouts with whole-pixel sizes and the timestamp near
  // the room's bottom-right corner. Each failure message carries the layout.
  test('on 300 random layouts: no legend covers the timestamp if it can go elsewhere, and each moves the least', () => {
    const next = random(620);
    const int = (max: number) => Math.floor(next() * max);
    const seen = {
      colorScaleOffTimestamp: 0,
      statusClearOfBoth: 0,
      statusClearOfColorScaleOnly: 0,
      animationStayed: 0,
      animationMoved: 0,
      animationMovedForOthers: 0,
      timestampMoved: 0,
    };
    const distance = (a: Box, b: Box) => Math.abs(a.left - b.left) + Math.abs(a.top - b.top);
    // The least distance from `from` to a spot in the room clear of each of
    // `others` by the gap, searched pixel by pixel; Infinity if there is none.
    const nearestClear = (from: Box, others: Box[]) => {
      let nearest = Infinity;
      for (let left = 0; left + from.width <= room.width; left++) {
        for (let top = 0; top + from.height <= room.height; top++) {
          const spot = { ...from, left, top };
          if (others.every((o) => !overlap(spot, grown(o)))) {
            nearest = Math.min(nearest, distance(spot, from));
          }
        }
      }
      return nearest;
    };
    let room = { width: 0, height: 0 };
    const keptInside = (b: Box): Box => ({
      ...b,
      left: Math.max(0, Math.min(b.left, room.width - b.width)),
      top: Math.max(0, Math.min(b.top, room.height - b.height)),
    });
    for (let i = 0; i < 300; i++) {
      // Every other layout in a cramped room, where there is often no spot
      // clear of everything.
      room = i % 2 ? { width: 60 + int(120), height: 50 + int(90) } : { width: 40 + int(40), height: 40 + int(30) };
      const tsSize = { width: 10 + int(40), height: 5 + int(10) };
      const timestamp = {
        ...tsSize,
        left: room.width - tsSize.width - int(10),
        top: room.height - tsSize.height - int(6),
      };
      const colorScale = {
        left: int(room.width + 20),
        top: int(room.height + 20),
        width: 10 + int(50),
        height: 10 + int(50),
      };
      const statusLegend = {
        left: int(room.width + 20),
        top: int(room.height + 20),
        width: 10 + int(50),
        height: 10 + int(30),
      };
      // Near the bottom-left corner. Absolutely positioned with no width of
      // its own, it is never wider than the room right of its left side.
      const animationLeft = int(8);
      const animationHeight = 8 + int(20);
      const animationLegend = {
        left: animationLeft,
        top: room.height - animationHeight - int(8),
        width: 20 + int(room.width - 20 - animationLeft),
        height: animationHeight,
      };
      const spots = placeLegends(room, { colorScale, statusLegend, animationLegend, timestamp }, GAP);
      const cs = placedAt(colorScale, spots.colorScale);
      const sl = placedAt(statusLegend, spots.statusLegend);
      const al = {
        ...animationLegend,
        left: animationLegend.left + (spots.animationLegend?.x ?? 0),
        top: animationLegend.top + (spots.animationLegend?.y ?? 0),
      };
      const layout = JSON.stringify({ room, timestamp, colorScale, statusLegend, animationLegend, spots });

      // The color scale: kept inside, then off the timestamp by the least.
      if (fits(colorScale, room)) {
        expect([layout, inside(cs, room)]).toEqual([layout, true]);
        const kept = keptInside(colorScale);
        if (overlap(kept, timestamp)) {
          const nearest = nearestClear(kept, [timestamp]);
          if (nearest < Infinity) {
            seen.colorScaleOffTimestamp++;
            expect([layout, overlap(cs, grown(timestamp)), distance(cs, kept)]).toEqual([layout, false, nearest]);
          }
        } else {
          expect([layout, cs.left, cs.top]).toEqual([layout, kept.left, kept.top]);
        }
      }

      // The status legend: clear of both if there is room, no further than
      // the nearest spot clear of both by the gap; else clear of the color
      // scale alone, as before.
      if (fits(statusLegend, room) && fits(colorScale, room)) {
        expect([layout, inside(sl, room)]).toEqual([layout, true]);
        const kept = keptInside(statusLegend);
        if (!overlap(kept, cs) && !overlap(kept, timestamp)) {
          expect([layout, sl.left, sl.top]).toEqual([layout, kept.left, kept.top]);
        } else {
          const nearestBoth = nearestClear(kept, [cs, timestamp]);
          if (nearestBoth < Infinity) {
            seen.statusClearOfBoth++;
            expect([layout, overlap(sl, cs), overlap(sl, timestamp)]).toEqual([layout, false, false]);
            expect([layout, distance(sl, kept) <= nearestBoth]).toEqual([layout, true]);
          } else if (overlap(sl, cs) || overlap(sl, timestamp)) {
            // No room clear of both: clear of the color scale alone, as
            // before, or kept where it was if there is none.
            const nearestCs = overlap(kept, cs) ? nearestClear(kept, [cs]) : 0;
            if (nearestCs < Infinity) {
              seen.statusClearOfColorScaleOnly++;
              expect([layout, overlap(sl, cs), distance(sl, kept)]).toEqual([layout, false, nearestCs]);
            } else {
              expect([layout, sl.left, sl.top]).toEqual([layout, kept.left, kept.top]);
            }
          }
          // Otherwise clear of both, by the gap from the one it moved for,
          // and maybe right up against the other.
        }
      }

      // The animation legend: moved only if it covers the timestamp or
      // another legend (#544), then off all of them if there is room, else
      // off the timestamp.
      const overlays = [timestamp, cs, sl];
      if (!overlays.some((o) => overlap(animationLegend, o))) {
        seen.animationStayed++;
        expect([layout, spots.animationLegend]).toEqual([layout, undefined]);
      } else if (fits(animationLegend, room)) {
        const nearestAll = nearestClear(animationLegend, overlays);
        const nearestTs = nearestClear(animationLegend, [timestamp]);
        if (!overlays.some((o) => overlap(al, o))) {
          // Clear of all of them: inside, and no further than the nearest
          // spot clear of all of them by the gap.
          if (overlap(animationLegend, timestamp)) {
            seen.animationMoved++;
          } else {
            seen.animationMovedForOthers++;
          }
          expect([layout, inside(al, room)]).toEqual([layout, true]);
          expect([layout, distance(al, animationLegend) <= nearestAll]).toEqual([layout, true]);
        } else if (overlap(animationLegend, timestamp) && nearestTs < Infinity) {
          // No spot found clear of all: clear of the timestamp alone.
          expect([layout, overlap(al, timestamp), distance(al, animationLegend)]).toEqual([layout, false, nearestTs]);
        } else if (!overlap(animationLegend, timestamp)) {
          // Over another legend only, with no spot found clear of all: it
          // stays.
          expect([layout, spots.animationLegend]).toEqual([layout, undefined]);
        }
      }

      // The timestamp, last: moved only if a legend still covers it, then to
      // a spot clear of all of them, no further than the nearest; else not.
      const placed = [cs, sl, al];
      const ts = {
        ...timestamp,
        left: timestamp.left + (spots.timestamp?.x ?? 0),
        top: timestamp.top + (spots.timestamp?.y ?? 0),
      };
      if (!placed.some((o) => overlap(timestamp, o))) {
        expect([layout, spots.timestamp]).toEqual([layout, undefined]);
      } else if (spots.timestamp) {
        seen.timestampMoved++;
        expect([layout, inside(ts, room), placed.some((o) => overlap(ts, o))]).toEqual([layout, true, false]);
        expect([layout, distance(ts, timestamp) <= nearestClear(timestamp, placed)]).toEqual([layout, true]);
      }
      // Otherwise no spot was found clear of all of them, and it stays.
    }
    // How many layouts took each path, so the test can't pass by never
    // reaching one.
    expect(Object.values(seen).every((count) => count >= 10) ? 'every path taken' : seen).toBe('every path taken');
  });
});

// The boxes the browser reports are on screen; the legends are moved in the
// panel's CSS pixels. measureLegends converts one to the other by the panel's
// own scale on screen: its box over its layout size.
describe('measureLegends works in the panel CSS pixels', () => {
  const onScreen = (el: HTMLElement, box: Box) => {
    el.getBoundingClientRect = () =>
      ({ ...box, x: box.left, y: box.top, right: box.left + box.width, bottom: box.top + box.height }) as DOMRect;
  };
  const laidOut = (el: HTMLElement, width: number, height: number) => {
    Object.defineProperty(el, 'offsetWidth', { value: width, configurable: true });
    Object.defineProperty(el, 'offsetHeight', { value: height, configurable: true });
  };
  // A 130 x 270 color scale saved at 95 % / 10 %: past the right edge.
  const settings = { scale: { position: { x: 95, y: 10 } } } as unknown as WeathermapSettings;
  const panelWith = (panelBox: Box, scale: number) => {
    const panel = document.createElement('div');
    onScreen(panel, panelBox);
    const legend = document.createElement('div');
    legend.dataset.testid = 'color-scale';
    onScreen(legend, { left: 0, top: 0, width: 130 * scale, height: 270 * scale });
    panel.append(legend);
    return panel;
  };

  test('under an ancestor scaled to 0.8, the spot is in CSS pixels', () => {
    const panel = panelWith({ left: 10, top: 20, width: 800, height: 600 }, 0.8);
    laidOut(panel, 1000, 750);
    expect(measureLegends(panel, settings, {}, GAP)).toEqual({ colorScale: { left: 1000 - 130 } });
  });

  test('a box more than a pixel off its layout size is scaled, however slightly', () => {
    // 801.5 on screen for 800 laid out: a scale of 1.001875.
    const scale = 801.5 / 800;
    const panel = panelWith({ left: 10, top: 20, width: 801.5, height: 600 * scale }, scale);
    laidOut(panel, 800, 600);
    const spot = measureLegends(panel, settings, {}, GAP).colorScale!;
    expect(spot.left).toBeCloseTo(800 - 130, 9);
  });

  test('a box within the rounding of the layout size is not scaled', () => {
    const panel = panelWith({ left: 10, top: 20, width: 800.4, height: 600 }, 1);
    laidOut(panel, 800, 600);
    expect(measureLegends(panel, settings, {}, GAP)).toEqual({ colorScale: { left: 800.4 - 130 } });
  });

  test('with no layout size (offsetWidth 0) the panel is taken as not scaled', () => {
    const panel = panelWith({ left: 10, top: 20, width: 800, height: 600 }, 1);
    laidOut(panel, 0, 0);
    expect(measureLegends(panel, settings, {}, GAP)).toEqual({ colorScale: { left: 800 - 130 } });
  });
});

// The overlays along the bottom keep off each other (#544): the animation
// legend moves off a legend placed low, the stack of profile blocks or the
// query error notice too, and the timestamp moves, as a last resort, off a
// legend that had no room to move off it.
describe('placeLegends: the overlays along the bottom keep off each other (#544)', () => {
  const room = { width: 600, height: 400 };
  const timestamp = { left: 477, top: 379, width: 113, height: 16 };
  const at = (b: Box, s?: { x: number; y: number }): Box => (s ? { ...b, left: b.left + s.x, top: b.top + s.y } : b);

  test('a color scale placed low on the left: the animation legend moves right, along the bottom', () => {
    // Beside it is nearer than above it.
    const colorScale = { left: 10, top: 200, width: 100, height: 200 };
    const animationLegend = { left: 6, top: 350, width: 200, height: 44 };
    const spots = placeLegends(room, { colorScale, animationLegend, timestamp }, GAP);
    expect(spots.animationLegend).toEqual({ x: 110 + GAP - 6, y: 0 });
    expect(spots.timestamp).toBeUndefined();
  });

  test('a status legend over it, with no room beside: it goes up above the status legend', () => {
    const statusLegend = { left: 100, top: 330, width: 120, height: 60 };
    const animationLegend = { left: 6, top: 350, width: 470, height: 44 };
    const spots = placeLegends(room, { statusLegend, animationLegend, timestamp }, GAP);
    expect(spots.statusLegend).toBeUndefined();
    expect(spots.animationLegend).toEqual({ x: 0, y: 330 - GAP - 44 - 350 });
  });

  test('the stack of profile blocks counts as the color scale does', () => {
    const scaleStack = { left: 0, top: 200, width: 150, height: 200 };
    const animationLegend = { left: 6, top: 350, width: 200, height: 44 };
    const spots = placeLegends(room, { animationLegend, timestamp }, GAP, scaleStack);
    expect(spots.animationLegend).toEqual({ x: 150 + GAP - 6, y: 0 });
  });

  test('it never moves onto the query error notice', () => {
    // A short panel: above the timestamp is the notice, and there is no
    // other spot clear of the timestamp.
    const short = { width: 600, height: 120 };
    const notice = { left: 150, top: 8, width: 300, height: 60 };
    const ts = { left: 477, top: 99, width: 113, height: 16 };
    const animationLegend = { left: 6, top: 70, width: 560, height: 44 };
    const spots = placeLegends(short, { animationLegend, timestamp: ts, notice }, GAP);
    const placed = at(animationLegend, spots.animationLegend);
    expect(overlap(placed, notice)).toBe(false);
    // Without the notice it would have gone up onto that spot.
    const without = placeLegends(short, { animationLegend, timestamp: ts }, GAP);
    expect(overlap(at(animationLegend, without.animationLegend), notice)).toBe(true);
  });

  test('the notice over the animation legend moves it clear', () => {
    // A short panel, the notice reaching down into the legend.
    const short = { width: 700, height: 220 };
    const notice = { left: 150, top: 8, width: 300, height: 170 };
    const animationLegend = { left: 6, top: 174, width: 200, height: 44 };
    const spots = placeLegends(short, { animationLegend, notice }, GAP);
    expect(spots.animationLegend).toEqual({ x: 450 + GAP - 6, y: 0 });
  });

  // The color scale fills most of the room's right side, top to bottom: too
  // tall to go above the timestamp, too wide to go left of it.
  const tall = { width: 300, height: 200 };
  const wideScale = { left: 90, top: 10, width: 200, height: 190 };
  const ts = { left: 200, top: 180, width: 80, height: 15 };

  test('a color scale with no room to move off the timestamp: the timestamp moves off it, along the bottom', () => {
    const spots = placeLegends(tall, { colorScale: wideScale, timestamp: ts }, GAP);
    expect(spots.colorScale).toBeUndefined();
    expect(spots.timestamp).toEqual({ x: 90 - GAP - 80 - 200, y: 0 });
  });

  test('control: the timestamp never moves onto the notice, and stays when there is no free spot', () => {
    // The notice takes the room left of the color scale.
    const notice = { left: 0, top: 0, width: 90, height: 200 };
    expect(placeLegends(tall, { colorScale: wideScale, timestamp: ts, notice }, GAP).timestamp).toBeUndefined();
  });

  test('control: touching is not covering, so nothing moves', () => {
    const colorScale = { left: 10, top: 250, width: 100, height: 100 };
    const animationLegend = { left: 6, top: 350, width: 200, height: 44 };
    expect(placeLegends(room, { colorScale, animationLegend, timestamp }, GAP)).toEqual({ colorScale: undefined });
  });
});
