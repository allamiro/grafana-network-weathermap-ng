import { Box, coversTurn, measureLegends, placeLegends } from './legendPlacement';
import { coversContent, MapContent } from './legendContent';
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

// The legends keep clear of what the map draws (#557): placed as above, a
// legend that covers a node, a link, a value pill or a label moves the least
// distance clear of it, and never onto an overlay it was clear of. One that
// covers none of them is placed exactly as without the content.
describe('placeLegends: the legends keep clear of the map content (#557)', () => {
  const room = { width: 800, height: 600 };
  const content = (boxes: Box[], lines: MapContent['lines'] = []): MapContent => ({ boxes, lines });
  const shifted = (home: Box, shift?: { x: number; y: number }): Box =>
    shift ? { ...home, left: home.left + shift.x, top: home.top + shift.y } : home;
  const gapBetween = (a: Box, b: Box) =>
    Math.max(a.left - b.left - b.width, b.left - a.left - a.width, a.top - b.top - b.height, b.top - a.top - a.height);

  // x 100 to 230, y 100 to 370.
  const colorScale = { left: 100, top: 100, width: 130, height: 270 };
  const statusLegend = { left: 600, top: 16, width: 140, height: 60 };
  // x 8 to 478, y 544 to 594.
  const animationLegend = { left: 8, top: 544, width: 470, height: 50 };
  const timestamp = { left: 677, top: 579, width: 113, height: 16 };

  test('legends that cover none of it are placed exactly as without it: no spot at all', () => {
    const map = content(
      [
        { left: 300, top: 300, width: 80, height: 24 },
        { left: 500, top: 400, width: 80, height: 24 },
        // Touching the color scale's right side.
        { left: 230, top: 150, width: 40, height: 20 },
      ],
      [{ x1: 340, y1: 312, x2: 540, y2: 412, half: 2 }]
    );
    const legends = { colorScale, statusLegend, animationLegend, timestamp };
    expect(placeLegends(room, legends, GAP, undefined, map)).toEqual(placeLegends(room, legends, GAP));
    expect(placeLegends(room, legends, GAP, undefined, map)).toEqual({
      colorScale: undefined,
      statusLegend: undefined,
    });
  });

  // The notice is centred at the top and drawn above the legends: a legend
  // moved off the content must not end up under it.
  describe('a legend moved off the content never moves under the data notice it was clear of', () => {
    const narrow = { width: 800, height: 500 };
    // x 300 to 430, y 80 to 180: over a node at its bottom edge. Up 44 px
    // is the nearest way off, and under the notice (y 8 to 68).
    const legend = { left: 300, top: 80, width: 130, height: 100 };
    const node = { left: 300, top: 140, width: 130, height: 40 };
    const notice = { left: 250, top: 8, width: 300, height: 60 };
    const overlap = (a: Box, b: Box) => gapBetween(a, b) < 0;

    (['colorScale', 'statusLegend'] as const).forEach((which) => {
      test(`${which}: where the notice is centred, and where it shows`, () => {
        const map = content([node]);
        // Without a notice it goes straight up.
        const free = placeLegends(narrow, { [which]: legend }, GAP, undefined, map);
        expect(free[which]).toEqual({ top: 140 - GAP - 100 });
        expect(overlap({ ...legend, ...free[which] }, notice)).toBe(true);
        [{ noticeHome: notice }, { notice }].forEach((shown) => {
          const spots = placeLegends(narrow, { [which]: legend, ...shown }, GAP, undefined, map);
          const placed = { ...legend, ...spots[which] };
          expect(spots[which]).toBeDefined();
          expect(gapBetween(placed, notice)).toBeGreaterThanOrEqual(GAP);
          expect(gapBetween(placed, node)).toBeGreaterThanOrEqual(GAP);
        });
      });
    });

    test('a legend saved under the notice is not moved for the notice alone, as before', () => {
      const under = { left: 300, top: 20, width: 130, height: 100 };
      const legends = { colorScale: under, noticeHome: notice };
      expect(
        placeLegends(narrow, legends, GAP, undefined, content([{ left: 600, top: 300, width: 80, height: 24 }]))
      ).toEqual({
        colorScale: undefined,
      });
    });
  });

  test('a legend the other rules move, which then covers none of it, is placed as before', () => {
    // Saved past the right edge: moved in, as without the content.
    const saved = { ...colorScale, left: 740 };
    const map = content([{ left: 300, top: 300, width: 80, height: 24 }]);
    expect(placeLegends(room, { colorScale: saved }, GAP, undefined, map)).toEqual({ colorScale: { left: 670 } });
  });

  test('the color scale over a node moves the least off it: one side, by the gap', () => {
    // 20 px of a node under its right side: left by 20 + the gap.
    const node = { left: 210, top: 200, width: 80, height: 24 };
    expect(placeLegends(room, { colorScale }, GAP, undefined, content([node]))).toEqual({
      colorScale: { left: 210 - GAP - 130 },
    });
    // 20 px of one under its bottom: up.
    const low = { left: 120, top: 350, width: 80, height: 24 };
    expect(placeLegends(room, { colorScale }, GAP, undefined, content([low]))).toEqual({
      colorScale: { top: 350 - GAP - 270 },
    });
  });

  test('a color scale with unpainted padding moves only for content under what it paints, then clears it with its whole box', () => {
    // A node 6 px into its right side: inside 10 px of padding, under nothing
    // it paints. It hides none of the node, and stays.
    const inPadding = content([{ left: 224, top: 200, width: 60, height: 20 }]);
    expect(placeLegends(room, { colorScale, colorScalePadding: 10 }, GAP, undefined, inPadding)).toEqual({});
    // With no padding given (a background color paints it all), it moves.
    expect(placeLegends(room, { colorScale }, GAP, undefined, inPadding).colorScale).toEqual({
      left: 224 - GAP - 130,
    });
    expect(placeLegends(room, { colorScale, colorScalePadding: 0 }, GAP, undefined, inPadding).colorScale).toEqual({
      left: 224 - GAP - 130,
    });
    // 7 px in: under the padding still, but 3 px from what it paints, less
    // than the gap, so wedged against it (#722). It moves, as below.
    const wedged = content([{ left: 223, top: 200, width: 60, height: 20 }]);
    expect(placeLegends(room, { colorScale, colorScalePadding: 10 }, GAP, undefined, wedged).colorScale).toEqual({
      left: 223 - GAP - 130,
    });
    // A link's line, a pill or a label alike: a level line 2 px under its top
    // edge's ink-and-gap line.
    const lineAbove = content([], [{ x1: 0, y1: 100 + 10 - GAP - 1, x2: 800, y2: 100 + 10 - GAP - 1, half: 3 }]);
    expect(placeLegends(room, { colorScale, colorScalePadding: 10 }, GAP, undefined, lineAbove).colorScale).toEqual({
      top: 100 + 10 - GAP - 1 + 3 + GAP,
    });
    // 12 px in: 2 px under what it paints. It moves until its whole box,
    // padding and all, is the gap from the node.
    const underInk = content([{ left: 218, top: 200, width: 60, height: 20 }]);
    expect(placeLegends(room, { colorScale, colorScalePadding: 10 }, GAP, undefined, underInk).colorScale).toEqual({
      left: 218 - GAP - 130,
    });
    // The other legends have a background: all of their box counts.
    const underStatus = content([{ left: 734, top: 30, width: 40, height: 20 }]);
    expect(
      placeLegends(room, { statusLegend, colorScalePadding: 10 }, GAP, undefined, underStatus).statusLegend
    ).toBeDefined();
  });

  test('a link, a value pill and a label are content alike', () => {
    // A level link, 6 px wide, through the legend 50 px from its top: no
    // room above it, so below it, the gap from its edge.
    const link = { x1: 0, y1: 150, x2: 800, y2: 150, half: 3 };
    expect(placeLegends(room, { colorScale }, GAP, undefined, content([], [link]))).toEqual({
      colorScale: { top: 153 + GAP },
    });
    // A pill, 10 px under its right side: left of it.
    const pill = { left: 220, top: 136, width: 50, height: 28 };
    expect(placeLegends(room, { colorScale }, GAP, undefined, content([pill]))).toEqual({
      colorScale: { left: 220 - GAP - 130 },
    });
    // Both: off both, which is nearer than below the pill.
    expect(placeLegends(room, { colorScale }, GAP, undefined, content([pill], [link]))).toEqual({
      colorScale: { left: 220 - GAP - 130, top: 153 + GAP },
    });
  });

  test('a legend moved into the room and onto a node moves on from there', () => {
    // Saved past the bottom-right corner: moved in to (670, 330), where a
    // node is under its left side. Left of the node, from there.
    const saved = { ...colorScale, left: 780, top: 500 };
    const node = { left: 660, top: 340, width: 20, height: 20 };
    expect(placeLegends(room, { colorScale: saved }, GAP)).toEqual({ colorScale: { left: 670, top: 330 } });
    expect(placeLegends(room, { colorScale: saved }, GAP, undefined, content([node]))).toEqual({
      colorScale: { left: 660 - GAP - 130, top: 330 },
    });
  });

  test('it never moves onto the timestamp it was clear of', () => {
    // Low on the right, 7 px left of the timestamp's text, a node under its
    // left side. Right of the node is 24 px, onto the timestamp: so right
    // and up, to end the gap above the timestamp's text.
    const low = { left: 540, top: 320, width: 130, height: 270 };
    const node = { left: 520, top: 400, width: 40, height: 20 };
    expect(placeLegends(room, { colorScale: low }, GAP, undefined, content([node]))).toEqual({
      colorScale: { left: 560 + GAP },
    });
    const spots = placeLegends(room, { colorScale: low, timestamp }, GAP, undefined, content([node]));
    expect(spots.colorScale).toEqual({ left: 560 + GAP, top: 579 - GAP - 270 });
    expect(spots.timestamp).toBeUndefined();
  });

  test('the status legend moves off a node, and keeps clear of the color scale where that was placed', () => {
    // Right of the color scale, a node under its right side. Left of the
    // node is 24 px, onto the color scale: below the node, 34 px.
    const scale = { left: 16, top: 16, width: 130, height: 270 };
    const status = { left: 160, top: 100, width: 140, height: 60 };
    const node = { left: 280, top: 110, width: 60, height: 20 };
    expect(placeLegends(room, { statusLegend: status }, GAP, undefined, content([node])).statusLegend).toEqual({
      left: 280 - GAP - 140,
    });
    const spots = placeLegends(room, { colorScale: scale, statusLegend: status }, GAP, undefined, content([node]));
    expect(spots).toEqual({ colorScale: undefined, statusLegend: { top: 130 + GAP } });
    // The color scale itself moved off a node: the status legend keeps
    // clear of where it went, not of where it was saved.
    const under = { left: 0, top: 200, width: 60, height: 20 };
    const both = placeLegends(room, { colorScale: scale, statusLegend: status }, GAP, undefined, content([under]));
    expect(both.colorScale).toEqual({ left: 60 + GAP });
    const scaleAt = { ...scale, ...both.colorScale };
    const statusAt = { ...status, ...both.statusLegend };
    expect(both.statusLegend).toEqual({ left: scaleAt.left + 130 + GAP });
    expect(gapBetween(statusAt, scaleAt)).toBeGreaterThanOrEqual(GAP);
  });

  test('the status legend keeps clear of the stack of profile blocks too, and the stack is not moved', () => {
    const stack = { left: 16, top: 16, width: 130, height: 270 };
    const status = { left: 160, top: 100, width: 140, height: 60 };
    // Under the stack and the status legend both.
    const node = { left: 100, top: 110, width: 240, height: 20 };
    expect(placeLegends(room, { statusLegend: status }, GAP, stack, content([node]))).toEqual({
      statusLegend: { top: 130 + GAP },
    });
  });

  test('the animation legend moves off a node, by a shift, and keeps clear of the other overlays', () => {
    // A node under its top edge: up, to end the gap above the node.
    const node = { left: 200, top: 530, width: 80, height: 24 };
    expect(placeLegends(room, { animationLegend }, GAP, undefined, content([node]))).toEqual({
      animationLegend: { x: 0, y: 530 - GAP - 50 - 544 },
    });
    // A status legend just above it, in the way up: above that too.
    const status = { left: 8, top: 470, width: 140, height: 60 };
    const spots = placeLegends(
      room,
      { animationLegend, statusLegend: status, timestamp },
      GAP,
      undefined,
      content([node])
    );
    expect(spots.statusLegend).toBeUndefined();
    expect(spots.animationLegend).toEqual({ x: 0, y: 470 - GAP - 50 - 544 });
    // And it never moves onto the notice.
    const notice = { left: 0, top: 380, width: 800, height: 60 };
    const withNotice = placeLegends(room, { animationLegend, notice }, GAP, undefined, content([node]));
    expect(gapBetween(shifted(animationLegend, withNotice.animationLegend), notice)).toBeGreaterThanOrEqual(GAP);
    expect(withNotice.animationLegend).toEqual({ x: 0, y: 530 - GAP - 50 - 544 });
  });

  test('an animation legend moved off the timestamp and onto a node moves on from there', () => {
    // On a narrow room it runs under the timestamp and moves up off it
    // (#711), to y 329: onto a node. Up again, above the node.
    const narrow = { width: 600, height: 400 };
    const ts = { left: 477, top: 379, width: 113, height: 16 };
    const home = { left: 6, top: 350, width: 480, height: 44 };
    expect(placeLegends(narrow, { animationLegend: home, timestamp: ts }, GAP)).toEqual({
      animationLegend: { x: 0, y: 379 - GAP - 44 - 350 },
    });
    const node = { left: 100, top: 320, width: 80, height: 24 };
    expect(placeLegends(narrow, { animationLegend: home, timestamp: ts }, GAP, undefined, content([node]))).toEqual({
      animationLegend: { x: 0, y: 320 - GAP - 44 - 350 },
    });
  });

  test('with no clear spot a legend stays where the other rules put it', () => {
    // A node every 60 px: nowhere for a 130 x 270 legend.
    const grid: Box[] = [];
    for (let x = 10; x < 800; x += 60) {
      for (let y = 10; y < 600; y += 60) {
        grid.push({ left: x, top: y, width: 20, height: 10 });
      }
    }
    const legends = { colorScale, statusLegend: { ...statusLegend, width: 200, height: 200 }, timestamp };
    expect(placeLegends(room, legends, GAP, undefined, content(grid))).toEqual(placeLegends(room, legends, GAP));
    // Saved off the panel: still moved in.
    expect(placeLegends(room, { colorScale: { ...colorScale, left: 780 } }, GAP, undefined, content(grid))).toEqual({
      colorScale: { left: 670 },
    });
  });

  test('the room ends above the timeline bar: a legend never moves under it', () => {
    // The room is the panel above the bar. A node under the legend's top,
    // 24 px to go down, but only 20 px of room: so right of the node, 34 px.
    const above = { width: 800, height: 400 };
    const low = { left: 100, top: 110, width: 130, height: 270 };
    const node = { left: 60, top: 100, width: 70, height: 30 };
    const spots = placeLegends(above, { colorScale: low }, GAP, undefined, content([node]));
    expect(spots.colorScale).toEqual({ left: 130 + GAP });
    // Control: a taller room, and it goes down.
    expect(placeLegends({ width: 800, height: 410 }, { colorScale: low }, GAP, undefined, content([node]))).toEqual({
      colorScale: { top: 130 + GAP },
    });
  });

  // The rules, on random layouts: each legend where the rules above put it
  // if it covers no content there; else inside the room, off the content,
  // and off every overlay it was clear of, or left where it was.
  test('on 300 random layouts: placed as before when clear, else clear of the content and of what it was clear of', () => {
    const next = random(557);
    const int = (max: number) => Math.floor(next() * max);
    const seen = { scaleStayed: 0, scaleMoved: 0, scaleNowhere: 0, statusMoved: 0, animationMoved: 0 };
    const overlap = (a: Box, b: Box) => gapBetween(a, b) < -0.5;
    for (let i = 0; i < 300; i++) {
      const size = { width: 200 + int(300), height: 160 + int(200) };
      const legends = {
        colorScale: { left: int(size.width), top: int(size.height), width: 20 + int(60), height: 30 + int(90) },
        statusLegend: { left: int(size.width), top: int(size.height), width: 30 + int(60), height: 20 + int(30) },
        animationLegend: { left: 4, top: size.height - 34, width: 60 + int(120), height: 30 },
        timestamp: { left: size.width - 70, top: size.height - 16, width: 60, height: 12 },
      };
      // Every fifth layout is a crowded map, with no room for some legends.
      const map: MapContent = {
        boxes: Array.from({ length: i % 5 === 0 ? 60 : 2 + int(8) }, () => ({
          left: int(size.width - 20),
          top: int(size.height - 20),
          width: 10 + int(50),
          height: 8 + int(20),
        })),
        lines: Array.from({ length: int(4) }, () => ({
          x1: int(size.width),
          y1: int(size.height),
          x2: int(size.width),
          y2: int(size.height),
          half: 1 + int(3),
        })),
      };
      const layout = JSON.stringify({ i, size, legends, map });
      const spots = placeLegends(size, legends, GAP, undefined, map);
      const scaleAt = placedAt(legends.colorScale, spots.colorScale);
      const statusAt = placedAt(legends.statusLegend, spots.statusLegend);
      const animationAt = shifted(legends.animationLegend, spots.animationLegend);

      // The color scale: from where the rules without content put it.
      const scaleBase = placedAt(legends.colorScale, placeLegends(size, legends, GAP).colorScale);
      // The others: from where those rules put them round the color scale
      // as it is placed now.
      const round = placeLegends(size, { ...legends, colorScale: scaleAt }, GAP);
      const statusBase = placedAt(legends.statusLegend, round.statusLegend);
      const check = (name: string, base: Box, at: Box, others: Box[]) => {
        if (!fits(base, size) || !coversContent(base, map)) {
          expect([layout, name, at]).toEqual([layout, name, base]);
          return 'stayed';
        }
        if (at.left === base.left && at.top === base.top) {
          return 'nowhere';
        }
        expect([layout, name, inside(at, size)]).toEqual([layout, name, true]);
        expect([layout, name, coversContent(at, map)]).toEqual([layout, name, false]);
        others
          .filter((other) => !overlap(base, other))
          .forEach((other) => expect([layout, name, overlap(at, other)]).toEqual([layout, name, false]));
        return 'moved';
      };
      const scale = check('colorScale', scaleBase, scaleAt, [legends.timestamp]);
      seen.scaleStayed += scale === 'stayed' ? 1 : 0;
      seen.scaleMoved += scale === 'moved' ? 1 : 0;
      seen.scaleNowhere += scale === 'nowhere' ? 1 : 0;
      seen.statusMoved += check('statusLegend', statusBase, statusAt, [scaleAt, legends.timestamp]) === 'moved' ? 1 : 0;
      // The animation legend: from where the rules put it round the other
      // two as they are placed now.
      const last = placeLegends(size, { ...legends, colorScale: scaleAt, statusLegend: statusAt }, GAP);
      if (last.colorScale === undefined && last.statusLegend === undefined) {
        const animationBase = shifted(legends.animationLegend, last.animationLegend);
        seen.animationMoved +=
          check('animationLegend', animationBase, animationAt, [scaleAt, statusAt, legends.timestamp]) === 'moved'
            ? 1
            : 0;
      }
    }
    expect(seen.scaleStayed).toBeGreaterThan(40);
    expect(seen.scaleMoved).toBeGreaterThan(100);
    expect(seen.scaleNowhere).toBeGreaterThan(30);
    expect(seen.statusMoved).toBeGreaterThan(40);
    expect(seen.animationMoved).toBeGreaterThan(40);
  });
});

