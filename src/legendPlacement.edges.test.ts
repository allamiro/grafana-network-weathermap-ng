// The user-placed legends (#620, #711, #557), at their edges: a legend that
// overlaps something by just the half-pixel slack, the unpainted padding of
// a color scale with no background, where the compact legend is told the
// animation legend went, and on a small panel what a legend covers and where
// the legend button docks (#722). Written from the survivors of mutation
// testing (stryker.config.mjs): each case is one a changed < or && let through.
import { Box, coversTurn, overlaysAround, placeLegends, shiftTransform } from './legendPlacement';
import { MapContent } from './legendContent';

const GAP = 4;
const room = { width: 600, height: 400 };

describe('within the half-pixel slack a legend is clear of the timestamp, on every side', () => {
  // The timestamp's text, in the middle of the room so a legend can be on
  // any side of it.
  const timestamp: Box = { left: 250, top: 150, width: 100, height: 30 };

  test.each([
    ['left of it', { left: 100, top: 140, width: 150.5, height: 50 }],
    ['right of it', { left: 349.5, top: 140, width: 100, height: 50 }],
    ['above it', { left: 200, top: 100.5, width: 100, height: 50 }],
    ['below it', { left: 200, top: 179.5, width: 100, height: 50 }],
  ])('a color scale %s by half a pixel: nothing moves', (_, colorScale) => {
    expect(placeLegends(room, { colorScale, timestamp }, GAP)).toEqual({});
  });

  test('control: a quarter of a pixel more and it moves off', () => {
    const colorScale = { left: 100, top: 140, width: 150.75, height: 50 };
    expect(placeLegends(room, { colorScale, timestamp }, GAP).colorScale).toEqual({ left: 250 - 150.75 - GAP });
  });
});

describe('a color scale with no background moves only for content under what it paints, or nearer it than the gap', () => {
  // It paints 110 .. 210 across and 110 .. 170 down; the gap round that
  // reaches 106 .. 214 and 106 .. 174 (#722). Its padding past that, 6 px on
  // each side, is all content can lie under without moving it.
  const colorScale: Box = { left: 100, top: 100, width: 120, height: 80 };
  const padding = 10;
  const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, width, height });
  // Content in its padding, each exactly the gap from what it paints.
  const atGap = {
    top: box(150, 102, 6, 4),
    bottom: box(150, 174, 6, 4),
    left: box(102, 130, 4, 6),
    right: box(214, 130, 4, 6),
  };

  test('content in its padding the gap from what it paints, on each side: it stays', () => {
    const content: MapContent = { boxes: Object.values(atGap), lines: [] };
    expect(placeLegends(room, { colorScale, colorScalePadding: padding }, GAP, undefined, content)).toEqual({});
  });

  test('control: the same content with a background (no padding given) moves it', () => {
    const content: MapContent = { boxes: [atGap.top], lines: [] };
    expect(placeLegends(room, { colorScale }, GAP, undefined, content).colorScale).toBeDefined();
  });

  // A pixel nearer, still in its padding: its whole box moves the gap clear
  // of it, 11 px away from it.
  test.each([
    ['top', box(150, 102, 6, 5), { top: 111 }],
    ['bottom', box(150, 173, 6, 5), { top: 89 }],
    ['left', box(102, 130, 5, 6), { left: 111 }],
    ['right', box(213, 130, 5, 6), { left: 89 }],
  ])('content in its padding a pixel nearer what it paints than the gap, on its %s: it moves', (_, near, spot) => {
    const content: MapContent = { boxes: [near], lines: [] };
    expect(placeLegends(room, { colorScale, colorScalePadding: padding }, GAP, undefined, content).colorScale).toEqual(
      spot
    );
  });

  // The padding less the gap is 6 px a side: a legend 12 px across has none
  // of it left unpainted.
  test.each([
    ['as wide as its padding less the gap on both sides', box(100, 100, 12, 80)],
    ['as tall as its padding less the gap on both sides', box(100, 100, 120, 12)],
  ])('a legend %s paints all of its box: content under it moves it', (_, small) => {
    // In its top-left corner: under the 6 px, were they left unpainted.
    const content: MapContent = { boxes: [box(small.left + 1, small.top + 1, 4, 4)], lines: [] };
    expect(
      placeLegends(room, { colorScale: small, colorScalePadding: padding }, GAP, undefined, content).colorScale
    ).toBeDefined();
  });
});

describe('overlaysAround: the animation legend is reported where it was moved to', () => {
  test('moved off the timestamp it covered, by both a left and a top', () => {
    const legends = {
      animationLegend: { left: 300, top: 340, width: 200, height: 40 },
      // The status legend low on the right: the animation legend can't just
      // go up; it goes left and up.
      timestamp: { left: 450, top: 360, width: 140, height: 20 },
      statusLegend: { left: 300, top: 280, width: 290, height: 56 },
    };
    const spots = placeLegends(room, legends, GAP);
    expect(spots.animationLegend).toBeDefined();
    expect(spots.animationLegend!.x).not.toBe(0);
    const { boxes } = overlaysAround({ room, gap: GAP, legends });
    expect(boxes).toContainEqual({
      ...legends.animationLegend,
      left: legends.animationLegend.left + spots.animationLegend!.x,
      top: legends.animationLegend.top + spots.animationLegend!.y,
    });
  });
});

