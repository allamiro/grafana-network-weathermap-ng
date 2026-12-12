// Zone geometry, names and defaults (#530), without the panel around them.
// The panel-level behaviour (drag, roll-up from real data, keyboard, export)
// is in WeathermapPanel.zones.test.tsx.
import { colorManipulator, createTheme } from '@grafana/data';
import { DrawnNode, Weathermap, Zone } from './types';
import { Box, generateBasicNode, handleVersionedStateUpdates } from './utils';
import { getData, theme as fakeTheme } from './testData';
import {
  colorOver,
  editorZoneBox,
  layoutZone,
  layoutZones,
  overlayMapBoxes,
  readZones,
  zoneArea,
  zoneChipColor,
  zoneDash,
  zoneDefaultColor,
  zoneName,
  ZONE_COLOR_ON_DARK,
  ZONE_COLOR_ON_LIGHT,
  ZONE_LABEL_INSET,
  ZONE_LABEL_POSITIONS,
} from './zones';

const dark = createTheme({ colors: { mode: 'dark' } });
const light = createTheme({ colors: { mode: 'light' } });

const mapWith = (background: string): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(fakeTheme), fakeTheme);
  wm.settings.panel.backgroundColor = background;
  return wm;
};

// Two nodes whose drawn boxes are given outright, so the zone's geometry can
// be checked to the pixel.
const boxes: Record<string, Box> = {
  a: { x1: 100, y1: 100, x2: 140, y2: 120 },
  b: { x1: 200, y1: 150, x2: 260, y2: 180 },
};
const node = (id: string, extra: Partial<DrawnNode> = {}) =>
  ({ id, label: id, isConnection: false, index: 0, x: 0, y: 0, ...extra }) as DrawnNode;
const ctx = (wm: Weathermap = mapWith('#111217')) => ({
  wm,
  nodes: [node('a'), node('b'), node('via', { isConnection: true })],
  links: [],
  boxesOf: (n: DrawnNode) => (boxes[n.id] ? [boxes[n.id]] : [{ x1: 0, y1: 0, x2: 1000, y2: 1000 }]),
  series: [],
  scrubTimeMs: null,
  interpolate: (s: string) => s,
  defaultColor: '#123456',
});
// jest-canvas-mock measures 1 px per character; labels are medium weight (x1.05).
const FONT = 12;
// On the label's edge the padding is at least the label's line.
const LINE = ZONE_LABEL_INSET + FONT + ZONE_LABEL_INSET;