// The corner timestamp keeps clear of what the map draws too (#722). At half
// a dashboard's width the IX peering demo drew it 3.7 px under a node's box,
// where the bottom link runs into the node, and at a third of the width over
// that link and the node's label. Where its text is nearer than the gap to
// the map's nodes, links or value pills, it slides along the bottom edge to
// the nearest spot the gap from them and from the overlays that show, as far
// as the other bottom corner; with no such spot it stays where it is.
describe('placeLegends: the corner timestamp keeps clear of the map content (#722)', () => {
  const room = { width: 800, height: 600 };
  // Its text in the bottom-right corner, inside its 10 x 5 px padding: x 677
  // to 790, y 579 to 595. The other bottom corner: its left at 10.
  const timestamp = { left: 677, top: 579, width: 113, height: 16 };
  const content = (boxes: Box[], lines: MapContent['lines'] = []): MapContent => ({ boxes, lines });
  // A link level along its row, from x1 to the panel's right edge, 2 px wide.
  const alongRow = (x1: number) => content([], [{ x1, y1: 587, x2: 800, y2: 587, half: 1 }]);

  test('control: the gap from all of the content, it stays where it is, with no shift', () => {
    // A node box ending the gap above its text, a link the gap from its left
    // side, a pill the gap below it (off the room).
    const map = content(
      [
        { left: 680, top: 579 - GAP - 24, width: 80, height: 24 },
        { left: 700, top: 595 + GAP, width: 40, height: 14 },
      ],
      [{ x1: 677 - GAP - 2, y1: 400, x2: 677 - GAP - 2, y2: 600, half: 2 }]
    );
    expect(placeLegends(room, { timestamp }, GAP, undefined, map)).toEqual({});
    expect(placeLegends(room, { timestamp }, GAP)).toEqual({});
  });

  test('a link under the corner: it slides left along the bottom, to the gap past the end of the line', () => {
    const shift = placeLegends(room, { timestamp }, GAP, undefined, alongRow(600)).timestamp!;
    expect(shift.y).toBe(0);
    expect(shift.x).toBeCloseTo(600 - 1 - GAP - 113 - 677, 4);
  });

  test('a node box nearer than the gap above its text, though over none of it, moves it; the gap away, it stays', () => {
    // 3.7 px above its text, as on IX peering: x 700 to 760.
    const node = { left: 700, top: 579 - 3.7 - 24, width: 60, height: 24 };
    expect(placeLegends(room, { timestamp }, GAP, undefined, content([node])).timestamp).toEqual({
      x: 700 - GAP - 113 - 677,
      y: 0,
    });
    const apart = { ...node, top: 579 - GAP - 24 };
    expect(placeLegends(room, { timestamp }, GAP, undefined, content([apart])).timestamp).toBeUndefined();
  });

  // Its padding round its text, 10 px either side and 5 px above and below
  // (theme.spacing(0.625, 1.25)), as the panel measures it.
  const timestampPadding = { left: 10, top: 5, right: 10, bottom: 5 };

  test('its padding counts: a node 5.8 px above its text, as on IX peering at half width, is in the gap above it', () => {
    const node = { left: 700, top: 579 - 5.8 - 24, width: 60, height: 24 };
    expect(placeLegends(room, { timestamp, timestampPadding }, GAP, undefined, content([node])).timestamp).toEqual({
      x: 700 - GAP - 10 - 113 - 677,
      y: 0,
    });
    // Its text alone is more than the gap from the node.
    expect(placeLegends(room, { timestamp }, GAP, undefined, content([node])).timestamp).toBeUndefined();
    // The gap above its padding, it stays.
    const apart = { ...node, top: 579 - 5 - GAP - 24 };
    expect(
      placeLegends(room, { timestamp, timestampPadding }, GAP, undefined, content([apart])).timestamp
    ).toBeUndefined();
  });

  // Its text a few pixels from a legend's on the same line reads as one
  // line with it ("06:36:00 0%"): moved, its padding keeps the gap from the
  // overlays too, as it does from the map.
  test('moved, the overlays keep the gap from its padding too: beside a legend on its row, its text is its padding and the gap from it', () => {
    // The status legend low in the middle, x 340 to 460. Past the link (from
    // x 600) its text would be at 472, 12 px right of the legend, its padding
    // 2 px from it: so left of the legend, its padding the gap from it.
    const statusLegend = { left: 340, top: 560, width: 120, height: 30 };
    const spots = placeLegends(room, { statusLegend, timestamp, timestampPadding }, GAP, undefined, alongRow(600));
    expect(spots.statusLegend).toBeUndefined();
    expect(spots.timestamp).toEqual({ x: 340 - GAP - 10 - 113 - 677, y: 0 });
    const text = { ...timestamp, left: 677 + spots.timestamp!.x };
    expect(statusLegend.left - (text.left + text.width)).toBeGreaterThanOrEqual(10 + GAP);
    // Control: where nothing moves it, a legend may sit the gap from its
    // text, as in its corner before (#544).
    const beside = { left: 677 - GAP - 120, top: 560, width: 120, height: 30 };
    const corner = placeLegends(
      room,
      { statusLegend: beside, timestamp, timestampPadding },
      GAP,
      undefined,
      content([])
    );
    expect(corner.timestamp).toBeUndefined();
    expect(corner.statusLegend).toBeUndefined();
  });

  test('a diagonal link: the gap from its edge, square to the line', () => {
    // Down and right through its text at 45 degrees, from (600, 480): the
    // line x - y = 120, crossing its top at x 699.
    const map = content([], [{ x1: 600, y1: 480, x2: 740, y2: 620, half: 1 }]);
    const shift = placeLegends(room, { timestamp }, GAP, undefined, map).timestamp!;
    expect(shift.y).toBe(0);
    // Left of the line, its top-right corner (left + 113, 579) is its half
    // width and the gap from it, square to it: 5 px, not 5 px across.
    const corner = { x: 677 + shift.x + 113, y: 579 };
    expect((corner.y - corner.x + 120) / Math.SQRT2).toBeCloseTo(1 + GAP, 4);
    expect(corner.x).toBeCloseTo(699 - (1 + GAP) * Math.SQRT2, 4);
  });

  test('as far as the other bottom corner, and never past it: with no room there, to the top edge', () => {
    expect(placeLegends(room, { timestamp }, GAP, undefined, alongRow(128)).timestamp!.x).toBeCloseTo(10 - 677, 4);
    // A pixel further left there is no room along the bottom: the top-right
    // corner, as far in from the top as it was from the bottom.
    expect(placeLegends(room, { timestamp }, GAP, undefined, alongRow(127)).timestamp).toEqual({
      x: 0,
      y: 600 - 579 - 16 - 579,
    });
  });

  test('never onto a legend that shows: past it too, to the nearest spot clear of both', () => {
    // The status legend low in the middle, x 400 to 500, y 560 to 590. Just
    // past the link, at 482, the timestamp would cover it.
    const statusLegend = { left: 400, top: 560, width: 100, height: 30 };
    const spots = placeLegends(room, { statusLegend, timestamp }, GAP, undefined, alongRow(600));
    expect(spots.statusLegend).toBeUndefined();
    expect(spots.timestamp).toEqual({ x: 400 - GAP - 113 - 677, y: 0 });
  });

  // As on the IX peering demo in a third of the width: the legend collapsed
  // behind its button, docked in the bottom-left corner, the one spot clear
  // of the map. A timestamp moved there pushed the button over two links.
  describe('never onto the legend button, which docks where it did', () => {
    const small = { width: 300, height: 200 };
    const stamp = { left: 177, top: 179, width: 113, height: 16 };
    const BUTTON = { width: 62, height: 24 };
    // Too tall for the corner clear of the nodes: it is collapsed.
    const statusLegend = { left: 10, top: 10, width: 120, height: 80 };
    // A 30 x 16 node every 40 px across and 30 px down, none in the
    // bottom-left corner up to `clearTo` across, 60 px tall.
    const grid = (clearTo: number): MapContent => {
      const nodes: Box[] = [];
      for (let top = 2; top + 16 <= small.height; top += 30) {
        for (let left = 2; left + 30 <= small.width; left += 40) {
          if (left >= clearTo || top + 16 <= 140) {
            nodes.push({ left, top, width: 30, height: 16 });
          }
        }
      }
      return { boxes: nodes, lines: [], nodes };
    };
    const place = (map: MapContent, withStamp = true) =>
      placeLegends(
        small,
        { statusLegend, legendButton: BUTTON, ...(withStamp ? { timestamp: stamp, timestampPadding } : {}) },
        GAP,
        undefined,
        map
      );

    test('with room only under the button along the bottom, and none along the top, the timestamp stays where it is and the button where it was', () => {
      // The corner clear to x 160: the timestamp's text fits there from its
      // inset, 10, to 35, all of it on the button.
      const map = grid(160);
      const spots = place(map);
      expect(spots.collapsed).toEqual({ statusLegend: true });
      expect(spots.legendButton).toEqual({ left: GAP, top: 200 - GAP - BUTTON.height });
      expect(spots.legendButton).toEqual(place(map, false).legendButton);
      expect(spots.timestamp).toBeUndefined();
    });

    test('with no room along the bottom, along the top, clear of the button docked there', () => {
      // A wider panel, with nodes everywhere but a 30 px band along the top,
      // the legend too tall for it: its button docks in the band, where the
      // legend was saved, under the timestamp's top-right corner.
      const wide = { width: 400, height: 200 };
      const stamp400 = { ...stamp, left: 277 };
      const nodes: Box[] = [];
      for (let top = 32; top + 16 <= wide.height; top += 30) {
        for (let left = 2; left + 30 <= wide.width; left += 40) {
          nodes.push({ left, top, width: 30, height: 16 });
        }
      }
      const map: MapContent = { boxes: nodes, lines: [], nodes };
      const saved = { ...statusLegend, left: 280 };
      const at = (withStamp: boolean) =>
        placeLegends(
          wide,
          {
            statusLegend: saved,
            legendButton: BUTTON,
            ...(withStamp ? { timestamp: stamp400, timestampPadding } : {}),
          },
          GAP,
          undefined,
          map
        );
      const spots = at(true);
      expect(spots.collapsed).toEqual({ statusLegend: true });
      expect(spots.legendButton).toEqual(at(false).legendButton);
      // Docked in the top-right corner, x 334 to 396: the timestamp's own
      // spot along the top is under it, so left of it, its padding the gap
      // from it, as far in from the top as it is from the bottom.
      expect(spots.legendButton).toEqual({ left: 400 - GAP - BUTTON.width, top: GAP });
      expect(spots.timestamp).toEqual({ x: 334 - GAP - 10 - 113 - 277, y: 200 - 179 - 16 - 179 });
    });

    test('with room beside it, the gap past the button', () => {
      // The corner clear to x 240: the timestamp's text from the gap past the
      // button, 70, to 115 (its padding and the gap short of the node at 242).
      const map = grid(240);
      const spots = place(map);
      expect(spots.legendButton).toEqual({ left: GAP, top: 200 - GAP - BUTTON.height });
      expect(spots.legendButton).toEqual(place(map, false).legendButton);
      expect(spots.timestamp!.y).toBe(0);
      expect(spots.timestamp!.x).toBeCloseTo(242 - GAP - 10 - 113 - 177, 4);
    });
  });

  // As SD-WAN at a third of the width, and IX peering with its legend
  // collapsed: no spot along the bottom is clear of the map.
  describe('with no spot clear along the bottom, the top edge, nearest its top-right corner', () => {
    // As far in from the top as it is from the bottom: its text at y 5 to 21.
    const TOP = 600 - 579 - 16;
    const up = (x: number) => ({ x, y: TOP - 579 });
    // A link across the whole bottom row, and one along the top row from x1.
    const bottomRow = alongRow(0).lines[0];
    const alongTop = (x1: number) => ({ x1, y1: TOP + 8, x2: 800, y2: TOP + 8, half: 1 });
    const map = (...lines: MapContent['lines']) => content([], [bottomRow, ...lines]);

    test('the top-right corner, where that is clear', () => {
      expect(placeLegends(room, { timestamp, timestampPadding }, GAP, undefined, map()).timestamp).toEqual(up(0));
    });

    test('else the nearest spot along the top to that corner, its box the gap from the map', () => {
      const shift = placeLegends(room, { timestamp, timestampPadding }, GAP, undefined, map(alongTop(600))).timestamp!;
      expect(shift.y).toBe(TOP - 579);
      expect(shift.x).toBeCloseTo(600 - 1 - GAP - 10 - 113 - 677, 4);
    });

    test('clear of the overlays there too, its padding the gap from them', () => {
      // The status legend in the top-right corner, x 600 to 790.
      const statusLegend = { left: 600, top: 0, width: 190, height: 40 };
      const spots = placeLegends(room, { statusLegend, timestamp, timestampPadding }, GAP, undefined, map());
      expect(spots.statusLegend).toBeUndefined();
      expect(spots.timestamp).toEqual(up(600 - GAP - 10 - 113 - 677));
    });

    test('with no spot clear along the top either, it stays where it is', () => {
      expect(
        placeLegends(room, { timestamp, timestampPadding }, GAP, undefined, map(alongTop(0))).timestamp
      ).toBeUndefined();
    });

    // Nodes along the bottom row but for x 300 to 430: room for the text and
    // the gap each side of it, 121 px, not for its padding as well, 141.
    const nodes = (...boxes: Box[]) => content(boxes, [alongTop(0)]);
    const tight = [
      { left: 0, top: 570, width: 300, height: 30 },
      { left: 430, top: 570, width: 370, height: 30 },
    ];

    test('with none there either, and its text over the map, where its text alone is the gap from it', () => {
      const spots = placeLegends(room, { timestamp, timestampPadding }, GAP, undefined, nodes(...tight));
      expect(spots.timestamp).toEqual({ x: 430 - GAP - 113 - 677, y: 0 });
    });

    test('there too its padding is the gap from the overlays', () => {
      // Two such gaps in the row, x 200 to 330 and 430 to 560, the status
      // legend above the nearer: 7 px over the text there, 2 over its padding.
      const two = [
        { left: 0, top: 570, width: 200, height: 30 },
        { left: 330, top: 570, width: 100, height: 30 },
        { left: 560, top: 570, width: 240, height: 30 },
      ];
      const statusLegend = { left: 450, top: 540, width: 50, height: 32 };
      const place = (legends: { statusLegend?: Box }) =>
        placeLegends(room, { ...legends, timestamp, timestampPadding }, GAP, undefined, nodes(...two));
      expect(place({}).timestamp).toEqual({ x: 560 - GAP - 113 - 677, y: 0 });
      const spots = place({ statusLegend });
      expect(spots.statusLegend).toBeUndefined();
      expect(spots.timestamp).toEqual({ x: 330 - GAP - 113 - 677, y: 0 });
    });

    test('control: near the map but over none of it, it stays', () => {
      // A node 2 px past the end of its text, in its padding.
      const beside = { left: 792, top: 570, width: 8, height: 30 };
      const across = { left: 0, top: 570, width: 670, height: 30 };
      expect(
        placeLegends(room, { timestamp, timestampPadding }, GAP, undefined, nodes(across, beside)).timestamp
      ).toBeUndefined();
    });

    test('control: with room along the bottom, never the top', () => {
      const shift = placeLegends(room, { timestamp, timestampPadding }, GAP, undefined, alongRow(600)).timestamp!;
      expect(shift.y).toBe(0);
    });
  });

  // How far apart two boxes are, as the legends keep the gap: negative
  // where they overlap.
  const gapBetween = (a: Box, b: Box) =>
    Math.max(a.left - b.left - b.width, b.left - a.left - a.width, a.top - b.top - b.height, b.top - a.top - a.height);
  // A line's points every 2000th of the way along it that lie between two
  // heights, left to right: worked out once for each line and row, as the
  // test asks about the same row at every quarter pixel along it.
  const samples = new WeakMap<MapContent['lines'][number], Map<string, number[]>>();
  const samplesBetween = (l: MapContent['lines'][number], y1: number, y2: number) => {
    const rows = samples.get(l) ?? new Map<string, number[]>();
    samples.set(l, rows);
    const key = `${y1},${y2}`;
    let xs = rows.get(key);
    if (!xs) {
      xs = [];
      for (let k = 0; k <= 2000; k++) {
        const t = k / 2000;
        const y = l.y1 + (l.y2 - l.y1) * t;
        if (y >= y1 && y <= y2) {
          xs.push(l.x1 + (l.x2 - l.x1) * t);
        }
      }
      xs.sort((a, b) => a - b);
      rows.set(key, xs);
    }
    return xs;
  };
  // How far a line's centre is from a box: 0 where they meet.
  const lineApart = (l: MapContent['lines'][number], b: Box) => {
    const [x1, y1, x2, y2] = [b.left, b.top, b.left + b.width, b.top + b.height];
    const toPoint = (px: number, py: number) => {
      const dx = l.x2 - l.x1;
      const dy = l.y2 - l.y1;
      const t = Math.max(0, Math.min(1, ((px - l.x1) * dx + (py - l.y1) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(l.x1 + t * dx - px, l.y1 + t * dy - py);
    };
    const toBox = (px: number, py: number) => Math.hypot(Math.max(x1 - px, 0, px - x2), Math.max(y1 - py, 0, py - y2));
    // Crossing one of the box's sides: by sampling finely, against the exact
    // distances below. A sample at the box's heights is in it where the first
    // at or right of its left side is at or left of its right side.
    const xs = samplesBetween(l, y1, y2);
    const first = xs.findIndex((x) => x >= x1);
    const crosses = first >= 0 && xs[first] <= x2;
    return crosses
      ? 0
      : Math.min(
          toBox(l.x1, l.y1),
          toBox(l.x2, l.y2),
          toPoint(x1, y1),
          toPoint(x2, y1),
          toPoint(x1, y2),
          toPoint(x2, y2)
        );
  };

  test('on 300 random layouts: as before where the gap from the content, else the nearest clear spot along its row, else along the top, or where it was', () => {
    const next = random(1812);
    const int = (max: number) => Math.floor(next() * max);
    const seen = { stayed: 0, moved: 0, top: 0, nowhere: 0 };
    for (let i = 0; i < 300; i++) {
      const size = { width: 300 + int(500), height: 200 + int(300) };
      const ts = { left: size.width - 10 - 113, top: size.height - 5 - 16, width: 113, height: 16 };
      // The overlays it keeps clear of: a stack of legend blocks (never
      // moved here) low on the panel, and the notice, low or at the top, or
      // not there.
      const low = (w: number, h: number) => ({
        left: int(size.width - w),
        top: size.height - h - int(60),
        width: w,
        height: h,
      });
      const high = (w: number, h: number) => ({ left: int(size.width - w), top: int(30), width: w, height: h });
      const scaleStack = i % 3 === 0 ? low(40 + int(100), 20 + int(40)) : undefined;
      const notice =
        i % 4 === 1 ? low(60 + int(120), 20 + int(20)) : i % 8 === 4 ? high(60 + int(200), 20 + int(20)) : undefined;
      // Every fourth map crowded along the bottom, every eighth along the top
      // too.
      const crowd = (top: () => number, n: number) =>
        Array.from({ length: n }, () => ({
          left: int(size.width - 20),
          top: top(),
          width: 10 + int(50),
          height: 8 + int(16),
        }));
      const map: MapContent = {
        boxes: [
          ...crowd(() => size.height - 60 + int(60), i % 4 === 0 ? 25 + int(20) : int(5)),
          ...crowd(() => int(40), i % 8 === 0 ? 15 + int(20) : 0),
        ],
        lines: Array.from({ length: int(4) }, () => ({
          x1: int(size.width),
          y1: size.height - 120 + int(140),
          x2: int(size.width),
          y2: size.height - 120 + int(140),
          half: 0.5 + int(3),
        })),
      };
      // Every other one with the padding round its text the panel gives it.
      const pad = i % 2 === 1 ? { left: 10, top: 5, right: 10, bottom: 5 } : undefined;
      const legends = { timestamp: ts, timestampPadding: pad, notice };
      const layout = JSON.stringify({ i, size, scaleStack, notice, pad, map });
      const without = placeLegends(size, legends, GAP, scaleStack);
      const spots = placeLegends(size, legends, GAP, scaleStack, map);
      const shiftedBy = (shift?: { x: number; y: number }) =>
        shift ? { ...ts, left: ts.left + shift.x, top: ts.top + shift.y } : ts;
      const home = shiftedBy(without.timestamp);
      const at = shiftedBy(spots.timestamp);
      const others = [scaleStack, notice].filter((b): b is Box => b !== undefined);
      // Moved, its box, its text and its padding, keeps the gap from the
      // content and from the overlays.
      const padded = (text: Box) => {
        const p = pad ?? { left: 0, top: 0, right: 0, bottom: 0 };
        return {
          left: text.left - p.left,
          top: text.top - p.top,
          width: text.width + p.left + p.right,
          height: text.height + p.top + p.bottom,
        };
      };
      const ofContent = (text: Box) => {
        const b = padded(text);
        return Math.min(...map.boxes.map((o) => gapBetween(b, o)), ...map.lines.map((l) => lineApart(l, b) - l.half));
      };
      const clear = (b: Box) =>
        ofContent(b) >= GAP - 1e-5 && others.every((o) => gapBetween(padded(b), o) >= GAP - 1e-5);
      if (ofContent(home) >= GAP - 1e-5) {
        expect([layout, spots]).toEqual([layout, without]);
        seen.stayed++;
        continue;
      }
      // The nearest clear spot along a row, between the corners, every
      // quarter pixel, to `to`.
      const nearestOn = (row: Box, to: number) => {
        let nearest = Infinity;
        for (let left = 10; left <= ts.left; left += 0.25) {
          if (clear({ ...row, left })) {
            nearest = Math.min(nearest, Math.abs(left - to));
          }
        }
        return nearest;
      };
      const nearest = nearestOn(home, home.left);
      // Along the top, as far in from the top as it is from the bottom.
      const topRow = { ...ts, top: size.height - ts.top - ts.height };
      const nearestTop = nearestOn(topRow, ts.left);
      if (at.left === home.left && at.top === home.top) {
        expect([layout, nearest, nearestTop]).toEqual([layout, Infinity, Infinity]);
        seen.nowhere++;
        continue;
      }
      expect([layout, at.left >= 10 - 1e-9 && at.left <= ts.left + 1e-9]).toEqual([layout, true]);
      expect([layout, clear(at)]).toEqual([layout, true]);
      if (at.top === home.top) {
        expect([layout, Math.abs(at.left - home.left) <= nearest + 1e-9]).toEqual([layout, true]);
        seen.moved++;
      } else {
        // Only with no spot along the bottom.
        expect([layout, nearest, at.top]).toEqual([layout, Infinity, topRow.top]);
        expect([layout, Math.abs(at.left - ts.left) <= nearestTop + 1e-9]).toEqual([layout, true]);
        seen.top++;
      }
    }
    // 121 stay, 84 move along the bottom, 67 go to the top, 28 stay with
    // no spot along either.
    expect(seen.stayed).toBeGreaterThan(60);
    expect(seen.moved).toBeGreaterThan(40);
    expect(seen.top).toBeGreaterThan(30);
    expect(seen.nowhere).toBeGreaterThan(10);
  });
});

describe('measureLegends asks for the map content only when a legend is there to keep clear of it (#557)', () => {
  const onScreen = (el: HTMLElement, box: Box) => {
    el.getBoundingClientRect = () =>
      ({ ...box, x: box.left, y: box.top, right: box.left + box.width, bottom: box.top + box.height }) as DOMRect;
  };
  const settings = { scale: { position: { x: 12.5, y: 20 } } } as unknown as WeathermapSettings;
  // An 800 x 500 panel at (10, 20) on the page, and a 130 x 270 color scale
  // saved at 12.5 % / 20 %: at (100, 100) in the panel.
  const panelWith = (testId?: string) => {
    const panel = document.createElement('div');
    onScreen(panel, { left: 10, top: 20, width: 800, height: 500 });
    if (testId) {
      const legend = document.createElement('div');
      legend.dataset.testid = testId;
      onScreen(legend, { left: 110, top: 120, width: 130, height: 270 });
      panel.append(legend);
    }
    return panel;
  };
  // A node 20 px under the color scale's right side, in panel pixels.
  const map: MapContent = { boxes: [{ left: 210, top: 200, width: 80, height: 24 }], lines: [] };

  test('with a color scale: asked once a measurement, and the legend moves off what it gives, in panel pixels', () => {
    const content = jest.fn(() => map);
    expect(measureLegends(panelWith('color-scale'), settings, {}, GAP, null, undefined, false, content)).toEqual({
      colorScale: { left: 210 - GAP - 130 },
    });
    expect(content).toHaveBeenCalledTimes(1);
    // Without it, and when it has none to give, the legend stays.
    expect(measureLegends(panelWith('color-scale'), settings, {}, GAP)).toEqual({});
    expect(
      measureLegends(panelWith('color-scale'), settings, {}, GAP, null, undefined, false, () => undefined)
    ).toEqual({});
  });

  test('the notice is read where it is centred, and the color scale moved off the content keeps off it', () => {
    const withNotice = () => {
      const panel = panelWith('color-scale');
      const notice = document.createElement('div');
      notice.dataset.testid = 'weathermap-data-notice';
      // x 0 to 90, y 100 to 160 in the panel: 10 px left of the scale, where
      // the nearest way off the node (left, to 76) would put the scale.
      onScreen(notice, { left: 10, top: 120, width: 90, height: 60 });
      panel.append(notice);
      return panel;
    };
    const spot = measureLegends(withNotice(), settings, {}, GAP, null, undefined, false, () => map).colorScale!;
    expect(spot).toBeDefined();
    const placed = { left: 100, top: 100, width: 130, height: 270, ...spot };
    const apart = (a: Box, b: Box) =>
      Math.max(
        a.left - b.left - b.width,
        b.left - a.left - a.width,
        a.top - b.top - b.height,
        b.top - a.top - a.height
      );
    expect(apart(placed, { left: 0, top: 100, width: 90, height: 60 })).toBeGreaterThanOrEqual(GAP);
    expect(apart(placed, map.boxes[0])).toBeGreaterThanOrEqual(GAP);
    // With no content to move off, the notice is not read and nothing moves.
    expect(measureLegends(withNotice(), settings, {}, GAP)).toEqual({});
  });

  test('the notice is not read for a legend that is clear of the content: each hover renders the panel', () => {
    const panel = panelWith('color-scale');
    const notice = document.createElement('div');
    notice.dataset.testid = 'weathermap-data-notice';
    let reads = 0;
    notice.getBoundingClientRect = () => {
      reads++;
      return { left: 10, top: 120, width: 90, height: 60, x: 10, y: 120, right: 100, bottom: 180 } as DOMRect;
    };
    panel.append(notice);
    const clear: MapContent = { boxes: [{ left: 500, top: 300, width: 80, height: 24 }], lines: [] };
    expect(measureLegends(panel, settings, {}, GAP, null, undefined, false, () => clear)).toEqual({});
    expect(reads).toBe(0);
    // Over a node it is read, once.
    expect(measureLegends(panel, settings, {}, GAP, null, undefined, false, () => map).colorScale).toBeDefined();
    expect(reads).toBe(1);
  });

  test('with no legend placed here it is never asked: none drawn, or the compact legend, which docks itself', () => {
    const content = jest.fn(() => map);
    expect(measureLegends(panelWith(), settings, {}, GAP, null, undefined, false, content)).toEqual({});
    const compact = measureLegends(panelWith('color-scale'), settings, {}, GAP, null, undefined, true, content);
    expect(compact.colorScale).toBeUndefined();
    expect(content).not.toHaveBeenCalled();
  });

  test('with the corner timestamp alone it is asked, and the timestamp keeps clear of it (#722)', () => {
    const withStamp = (text = true) => {
      const panel = panelWith();
      const stamp = document.createElement('div');
      // Its text at (677, 479) in the panel, in its corner; turned off, it
      // has no text, and takes no room.
      onScreen(stamp, text ? { left: 10 + 677, top: 20 + 479, width: 113, height: 16 } : { ...ZERO, left: 810 });
      panel.append(stamp);
      return { panel, stamp };
    };
    const ZERO = { left: 0, top: 500, width: 0, height: 0 };
    // A node box over the top of its text: x 700 to 760, y 470 to 494.
    const under: MapContent = { boxes: [{ left: 700, top: 470, width: 60, height: 24 }], lines: [] };
    const content = jest.fn(() => under);
    const shown = withStamp();
    expect(measureLegends(shown.panel, settings, {}, GAP, shown.stamp, undefined, false, content)).toEqual({
      timestamp: { x: 700 - GAP - 113 - 677, y: 0 },
    });
    expect(content).toHaveBeenCalledTimes(1);
    const off = withStamp(false);
    expect(measureLegends(off.panel, settings, {}, GAP, off.stamp, undefined, false, content)).toEqual({});
    expect(content).toHaveBeenCalledTimes(1);
  });

  test('the animation legend is read, and kept clear of the content, with nothing else for it to cover', () => {
    const panel = panelWith();
    const legend = document.createElement('div');
    legend.dataset.testid = 'animation-legend';
    // At (8, 440) in the panel, 400 x 50: over a node at its top edge.
    onScreen(legend, { left: 18, top: 460, width: 400, height: 50 });
    panel.append(legend);
    const under: MapContent = { boxes: [{ left: 100, top: 430, width: 80, height: 24 }], lines: [] };
    expect(measureLegends(panel, settings, {}, GAP, null, undefined, false, () => under)).toEqual({
      animationLegend: { x: 0, y: 430 - GAP - 50 - 440 },
    });
    expect(measureLegends(panel, settings, {}, GAP)).toEqual({});
  });
});

// On a small panel (#722), where the compact legend shows, the map fills the
// panel and there is seldom a spot clear of everything it draws: a legend
// stayed where it was, over the map's nodes (a third of a dashboard row: the
// FTTx animation legend over five nodes, the SD-WAN color scale over a
// router, the rack status legend over the rack). There, in view mode (the
// legend button's size given), a legend keeps clear of the nodes and their
// labels, or of the nodes alone, and one that can't is collapsed behind the
// Legend button.
describe('placeLegends on a small panel: no legend covers a node (#722)', () => {
  const BUTTON = { width: 62, height: 24 };
  const covers = (a: Box, b: Box) =>
    a.left < b.left + b.width - 0.5 &&
    b.left < a.left + a.width - 0.5 &&
    a.top < b.top + b.height - 0.5 &&
    b.top < a.top + a.height - 0.5;
  const onNode = (box: Box, nodes: Box[]) => nodes.some((n) => covers(box, n));
  const shifted = (home: Box, shift?: { x: number; y: number }): Box =>
    shift ? { ...home, left: home.left + shift.x, top: home.top + shift.y } : home;
  // Links across the whole room every 60 px: no 60 px tall legend fits
  // between two of them, so no spot is clear of everything.
  const striped = (room: Size) =>
    Array.from({ length: Math.floor(room.height / 60) + 1 }, (_, i) => ({
      x1: 0,
      y1: 50 + i * 60,
      x2: room.width,
      y2: 50 + i * 60,
      half: 1,
    }));
  // A node every `pitch` px across and down, `size` big, but for those in `keepOut`.
  const nodeGrid = (room: Size, pitch: { x: number; y: number }, keepOut?: Box): Box[] => {
    const out: Box[] = [];
    for (let top = 2; top + 16 <= room.height; top += pitch.y) {
      for (let left = 2; left + 30 <= room.width; left += pitch.x) {
        const node = { left, top, width: 30, height: 16 };
        if (!keepOut || !covers(node, keepOut)) {
          out.push(node);
        }
      }
    }
    return out;
  };

  test('with no spot clear of everything, it goes the least way off the nodes, over a link at most', () => {
    const room = { width: 440, height: 300 };
    const node = { left: 20, top: 20, width: 40, height: 16 };
    const map: MapContent = { boxes: [node], lines: striped(room), nodes: [node] };
    const statusLegend = { left: 10, top: 10, width: 120, height: 60 };
    // Control: on a larger panel, or in edit mode, it stays, over the node.
    expect(placeLegends(room, { statusLegend }, GAP, undefined, map)).toEqual({ statusLegend: undefined });
    // Down off the node, the gap below it: 30 px, nearer than right, 54.
    const spots = placeLegends(room, { statusLegend, legendButton: BUTTON }, GAP, undefined, map);
    expect(spots).toEqual({ statusLegend: { top: 20 + 16 + GAP } });
    const placed = placedAt(statusLegend, spots.statusLegend);
    expect(onNode(placed, [node])).toBe(false);
    expect(coversContent(placed, map)).toBe(true);
  });

  test('clear of the value pills and labels too, where there is room for that', () => {
    const room = { width: 440, height: 300 };
    const node = { left: 20, top: 20, width: 40, height: 16 };
    // A port label under the node, where the legend would go down to.
    const label = { left: 20, top: 40, width: 30, height: 30 };
    const map: MapContent = { boxes: [node, label], lines: striped(room), nodes: [node] };
    const statusLegend = { left: 10, top: 10, width: 120, height: 60 };
    const spots = placeLegends(room, { statusLegend, legendButton: BUTTON }, GAP, undefined, map);
    // Down off the node and right of the label, 53 px, nearer than right of
    // the node, 54, or below the label, 64. Clear of the node alone it would
    // go straight down, 30 px, over the label.
    expect(spots).toEqual({ statusLegend: { left: 20 + 30 + GAP, top: 20 + 16 + GAP } });
    expect(
      placeLegends(room, { statusLegend, legendButton: BUTTON }, GAP, undefined, { ...map, boxes: [node] })
    ).toEqual({ statusLegend: { top: 20 + 16 + GAP } });
  });

  test('with no spot clear of the nodes either, it is collapsed behind the button, docked clear of them', () => {
    const room = { width: 300, height: 200 };
    // Nodes 40 px apart across and 30 px down: no 120 x 60 spot is clear of
    // them, but the top-right corner is, where the button docks.
    const corner = { left: 220, top: 0, width: 80, height: 40 };
    const nodes = nodeGrid(room, { x: 40, y: 30 }, corner);
    const map: MapContent = { boxes: nodes, lines: [], nodes };
    const statusLegend = { left: 10, top: 10, width: 120, height: 60 };
    const spots = placeLegends(room, { statusLegend, legendButton: BUTTON }, GAP, undefined, map);
    expect(spots.collapsed).toEqual({ statusLegend: true });
    expect(spots.legendButton).toEqual({ left: 300 - GAP - BUTTON.width, top: GAP });
    expect(onNode({ ...BUTTON, ...spots.legendButton! }, nodes)).toBe(false);
    // Control: without the button it is placed as before, and shows.
    const before = placeLegends(room, { statusLegend }, GAP, undefined, map);
    expect(before.collapsed).toBeUndefined();
    expect(before.legendButton).toBeUndefined();
    expect(spots.statusLegend).toEqual(before.statusLegend);
  });

  // As on the IX peering demo in a third of the width: docked at the top
  // middle, the button sat over two links, with a corner clear of them.
  test('the button docks where it covers no link or label either, where a dock does', () => {
    const room = { width: 300, height: 200 };
    const topRight = { left: 220, top: 0, width: 80, height: 40 };
    const bottomLeft = { left: 0, top: 150, width: 90, height: 50 };
    const nodes = nodeGrid(room, { x: 40, y: 30 }, topRight).filter((n) => !covers(n, bottomLeft));
    // A link across the bottom-left corner, nearer the legend's own spot.
    const link = { x1: 0, y1: 200, x2: 80, y2: 140, half: 1 };
    const map: MapContent = { boxes: nodes, lines: [link], nodes };
    const statusLegend = { left: 10, top: 10, width: 120, height: 60 };
    const spots = placeLegends(room, { statusLegend, legendButton: BUTTON }, GAP, undefined, map);
    expect(spots.collapsed).toEqual({ statusLegend: true });
    expect(spots.legendButton).toEqual({ left: 300 - GAP - BUTTON.width, top: GAP });
    const button = { ...BUTTON, ...spots.legendButton! };
    expect(onNode(button, nodes)).toBe(false);
    expect(coversContent(button, map)).toBe(false);
    // Control: with no link there, the nearer corner, clear of the nodes too.
    const bare = placeLegends(room, { statusLegend, legendButton: BUTTON }, GAP, undefined, { ...map, lines: [] });
    expect(bare.legendButton).toEqual({ left: GAP, top: 200 - GAP - BUTTON.height });
  });

  // A link that zigzags across the room and back down it, turning every
  // 50 px between two rows 50 px apart, the next two rows 100 px down: a
  // turn every 100 px along each row, offset by 50 on the next. A box the
  // line's width round each turn, as the panel gives them.
  const zigzag = (room: Size) => {
    const points: Array<{ x: number; y: number }> = [];
    for (let band = 0; 25 + band * 100 < room.height; band++) {
      const xs: number[] = [];
      for (let x = 25; x < room.width; x += 50) {
        xs.push(x);
      }
      (band % 2 ? xs.reverse() : xs).forEach((x, k) => points.push({ x, y: 25 + band * 100 + (k % 2) * 50 }));
    }
    const lines = points.slice(1).map((to, k) => ({ x1: points[k].x, y1: points[k].y, x2: to.x, y2: to.y, half: 1 }));
    const turns = points.slice(1, -1).map(({ x, y }) => ({ left: x - 1, top: y - 1, width: 2, height: 2 }));
    return { lines, turns };
  };

  // As on the rack demo in a third of the width: the status legend covered
  // no node, but lay over the cable runs where they turn down the rack, so
  // none could be followed.
  test('a legend that hides where a link turns, wherever it goes, is collapsed too', () => {
    const room = { width: 300, height: 200 };
    const { lines, turns } = zigzag(room);
    const map: MapContent = { boxes: [], lines, nodes: [], turns };
    const statusLegend = { left: 10, top: 10, width: 120, height: 100 };
    const spots = placeLegends(room, { statusLegend, legendButton: BUTTON }, GAP, undefined, map);
    expect(spots.collapsed).toEqual({ statusLegend: true });
    expect(spots.legendButton).toBeDefined();
    // Control: with the links drawn straight it shows, over them at most.
    const straight = placeLegends(room, { statusLegend, legendButton: BUTTON }, GAP, undefined, {
      ...map,
      turns: [],
    });
    expect(straight.collapsed).toBeUndefined();
    expect(straight.legendButton).toBeUndefined();
  });

  test('clear of where links turn, where there is a spot for that, over a straight run at most', () => {
    const room = { width: 440, height: 300 };
    // A link that turns under the legend's spot, among links straight across.
    const turn = { left: 59, top: 49, width: 2, height: 2 };
    const map: MapContent = {
      boxes: [],
      lines: [...striped(room), { x1: 60, y1: 50, x2: 60, y2: 290, half: 1 }],
      nodes: [],
      turns: [turn],
    };
    const statusLegend = { left: 10, top: 10, width: 120, height: 60 };
    const spots = placeLegends(room, { statusLegend, legendButton: BUTTON }, GAP, undefined, map);
    expect(spots.collapsed).toBeUndefined();
    // Down off the turn, the gap below it: 45 px, nearer than right, 55.
    expect(spots).toEqual({ statusLegend: { top: 49 + 2 + GAP } });
    const placed = placedAt(statusLegend, spots.statusLegend);
    expect(covers(placed, turn)).toBe(false);
    expect(coversContent(placed, map)).toBe(true);
    // Control: on a larger panel, or in edit mode, it stays, over the turn.
    expect(placeLegends(room, { statusLegend }, GAP, undefined, map)).toEqual({ statusLegend: undefined });
  });

  test('with no spot clear of the labels too, it keeps clear of the nodes and the turns alone', () => {
    const room = { width: 440, height: 300 };
    const turn = { left: 59, top: 49, width: 2, height: 2 };
    // Value pills all over the room: no 120 x 60 spot is clear of them.
    const pills = nodeGrid(room, { x: 40, y: 30 });
    const map: MapContent = {
      boxes: pills,
      lines: [...striped(room), { x1: 60, y1: 50, x2: 60, y2: 290, half: 1 }],
      nodes: [],
      turns: [turn],
    };
    const statusLegend = { left: 10, top: 10, width: 120, height: 60 };
    const spots = placeLegends(room, { statusLegend, legendButton: BUTTON }, GAP, undefined, map);
    // Down off the turn, over the pills: it shows.
    expect(spots).toEqual({ statusLegend: { top: 49 + 2 + GAP } });
  });

  test('the animation legend is collapsed over a turn too', () => {
    const room = { width: 300, height: 200 };
    const { lines, turns } = zigzag(room);
    const map: MapContent = { boxes: [], lines, nodes: [], turns };
    const animationLegend = { left: 3, top: 150, width: 290, height: 46 };
    const spots = placeLegends(room, { animationLegend, legendButton: BUTTON }, GAP, undefined, map);
    expect(spots.collapsed).toEqual({ animationLegend: true });
    // Control: with the links drawn straight it shows.
    expect(
      placeLegends(room, { animationLegend, legendButton: BUTTON }, GAP, undefined, { ...map, turns: [] }).collapsed
    ).toBeUndefined();
  });

  // The compact color scale is what every link's color is read by: a thin
  // strip over a bend costs less than a click to see it. It docks clear of
  // the turns where a dock is (CompactColorScale), and is collapsed only over
  // a node, as before.
  test('the compact scale stays visible over a turn when no node or label is covered', () => {
    const room = { width: 300, height: 200 };
    const { lines, turns } = zigzag(room);
    const map: MapContent = { boxes: [], lines, nodes: [], turns };
    const scaleStack = { left: 4, top: 140, width: 140, height: 52 };
    expect(coversTurn(scaleStack, map)).toBe(true);
    const spots = placeLegends(room, { legendButton: BUTTON }, GAP, scaleStack, map);
    expect(spots.collapsed).toBeUndefined();
    expect(spots.legendButton).toBeUndefined();
  });

  test('the compact legend and the animation legend are collapsed over a node too', () => {
    const room = { width: 300, height: 200 };
    const nodes = nodeGrid(room, { x: 40, y: 30 }, { left: 220, top: 0, width: 80, height: 40 });
    const map: MapContent = { boxes: nodes, lines: [], nodes };
    const scaleStack = { left: 4, top: 140, width: 140, height: 52 };
    const animationLegend = { left: 3, top: 150, width: 290, height: 46 };
    const spots = placeLegends(room, { animationLegend, legendButton: BUTTON }, GAP, scaleStack, map);
    expect(spots.collapsed).toEqual({ colorScale: true, animationLegend: true });
    expect(spots.legendButton).toBeDefined();
  });

  test('the timestamp keeps clear only of the legends that show', () => {
    const room = { width: 300, height: 200 };
    const nodes = nodeGrid(room, { x: 40, y: 30 }, { left: 0, top: 0, width: 80, height: 40 });
    const map: MapContent = { boxes: nodes, lines: [], nodes };
    // The compact legend docked bottom-right, over the timestamp's text.
    const scaleStack = { left: 156, top: 140, width: 140, height: 56 };
    const timestamp = { left: 180, top: 180, width: 113, height: 16 };
    const spots = placeLegends(room, { timestamp, legendButton: BUTTON }, GAP, scaleStack, map);
    expect(spots.collapsed).toEqual({ colorScale: true });
    expect(spots.timestamp).toBeUndefined();
    // Control: shown, the timestamp moves off it.
    expect(placeLegends(room, { timestamp }, GAP, scaleStack, map).timestamp).toBeDefined();
  });

  test('a legend that covers no node is placed exactly as on a larger panel', () => {
    const room = { width: 440, height: 300 };
    const node = { left: 300, top: 200, width: 40, height: 16 };
    const map: MapContent = { boxes: [node], lines: striped(room), nodes: [node] };
    const legends = {
      statusLegend: { left: 10, top: 10, width: 120, height: 60 },
      animationLegend: { left: 4, top: 250, width: 200, height: 46 },
      timestamp: { left: 320, top: 280, width: 113, height: 16 },
    };
    expect(placeLegends(room, { ...legends, legendButton: BUTTON }, GAP, undefined, map)).toEqual(
      placeLegends(room, legends, GAP, undefined, map)
    );
  });

  // Is there a spot for `box` in `room` `margin` px from every node? If one
  // is, there is one that slid left and then up until it met the room's edge
  // or a node's margin: its left is 0 or a node's right plus the margin, and
  // its top likewise. So only those are tried.
  const roomFor = (box: Box, room: Size, nodes: Box[], margin: number) => {
    const lefts = [0, ...nodes.map((n) => n.left + n.width + margin)].filter((v) => v + box.width <= room.width);
    const tops = [0, ...nodes.map((n) => n.top + n.height + margin)].filter((v) => v + box.height <= room.height);
    return lefts.some((left) =>
      tops.some((top) =>
        nodes.every(
          (n) =>
            left >= n.left + n.width + margin ||
            n.left - margin >= left + box.width ||
            top >= n.top + n.height + margin ||
            n.top - margin >= top + box.height
        )
      )
    );
  };

  test('on 400 random small maps: no legend that shows covers a node, and one with room for it shows', () => {
    const next = random(722);
    const int = (max: number) => Math.floor(next() * max);
    const seen = { shown: 0, offNodes: 0, collapsed: 0, roomy: 0, untouched: 0 };
    for (let i = 0; i < 400; i++) {
      const room = { width: 240 + int(460), height: 150 + int(270) };
      // Every fourth map crowded with nodes, the rest with a few.
      const nodes = Array.from({ length: i % 4 === 0 ? 30 + int(30) : 3 + int(12) }, () => ({
        left: int(room.width - 30),
        top: int(room.height - 16),
        width: 16 + int(40),
        height: 10 + int(14),
      }));
      const pills = Array.from({ length: int(16) }, () => ({
        left: int(room.width - 30),
        top: int(room.height - 12),
        width: 20 + int(20),
        height: 8 + int(4),
      }));
      const lines = Array.from({ length: int(12) }, () => ({
        x1: int(room.width),
        y1: int(room.height),
        x2: int(room.width),
        y2: int(room.height),
        half: 1 + int(3),
      }));
      const map: MapContent = { boxes: [...nodes, ...pills], lines, nodes };
      const legends = {
        statusLegend: {
          left: int(room.width - 60),
          top: int(room.height - 40),
          width: 60 + int(Math.min(100, room.width - 60)),
          height: 30 + int(Math.min(120, room.height - 40)),
        },
        animationLegend: {
          left: 3,
          top: room.height - 50,
          width: Math.min(room.width - 6, 300 + int(160)),
          height: 46,
        },
        timestamp: { left: room.width - 120, top: room.height - 20, width: 113, height: 16 },
      };
      // The compact legend, docked in a corner.
      const scaleStack = {
        left: int(2) * (room.width - 148) + 4,
        top: int(2) * (room.height - 60) + 4,
        width: 140,
        height: 52,
      };
      const layout = JSON.stringify({ i, room, legends, scaleStack, map });
      const spots = placeLegends(room, { ...legends, legendButton: BUTTON }, GAP, scaleStack, map);
      const plain = placeLegends(room, legends, GAP, scaleStack, map);
      const placed = {
        colorScale: scaleStack,
        statusLegend: placedAt(legends.statusLegend, spots.statusLegend),
        animationLegend: shifted(legends.animationLegend, spots.animationLegend),
      };
      const before = {
        colorScale: scaleStack,
        statusLegend: placedAt(legends.statusLegend, plain.statusLegend),
        animationLegend: shifted(legends.animationLegend, plain.animationLegend),
      };
      (['colorScale', 'statusLegend', 'animationLegend'] as const).forEach((name) => {
        const collapsed = spots.collapsed?.[name] === true;
        // A legend that shows covers no node.
        expect([layout, name, !collapsed && onNode(placed[name], nodes)]).toEqual([layout, name, false]);
        if (collapsed) {
          seen.collapsed++;
        } else {
          seen.shown++;
        }
        if (onNode(before[name], nodes) && !collapsed) {
          seen.offNodes++;
        }
      });
      // Where none covered a node before, all are placed exactly as before.
      if (!Object.values(before).some((box) => onNode(box, nodes))) {
        expect([layout, spots]).toEqual([layout, plain]);
        seen.untouched++;
      }
      if (spots.collapsed) {
        const button = { ...BUTTON, ...spots.legendButton! };
        expect([layout, inside(button, room)]).toEqual([layout, true]);
      } else {
        expect([layout, spots.legendButton]).toEqual([layout, undefined]);
      }
      // A legend alone with room for it clear of the nodes shows: a status
      // legend and an animation legend, each with nothing else to keep off.
      (['statusLegend', 'animationLegend'] as const).forEach((name) => {
        const alone = placeLegends(room, { [name]: legends[name], legendButton: BUTTON }, GAP, undefined, map);
        if (roomFor(legends[name], room, nodes, GAP + 6)) {
          expect([layout, name, alone.collapsed]).toEqual([layout, name, undefined]);
          seen.roomy++;
        }
      });
    }
    expect(seen.collapsed).toBeGreaterThan(50);
    expect(seen.offNodes).toBeGreaterThan(50);
    expect(seen.untouched).toBeGreaterThan(40);
    expect(seen.roomy).toBeGreaterThan(100);
  });
});

describe('measureLegends on a small panel (#722)', () => {
  const onScreen = (el: HTMLElement, box: Box) => {
    el.getBoundingClientRect = () =>
      ({ ...box, x: box.left, y: box.top, right: box.left + box.width, bottom: box.top + box.height }) as DOMRect;
  };
  const settings = { scale: { position: { x: 0, y: 0 } } } as unknown as WeathermapSettings;
  // Nodes in the top-left corner, the top middle, the top-right corner and
  // the middle of the left side: where the button may dock (60 x 24 px, 4 px
  // in from the edges) at the bottom and on the right.
  const nodes = [
    { left: 10, top: 10, width: 60, height: 20 },
    { left: 180, top: 0, width: 60, height: 30 },
    { left: 350, top: 0, width: 40, height: 30 },
    { left: 0, top: 110, width: 40, height: 40 },
  ];
  const map: MapContent = { boxes: nodes, lines: [], nodes };
  // A 400 x 260 panel at (0, 0), its compact legend docked top-left, over a node.
  const panelWith = (button?: Box) => {
    const panel = document.createElement('div');
    onScreen(panel, { left: 0, top: 0, width: 400, height: 260 });
    const legend = document.createElement('div');
    legend.dataset.testid = 'color-scale';
    onScreen(legend, { left: 4, top: 4, width: 200, height: 52 });
    panel.append(legend);
    if (button) {
      const el = document.createElement('div');
      el.dataset.testid = 'legend-button-spot';
      onScreen(el, button);
      panel.append(el);
    }
    return panel;
  };

  test('the compact legend alone, over a node: the content is asked for, and it is collapsed', () => {
    const content = jest.fn(() => map);
    const spots = measureLegends(panelWith(), settings, {}, GAP, null, undefined, true, content, {
      width: 60,
      height: 24,
    });
    expect(content).toHaveBeenCalledTimes(1);
    expect(spots.collapsed).toEqual({ colorScale: true });
    // Docked where it covers no node, nearest the legend: bottom-left.
    expect(spots.legendButton).toEqual({ left: GAP, top: 260 - GAP - 24 });
    // Control: without the button's size, as before: not asked, nothing collapsed.
    const before = measureLegends(panelWith(), settings, {}, GAP, null, undefined, true, content);
    expect(before.collapsed).toBeUndefined();
    expect(content).toHaveBeenCalledTimes(1);
  });

  test('the button is docked at its drawn size once drawn', () => {
    const spots = measureLegends(
      panelWith({ left: 0, top: 0, width: 90, height: 30 }),
      settings,
      {},
      GAP,
      null,
      undefined,
      true,
      () => map,
      { width: 60, height: 24 }
    );
    expect(spots.legendButton).toEqual({ left: GAP, top: 260 - GAP - 30 });
  });
});