// On a small panel in view mode (#722, the legend button's size given), a
// legend that covers a node or a turn wherever it goes is collapsed behind
// the button.
describe('on a small panel: what a legend covers, and where its button docks', () => {
  const BUTTON = { width: 62, height: 24 };
  const panel = { width: 300, height: 200 };
  const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, width, height });
  const apart = (a: Box, b: Box) =>
    a.left + a.width <= b.left || b.left + b.width <= a.left || a.top + a.height <= b.top || b.top + b.height <= a.top;
  // Nodes 40 px apart across and 30 px down, none in the corners given: no
  // 120 x 60 spot is clear of them, and a corner given has room for the
  // button alone.
  const grid = (...corners: Box[]): Box[] => {
    const nodes: Box[] = [];
    for (let top = 2; top + 16 <= panel.height; top += 30) {
      for (let left = 2; left + 30 <= panel.width; left += 40) {
        const node = box(left, top, 30, 16);
        if (corners.every((corner) => apart(node, corner))) {
          nodes.push(node);
        }
      }
    }
    return nodes;
  };
  const topLeft = box(0, 0, 80, 40);
  const bottomRight = box(220, 160, 80, 40);
  const nodes = grid(topLeft, bottomRight);
  const map: MapContent = { boxes: nodes, lines: [], nodes };
  const buttonTopLeft = { left: GAP, top: GAP };
  const buttonBottomRight = { left: panel.width - GAP - BUTTON.width, top: panel.height - GAP - BUTTON.height };

  test.each([
    ['no width', box(50, 30, 0, 16)],
    ['no height', box(50, 30, 30, 0)],
  ])('a node with %s under a legend is not drawn: the legend shows, where it is', (_, node) => {
    const statusLegend = box(10, 10, 120, 60);
    const content: MapContent = { boxes: [node], lines: [], nodes: [node] };
    expect(placeLegends(panel, { statusLegend, legendButton: BUTTON }, GAP, undefined, content)).toEqual({
      statusLegend: undefined,
    });
  });

  test('control: a node a pixel wide there is drawn: the legend moves off it', () => {
    const statusLegend = box(10, 10, 120, 60);
    const node = box(50, 30, 1, 16);
    const spots = placeLegends(panel, { statusLegend, legendButton: BUTTON }, GAP, undefined, {
      boxes: [node],
      lines: [],
      nodes: [node],
    });
    expect(spots.statusLegend).toBeDefined();
    expect(spots.collapsed).toBeUndefined();
  });

  test('coversTurn: a turn with no width or no height, or no content at all, is not one it covers', () => {
    const legend = box(10, 10, 120, 60);
    const turn = box(49, 29, 2, 2);
    expect(coversTurn(legend, { boxes: [], lines: [], turns: [turn] })).toBe(true);
    expect(coversTurn(legend, { boxes: [], lines: [], turns: [{ ...turn, width: 0 }] })).toBe(false);
    expect(coversTurn(legend, { boxes: [], lines: [], turns: [{ ...turn, height: 0 }] })).toBe(false);
    expect(coversTurn(legend, { boxes: [], lines: [] })).toBe(false);
    expect(coversTurn(legend)).toBe(false);
  });

  test('the button docks at the corner clear of nodes nearest the legend it stands for', () => {
    const low = placeLegends(
      panel,
      { statusLegend: box(170, 130, 120, 60), legendButton: BUTTON },
      GAP,
      undefined,
      map
    );
    expect(low.collapsed).toEqual({ statusLegend: true });
    expect(low.legendButton).toEqual(buttonBottomRight);
    const high = placeLegends(panel, { statusLegend: box(10, 10, 120, 60), legendButton: BUTTON }, GAP, undefined, map);
    expect(high.collapsed).toEqual({ statusLegend: true });
    expect(high.legendButton).toEqual(buttonTopLeft);
  });

  test('the button keeps off a legend that shows: a color scale in the nearer corner sends it to the other', () => {
    // In the top-left corner, over no node: it shows, where it is.
    const colorScale = box(4, 4, 70, 30);
    const spots = placeLegends(
      panel,
      { colorScale, statusLegend: box(10, 10, 120, 60), legendButton: BUTTON },
      GAP,
      undefined,
      map
    );
    expect(spots.colorScale).toBeUndefined();
    expect(spots.collapsed).toEqual({ statusLegend: true });
    expect(spots.legendButton).toEqual(buttonBottomRight);
  });

  test('the button keeps off the timestamp where it moved to, not where it was', () => {
    // The notice over the timestamp's text: the timestamp moves up off it,
    // into the top-left corner, where it was clear of before.
    const timestamp = box(4, 40, 60, 16);
    const notice = box(0, 36, 150, 30);
    const spots = placeLegends(
      panel,
      { statusLegend: box(10, 10, 120, 60), timestamp, notice, legendButton: BUTTON },
      GAP,
      undefined,
      map
    );
    expect(spots.timestamp).toEqual({ x: 0, y: 36 - GAP - 16 - 40 });
    expect(spots.collapsed).toEqual({ statusLegend: true });
    expect(spots.legendButton).toEqual(buttonBottomRight);
  });
});

test('a legend is moved by a CSS translate of its shift, in pixels', () => {
  expect(shiftTransform({ x: 12.5, y: -4 })).toBe('translate(12.5px, -4px)');
});