describe('layout', () => {
  test('fit: the union of the member boxes, padded, with room for the label on its side', () => {
    const z = layoutZone({ id: 'z', label: 'Z', nodes: ['a', 'b'], padding: 10 }, ctx())!;
    expect([z.x, z.y, z.width, z.height]).toEqual([90, 100 - LINE, 180, 190 - (100 - LINE)]);
    expect([z.labelX, z.labelY, z.labelAnchor]).toEqual([
      90 + ZONE_LABEL_INSET,
      100 - LINE + ZONE_LABEL_INSET + FONT / 2,
      'start',
    ]);
    // Padding wider than the label's line is kept as it is.
    const wide = layoutZone({ id: 'z', label: 'Z', nodes: ['a', 'b'], padding: 40 }, ctx())!;
    expect([wide.y, wide.height]).toEqual([60, 160]);
  });

  test('a VIA point in the list adds nothing, and the default padding is 24', () => {
    const z = layoutZone({ id: 'z', label: '', nodes: ['a', 'via'] }, ctx())!;
    // No label and no status: no label line either.
    expect([z.x, z.y, z.width, z.height]).toEqual([76, 76, 88, 68]);
    expect(z.memberCount).toBe(1);
  });

  test('a long label widens the box away from its corner', () => {
    const label = 'L'.repeat(200);
    const width = 200 * 1.05 + 2 * ZONE_LABEL_INSET;
    const left = layoutZone({ id: 'z', label, nodes: ['a'], padding: 0 }, ctx())!;
    expect(left.x).toBe(100);
    expect(left.width).toBeCloseTo(width);
    const right = layoutZone(
      { id: 'z', label, nodes: ['a'], padding: 0, style: { labelPosition: 'top-right' } },
      ctx()
    )!;
    expect(right.x + right.width).toBe(140);
    expect(right.width).toBeCloseTo(width);
    expect(right.labelAnchor).toBe('end');
  });

  test('status roll-up reserves the ✕ next to the label, so the box does not change when it goes down', () => {
    const z = layoutZone({ id: 'z', label: 'ABCD', nodes: ['a'], padding: 0, showStatus: true }, ctx())!;
    expect(z.badge).toEqual({ cx: z.labelX + 4 * 1.05 + 6 + 6, cy: z.labelY, r: 6 });
    expect(z.width).toBeGreaterThanOrEqual(z.badge!.cx + z.badge!.r + ZONE_LABEL_INSET - z.x - 0.0001);
    expect(z.down).toBe(false);
  });

  test('fixed: exactly its area; status roll-up does not apply', () => {
    const z = layoutZone(
      { id: 'z', label: 'Room', area: { x: 5, y: 6, width: 70, height: 80 }, showStatus: true },
      ctx()
    )!;
    expect([z.x, z.y, z.width, z.height, z.fixed, z.badge]).toEqual([5, 6, 70, 80, true, null]);
  });

  test.each([
    ['no area', {}],
    ['zero width', { area: { x: 0, y: 0, width: 0, height: 10 } }],
    ['a string coordinate', { area: { x: '1', y: 0, width: 10, height: 10 } }],
    ['NaN', { area: { x: NaN, y: 0, width: 10, height: 10 } }],
    ['only unknown nodes', { nodes: ['nope'] }],
    ['only a VIA point', { nodes: ['via'] }],
  ])('not drawn: %s', (_, extra) => {
    expect(layoutZone({ id: 'z', label: 'Z', ...(extra as Partial<Zone>) }, ctx())).toBeNull();
  });

  test('colors: a saved color is kept, a bad one falls back; fill defaults to none', () => {
    expect(layoutZone({ id: 'z', label: 'Z', nodes: ['a'] }, ctx())).toMatchObject({ color: '#123456', fill: 'none' });
    expect(
      layoutZone({ id: 'z', label: 'Z', nodes: ['a'], style: { color: '#ff0000', fill: 'rgba(0, 0, 0, 0.2)' } }, ctx())
    ).toMatchObject({ color: '#ff0000', fill: 'rgba(0, 0, 0, 0.2)' });
    expect(layoutZone({ id: 'z', label: 'Z', nodes: ['a'], style: { color: 'x;}' } }, ctx())!.color).toBe('#123456');
  });

  test('the dashboard link is sanitized', () => {
    expect(layoutZone({ id: 'z', label: 'Z', nodes: ['a'], dashboardLink: '/d/abc' }, ctx())!.link).toBe('/d/abc');
    expect(layoutZone({ id: 'z', label: 'Z', nodes: ['a'], dashboardLink: 'javascript:alert(1)' }, ctx())!.link).toBe(
      ''
    );
  });
});

describe('label placement among obstacles', () => {
  const place = (obstacles: Box[]) => {
    const wm = mapWith('#111217');
    wm.zones = [{ id: 'z', label: 'Z', nodes: ['a'], padding: 10 }];
    const c = ctx(wm);
    return layoutZones({ ...c, theme: dark, obstacles: () => obstacles })[0];
  };

  test('a clear corner is taken when the preferred one is covered', () => {
    // Everything left of x = 120 is covered: the top-left corner is, the
    // top-right one isn't.
    const z = place([{ x1: -1000, y1: -1000, x2: 120, y2: 1000 }]);
    expect(z.labelAnchor).toBe('end');
    expect(z.labelY).toBeLessThan(110);
  });

  test('with no clear spot, the least covered one', () => {
    // Everything left of x = 145 is covered, which leaves only a sliver of
    // the right-hand corners free.
    const z = place([{ x1: -1000, y1: -1000, x2: 145, y2: 1000 }]);
    expect(z.labelAnchor).toBe('end');
  });

  // Every corner's own spot is covered, and a line out every corner is clear.
  describe('with every corner covered', () => {
    const wm = mapWith('#111217');
    wm.zones = [{ id: 'z', label: 'Z', nodes: ['a'], padding: 10 }];
    const c = ctx(wm);
    const [zone] = wm.zones;
    const spot = (labelPosition: (typeof ZONE_LABEL_POSITIONS)[number], stack?: number) =>
      layoutZone(zone, c, { labelPosition, stack })!.labelBox!;
    const corners = ZONE_LABEL_POSITIONS.map((p) => spot(p));

    test('a label is stacked at its own corner first', () => {
      const [z] = layoutZones({ ...c, theme: dark, obstacles: () => corners });
      expect(z.labelBox).toEqual(spot('top-left', 1));
    });

    test('with its own corner covered on every line, it is stacked at the next corner with room', () => {
      const ownLines = { ...spot('top-left'), y1: -1000 };
      const [z] = layoutZones({ ...c, theme: dark, obstacles: () => [...corners, ownLines] });
      expect(z.labelBox).toEqual(spot('top-right', 1));
    });
  });

  // Rack A and Rack B take the top corners of an 80 px strip; a node at
  // x = 30–34 splits the row between them into a sliver on its left (20–28)
  // and a wider gap on its right (36–60). Something under the row, off the
  // label's line, takes none of that room.
  test.each([
    ['', []],
    [', with a node under the row', [{ x1: 36, y1: 27, x2: 60, y2: 30 }]],
  ])('a crowded fixed area’s label goes in the widest free gap on its row, not the first%s', (_, under: Box[]) => {
    const wm = mapWith('#111217');
    wm.zones = ['Rack A', 'Rack B', 'Rack C'].map((label, i) => ({
      id: `r${i}`,
      label,
      nodes: [],
      area: { x: 0, y: 0, width: 80, height: 30 },
    }));
    const [a, b, c] = layoutZones({
      ...ctx(wm),
      theme: dark,
      obstacles: () => [{ x1: 30, y1: 0, x2: 34, y2: 30 }, ...under],
    });
    expect(a.labelBox!.x2).toBeLessThan(30);
    expect(b.labelBox!.x1).toBeGreaterThan(34);
    expect(c.labelHidden).toBe(false);
    expect(c.labelText).toBe('Rack C');
    expect(c.labelBox!.x1).toBeGreaterThanOrEqual(34);
    expect(c.labelBox!.x2).toBeLessThanOrEqual(b.labelBox!.x1);
  });
});

describe('default color', () => {
  test.each([
    ['a dark background', '#111217', dark, ZONE_COLOR_ON_DARK],
    ['a light background', '#ffffff', dark, ZONE_COLOR_ON_LIGHT],
    ['a named light background', 'white', dark, ZONE_COLOR_ON_LIGHT],
    [
      'a legacy image background with a dark color',
      'image|#000000|https://example.com/bg.png',
      light,
      ZONE_COLOR_ON_DARK,
    ],
    ['a transparent background on the dark theme', 'transparent', dark, ZONE_COLOR_ON_DARK],
    ['a transparent background on the light theme', 'transparent', light, ZONE_COLOR_ON_LIGHT],
  ])('%s', (_, background, theme, expected) => {
    expect(zoneDefaultColor(mapWith(background), theme)).toBe(expected);
  });

  test('both defaults read as text on the theme backgrounds they are picked for', () => {
    expect(colorManipulator.getContrastRatio(ZONE_COLOR_ON_DARK, dark.colors.background.primary)).toBeGreaterThan(6);
    expect(colorManipulator.getContrastRatio(ZONE_COLOR_ON_LIGHT, light.colors.background.primary)).toBeGreaterThan(6);
  });
});

// The chip behind a label is the background as it shows: a see-through map
// background lets the panel through, and a zone's fill is laid over that.
describe('the label chip’s color', () => {
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const over = (top: number[], alpha: number, under: number[]) =>
    `rgb(${top.map((c, i) => Math.round(c * alpha + under[i] * (1 - alpha))).join(', ')})`;
  const panel = dark.colors.background.primary;

  test('the dark theme’s panel background is a plain hex here', () => {
    expect(panel).toMatch(/^#[0-9a-f]{6}$/i);
  });

  test.each([
    ['the color picker’s Transparent, an 8-digit hex', '#00000000'],
    ['a 4-digit hex with no alpha', '#0000'],
    ['the transparent keyword', 'transparent'],
    ['an rgba() with no alpha', 'rgba(0, 0, 0, 0)'],
    ['a legacy image background over the picker’s Transparent', 'image|#00000000|https://example.com/bg.png'],
  ])('%s shows the panel behind it', (_, background) => {
    expect(zoneChipColor(mapWith(background), dark)).toBe(panel);
  });

  test.each([
    ['an rgba() at half', 'rgba(255, 255, 255, 0.5)', 0.5],
    ['an 8-digit hex at half', '#ffffff80', 0x80 / 255],
    ['a 4-digit hex at a third', '#fff5', 0x55 / 255],
  ])('%s is laid over the panel', (_, background, alpha) => {
    expect(zoneChipColor(mapWith(background), dark)).toBe(over([255, 255, 255], alpha, rgb(panel)));
  });

  test('an opaque background is the chip as saved', () => {
    expect(zoneChipColor(mapWith('#ffffff'), dark)).toBe('#ffffff');
    expect(zoneChipColor(mapWith('#112233ff'), dark)).toBe('#112233ff');
  });

  test.each([
    ['the color picker’s Transparent', '#00000000'],
    ['the transparent keyword', 'transparent'],
  ])('a filled zone over %s tints the panel, not black', (_, background) => {
    const wm = mapWith(background);
    wm.zones = [{ id: 'z', label: 'Z', nodes: ['a', 'b'], style: { fill: 'rgba(80, 120, 200, 0.5)' } }];
    const [z] = layoutZones({ ...ctx(wm), theme: dark });
    expect(z.chipColor).toBe(over([80, 120, 200], 0.5, rgb(panel)));
  });

  test('an 8-digit hex fill is laid over at its own alpha', () => {
    const wm = mapWith('#ffffff');
    wm.zones = [{ id: 'z', label: 'Z', nodes: ['a', 'b'], style: { fill: '#5078c840' } }];
    const [z] = layoutZones({ ...ctx(wm), theme: dark });
    expect(z.chipColor).toBe(over([80, 120, 200], 0x40 / 255, [255, 255, 255]));
  });

  test('colorOver keeps what both colors let through', () => {
    expect(colorOver('rgba(80, 120, 200, 0.5)', '#ffffff')).toBe('rgb(168, 188, 228)');
    // Over nothing, the top color as it is.
    expect(colorOver('rgba(80, 120, 200, 0.5)', '#00000000')).toBe('rgba(80, 120, 200, 0.5)');
    // Half red over half blue: three quarters opaque, two parts red to one blue.
    expect(colorOver('rgba(255, 0, 0, 0.5)', 'rgba(0, 0, 255, 0.5)')).toBe('rgba(170, 0, 85, 0.75)');
    // A transparent top leaves the color under it.
    expect(colorOver('#00000000', '#336699')).toBe('rgb(51, 102, 153)');
  });
});

// The legends are HTML over the map; their boxes come back in map units.
describe('the legend boxes zone labels keep clear of', () => {
  const html = (testid: string, rect: { left: number; top: number; width: number; height: number }) => {
    const el = document.createElement('div');
    el.dataset.testid = testid;
    el.getBoundingClientRect = () =>
      ({
        ...rect,
        x: rect.left,
        y: rect.top,
        right: rect.left + rect.width,
        bottom: rect.top + rect.height,
      }) as DOMRect;
    return el;
  };
  // Screen pixels are map units, shifted by (10, 20).
  const map = { a: 1, d: 1, e: 10, f: 20 };
  const box = (left: number, top: number, width: number, height: number) => ({
    x1: left - 10,
    y1: top - 20,
    x2: left - 10 + width,
    y2: top - 20 + height,
  });

  test('a stack of color scale blocks counts as its column, not block by block', () => {
    const container = document.createElement('div');
    const stack = html('color-scale-stack', { left: 20, top: 30, width: 120, height: 200 });
    // The second block is scrolled out of the column, below it.
    stack.append(
      html('color-scale', { left: 20, top: 30, width: 120, height: 150 }),
      html('color-scale', { left: 20, top: 190, width: 100, height: 150 })
    );
    container.append(stack, html('status-legend', { left: 400, top: 30, width: 80, height: 40 }));
    expect(overlayMapBoxes(container, map)).toEqual([box(20, 30, 120, 200), box(400, 30, 80, 40)]);
  });

  test('without a stack, each legend block counts on its own', () => {
    const container = document.createElement('div');
    container.append(
      html('color-scale', { left: 20, top: 30, width: 120, height: 150 }),
      html('animation-legend', { left: 300, top: 400, width: 90, height: 30 }),
      // Not rendered: no box.
      html('status-legend', { left: 0, top: 0, width: 0, height: 0 })
    );
    expect(overlayMapBoxes(container, map)).toEqual([box(20, 30, 120, 150), box(300, 400, 90, 30)]);
  });

  test('screen pixels come back in map units, each way by its own scale', () => {
    // 2 screen px per map unit across and 4 down, the map's corner at (10, 20).
    const container = document.createElement('div');
    container.append(html('color-scale', { left: 30, top: 60, width: 120, height: 200 }));
    expect(overlayMapBoxes(container, { a: 2, d: 4, e: 10, f: 20 })).toEqual([{ x1: 10, y1: 10, x2: 70, y2: 60 }]);
  });

  test('nothing while the map is not on screen', () => {
    const container = document.createElement('div');
    container.append(html('color-scale', { left: 30, top: 60, width: 120, height: 200 }));
    expect(overlayMapBoxes(container, null)).toEqual([]);
    expect(overlayMapBoxes(null, map)).toEqual([]);
  });
});

describe('saved shapes', () => {
  test('readZones keeps objects with a string id', () => {
    const wm = {
      zones: [null, 3, 'x', { label: 'no id' }, { id: 1 }, { id: 'ok', label: 'OK' }],
    } as unknown as Weathermap;
    expect(readZones(wm)).toEqual([{ id: 'ok', label: 'OK' }]);
    expect(readZones({ zones: 'nope' } as unknown as Weathermap)).toEqual([]);
    expect(readZones(undefined)).toEqual([]);
  });

  test('zoneArea needs four finite numbers and a positive size', () => {
    expect(zoneArea({ id: 'z', label: '', area: { x: 1, y: 2, width: 3, height: 4 } })).toEqual({
      x1: 1,
      y1: 2,
      x2: 4,
      y2: 6,
    });
    expect(zoneArea({ id: 'z', label: '', area: { x: 1, y: 2, width: -3, height: 4 } })).toBeNull();
  });

  test('line styles', () => {
    expect(zoneDash('dashed')).toEqual({ dasharray: '8 6' });
    expect(zoneDash('dotted')).toEqual({ dasharray: '1 5', linecap: 'round' });
    expect(zoneDash('solid')).toEqual({});
  });
});

describe('accessible names', () => {
  test.each([
    ['FTTH', 3, false, true, 'Zone FTTH, 3 nodes, down'],
    ['FTTH', 1, false, false, 'Zone FTTH, 1 node'],
    ['  Main\n campus ', 0, true, false, 'Zone Main campus'],
    ['', 2, false, false, 'Unlabelled zone, 2 nodes'],
  ])('%j', (label, count, fixed, down, expected) => {
    expect(zoneName(label, count, fixed, down)).toBe(expected);
  });
});

describe('the editor’s fit box', () => {
  test('is the box the panel draws for a fit zone, in whole pixels', () => {
    const wm = handleVersionedStateUpdates(getData(fakeTheme), fakeTheme);
    wm.nodes.push({ ...generateBasicNode('Far', [500, 500], fakeTheme), id: 'far' });
    const box = editorZoneBox({ id: 'z', label: 'Z', nodes: [wm.nodes[0].id, 'far'] }, wm, dark)!;
    expect(Object.values(box).every(Number.isInteger)).toBe(true);
    // Node A is centred at (200, 300) and Far at (500, 500).
    expect(box.x).toBeLessThan(200 - 24);
    expect(box.x + box.width).toBeGreaterThan(500 + 24);
    expect(box.y).toBeLessThan(300 - LINE);
    expect(box.y + box.height).toBeGreaterThan(500 + 24);
    expect(editorZoneBox({ id: 'z', label: 'Z', nodes: ['nope'] }, wm, dark)).toBeNull();
  });

  test('without a panel, it lays out every zone, so a label stacked out of another’s way keeps its room', () => {
    const wm = handleVersionedStateUpdates(getData(fakeTheme), fakeTheme);
    const id = wm.nodes[0].id;
    wm.zones = ['A', 'B', 'C', 'D', 'E'].map((l) => ({ id: l, label: l, nodes: [id] }));
    const box = (z: string) =>
      editorZoneBox(
        wm.zones!.find((o) => o.id === z)!,
        wm,
        dark
      )!;
    // Four corners, then E is stacked a line out.
    expect(box('E').height).toBeGreaterThan(box('A').height);
    expect(box('E').width).toBe(box('A').width);
  });

  test('measures node and zone labels with variables resolved, as the panel draws them', () => {
    const wm = handleVersionedStateUpdates(getData(fakeTheme), fakeTheme);
    wm.nodes[0].label = '$name';
    const zone = { id: 'z', label: '$zone', nodes: [wm.nodes[0].id], padding: 0 };
    const raw = editorZoneBox(zone, wm, dark)!;
    // A long node label widens the node; a longer zone label widens the box further.
    const node = editorZoneBox(zone, wm, dark, (s) => s.replace('$name', 'N'.repeat(100)))!;
    expect(node.width).toBeGreaterThan(raw.width);
    const both = editorZoneBox(zone, wm, dark, (s) =>
      s.replace('$name', 'N'.repeat(100)).replace('$zone', 'Z'.repeat(300))
    )!;
    expect(both.width).toBeGreaterThanOrEqual(Math.round(300 * 1.05 + 2 * ZONE_LABEL_INSET));
  });
});
