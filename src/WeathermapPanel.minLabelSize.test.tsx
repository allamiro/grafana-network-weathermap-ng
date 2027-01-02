// Minimum Label Size (#545): node and link labels are drawn larger, in map
// units, when the map is drawn small, up to settings.fontSizing.minOnScreen
// on screen, where they have room.
//
// The map is an SVG fitted to the panel: a 600 x 600 map in a 400 x 240 panel
// is drawn at 0.4, its 10 px node labels at 4 px on screen. With the setting
// on, the map is laid out as with it off, every label at its own size; then
// each label grows toward the font that draws it at the minimum on screen
// (rounded up to a quarter of a map unit), and its node's box or its pill
// grows with it, as far as it can without adding an overlap or a clip the
// map does not have with the setting off. A label with room for part of the
// way takes the largest size that fits; one with no room at all is drawn at
// its own size, where it is with the setting off. With the setting off
// (absent on every map saved before it) nothing changes, at any panel size.
import React from 'react';
import { dateTime, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { act, fireEvent, render } from '@testing-library/react';
import { locationService } from '@grafana/runtime';
import { WeathermapPanel } from './WeathermapPanel';
import * as labelGrowthModule from './labelGrowth';
import { Anchor, SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { generateBasicNode, handleVersionedStateUpdates } from './utils';
import { drawnLabels, measureTextLikeABrowser, overlapsAndClips, shownRegion } from './test/labelGeometry';
import { portLabelLines, TOLERANCE_PX } from './test/labelBoxes';
import { randomMap, randomMapProps } from './test/smallRandomMaps';
import { TREE_PANEL_12X8, treeDemoFrames, treeDemoMap } from './test/minLabelTreeMap';

// Text measured as a browser does, about 0.55 em a character, so a larger
// font makes a wider label, as on screen.
measureTextLikeABrowser();

// growLabels as it is, counted: how often the panel works the sizes out.
jest.mock('./labelGrowth', () => {
  const actual = jest.requireActual('./labelGrowth');
  return { ...actual, growLabels: jest.fn(actual.growLabels) };
});

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const panelProps = (wm: Weathermap, width: number, height: number, onOptionsChange = jest.fn()) =>
  ({
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', values: [1000, 2000] },
            { name: 'Value', values: [1e6, 2e6], config: { displayNameFromDS: 'traffic' } },
          ],
        }),
      ],
      timeRange,
    },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width,
    height,
    onOptionsChange,
  }) as unknown as PanelProps<SimpleOptions>;

// The testData map: Node A and Node B 200 apart on a 600 x 600 Viewbox, one
// link between them with port labels and a value on each side. Drawn small,
// its labels are crowded: there is little room for them to grow.
const baseMap = (minOnScreen?: unknown, ...edits: Array<(wm: Weathermap) => void>) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  if (minOnScreen !== undefined) {
    (wm.settings.fontSizing as Record<string, unknown>).minOnScreen = minOnScreen;
  }
  wm.links[0].sides.A.query = 'traffic';
  wm.links[0].sides.Z.query = 'traffic';
  wm.links[0].sides.A.portLabel = 'Gi0/1';
  wm.links[0].sides.Z.portLabel = 'Gi0/2';
  edits.forEach((edit) => edit(wm));
  return wm;
};

// The same with room: a 1000 x 600 Viewbox, the nodes 800 apart. In a
// 400 x 240 panel it is drawn at 0.4, and every label has room to grow to the
// minimum, 22.5 units.
const roomyMap = (minOnScreen?: unknown, ...edits: Array<(wm: Weathermap) => void>) =>
  baseMap(
    minOnScreen,
    (wm) => {
      wm.settings.panel.panelSize = { width: 1000, height: 600 };
      wm.nodes[0].position = [100, 300];
      wm.nodes[1].position = [900, 300];
      wm.links[0].nodes[0].position = [100, 300];
      wm.links[0].nodes[1].position = [900, 300];
    },
    ...edits
  );

const renderPanel = (wm: Weathermap, width: number, height: number, onOptionsChange = jest.fn()) => {
  const utils = render(<WeathermapPanel {...panelProps(wm, width, height, onOptionsChange)} />);
  const svg = () => utils.container.querySelector('svg[id^="nw-"]') as SVGSVGElement;
  return { ...utils, svg, onOptionsChange };
};

const fontOf = (el: Element | null | undefined) => parseFloat(el?.getAttribute('font-size') ?? 'NaN');
const num = (el: Element, attr: string) => parseFloat(el.getAttribute(attr) ?? 'NaN');

// What is drawn for each label: font sizes, and the node box and pill sizes.
const drawn = (svg: SVGSVGElement) => {
  const nodeText = (label: string) =>
    Array.from(svg.querySelectorAll('text')).find((t) => t.textContent === label) as SVGTextElement;
  const nodeRect = (label: string) => nodeText(label).closest('g')!.querySelector(':scope > rect')!;
  const pills = Array.from(svg.querySelectorAll('[data-testid="link-value-label"]'));
  const port = (text: string) => Array.from(svg.querySelectorAll('text')).find((t) => t.textContent === text);
  return {
    nodeFont: (label: string) => fontOf(nodeText(label)),
    nodeBox: (label: string) => ({ width: num(nodeRect(label), 'width'), height: num(nodeRect(label), 'height') }),
    valueFonts: pills.map((g) => fontOf(g.querySelector('text'))),
    pillHeights: pills.map((g) => num(g.querySelector('rect')!, 'height')),
    portFonts: ['Gi0/1', 'Gi0/2'].map((t) => fontOf(port(t))),
  };
};

// What the map draws: the svg's own markup, without the overlays around it
// (the legends and the timestamp are HTML and have their own panel-size
// rules) and without its width and height, which follow the panel.
const mapMarkup = (svg: SVGSVGElement) => {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.removeAttribute('width');
  clone.removeAttribute('height');
  return clone.outerHTML.replace(/wm-1-[A-Za-z0-9_-]+?-/g, 'wm-');
};

describe('off: maps saved before the option render exactly as before (#545)', () => {
  // A 600 x 600 map: 0.4 in 400 x 240 (the #720 case), 0.25 in a 150 x 150
  // panel, 1.5 in 900 x 900.
  test.each([
    ['absent (every map saved before 1.8.3)', undefined],
    ['0', 0],
    ['negative', -4],
    ['not a number', 'nine'],
    ['null', null],
  ])('%s: the labels are drawn at their own size at any scale', (_name, setting) => {
    const sizes: Array<[number, number]> = [
      [150, 150],
      [400, 240],
      [900, 900],
    ];
    const markups = sizes.map(([w, h]) => {
      const { svg, unmount } = renderPanel(baseMap(setting), w, h);
      const d = drawn(svg());
      expect(d.nodeFont('Node A')).toBe(10);
      expect(d.valueFonts).toEqual([7, 7]);
      expect(d.portFonts).toEqual([7, 7]);
      const markup = mapMarkup(svg());
      unmount();
      return markup;
    });
    // The map itself is the same markup at every size: only the svg's size
    // follows the panel.
    expect(new Set(markups).size).toBe(1);
  });
});

describe('on: where there is room, labels are drawn at the minimum (#545)', () => {
  test('a map drawn at 0.4 in a 400 x 240 panel: 9 px on screen is a 22.5 font', () => {
    const { svg } = renderPanel(roomyMap(9), 400, 240);
    const d = drawn(svg());
    expect(d.nodeFont('Node A')).toBe(22.5);
    expect(d.nodeFont('Node B')).toBe(22.5);
    expect(d.valueFonts).toEqual([22.5, 22.5]);
    expect(d.portFonts).toEqual([22.5, 22.5]);
    // On screen: 22.5 x 0.4 = 9 px.
    expect(d.nodeFont('Node A') * 0.4).toBeCloseTo(9, 9);
  });

  test('node boxes and value pills grow with their labels', () => {
    const off = renderPanel(roomyMap(undefined), 400, 240);
    const before = drawn(off.svg());
    off.unmount();
    const { svg } = renderPanel(roomyMap(9), 400, 240);
    const after = drawn(svg());
    // Node box: label width (0.55 em a character) and font + padding high.
    const pad = getData(theme).nodes[0].padding;
    expect(after.nodeBox('Node A')).toEqual({
      width: 'Node A'.length * 0.55 * 22.5 + 2 * pad.horizontal,
      height: 22.5 + 2 * pad.vertical,
    });
    expect(after.nodeBox('Node A').width).toBeGreaterThan(before.nodeBox('Node A').width);
    // A pill is two fonts high.
    expect(before.pillHeights).toEqual([14, 14]);
    expect(after.pillHeights).toEqual([45, 45]);
  });

  test('node labels already at the minimum are left alone while link labels grow', () => {
    // Scale 1: node labels (10) are 10 px on screen; link labels (7) are
    // 7 px, below 9: drawn at 9.
    const off = renderPanel(roomyMap(undefined), 1000, 600);
    const before = drawn(off.svg());
    off.unmount();
    const { svg } = renderPanel(roomyMap(9), 1000, 600);
    const d = drawn(svg());
    expect(d.nodeFont('Node A')).toBe(10);
    expect(d.nodeBox('Node A')).toEqual(before.nodeBox('Node A'));
    expect(d.valueFonts).toEqual([9, 9]);
    expect(d.portFonts).toEqual([9, 9]);
  });

  test.each([
    // Link labels (7) meet 9 px from scale 9 / 7 = 1.29 up.
    [772, 772],
    [800, 800],
    [1600, 900],
  ])('at %i x %i, where every label already meets the minimum, the map is drawn exactly as with it off', (w, h) => {
    const off = renderPanel(baseMap(undefined), w, h);
    const before = mapMarkup(off.svg());
    off.unmount();
    const { svg } = renderPanel(baseMap(9), w, h);
    expect(mapMarkup(svg())).toBe(before);
  });

  test('a node with its own larger font keeps it; one with a smaller own font is raised', () => {
    const { svg } = renderPanel(
      roomyMap(9, (wm) => {
        wm.nodes[0].fontSize = 30;
        wm.nodes[1].fontSize = 12;
      }),
      400,
      240
    );
    const d = drawn(svg());
    expect(d.nodeFont('Node A')).toBe(30);
    expect(d.nodeFont('Node B')).toBe(22.5);
  });

  test('zoomed out, the map is drawn smaller and the floor follows: zoom scale 2 shows 1.44 times as much', () => {
    const { svg } = renderPanel(
      roomyMap(9, (wm) => (wm.settings.panel.zoomScale = 2)),
      1000,
      600
    );
    // Scale 1 / 1.44: 9 x 1.44 = 12.96, up to 13.
    expect(drawn(svg()).nodeFont('Node A')).toBe(13);
  });

  test("a viewer's own zoom moves the floor too, and back", () => {
    const { svg, onOptionsChange } = renderPanel(
      roomyMap(9, (wm) => (wm.settings.panel.viewZoomPan = true)),
      1000,
      600
    );
    expect(drawn(svg()).nodeFont('Node A')).toBe(10);
    fireEvent.wheel(svg(), { deltaY: 100 });
    fireEvent.wheel(svg(), { deltaY: 100 });
    expect(drawn(svg()).nodeFont('Node A')).toBe(13);
    fireEvent.wheel(svg(), { deltaY: -100 });
    fireEvent.wheel(svg(), { deltaY: -100 });
    expect(drawn(svg()).nodeFont('Node A')).toBe(10);
    // A viewer's zoom is never saved, and neither is a font.
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('resizing the panel moves the floor, and a panel big enough again draws the map as saved', () => {
    const wm = roomyMap(9);
    const onOptionsChange = jest.fn();
    const { svg, rerender } = renderPanel(wm, 1500, 900, onOptionsChange);
    const big = mapMarkup(svg());
    rerender(<WeathermapPanel {...panelProps(wm, 400, 240, onOptionsChange)} />);
    expect(drawn(svg()).nodeFont('Node A')).toBe(22.5);
    rerender(<WeathermapPanel {...panelProps(wm, 500, 300, onOptionsChange)} />);
    // Scale 0.5: 18.
    expect(drawn(svg()).nodeFont('Node A')).toBe(18);
    expect(drawn(svg()).valueFonts).toEqual([18, 18]);
    rerender(<WeathermapPanel {...panelProps(wm, 1500, 900, onOptionsChange)} />);
    expect(mapMarkup(svg())).toBe(big);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('the sizes are worked out once for a view of the map, not again on a hover or a render', () => {
    const grow = labelGrowthModule.growLabels as jest.Mock;
    grow.mockClear();
    const props = panelProps(roomyMap(9), 400, 240);
    const { container, rerender } = render(<WeathermapPanel {...props} />);
    const calls = grow.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    // A hover redraws the panel (the link's tooltip); the same props again
    // redraw it too.
    const pill = container.querySelector('[data-testid="link-value-label"]')!;
    fireEvent.mouseMove(pill, { clientX: 10, clientY: 10 });
    fireEvent.mouseOut(pill);
    rerender(<WeathermapPanel {...props} />);
    expect(grow.mock.calls.length).toBe(calls);
    // A new view (the panel resized) works them out again.
    rerender(<WeathermapPanel {...{ ...props, width: 500, height: 300 }} />);
    expect(grow.mock.calls.length).toBeGreaterThan(calls);
  });
});

// The rule (#545): the minimum never adds an overlap or a clip the map does
// not have with it off. Overlaps and clips are read back from the drawn svg
// (test/labelGeometry): every node box, value pill and port label, in map
// units, and the part of the map the panel shows.
describe('the minimum never adds an overlap or a clip (#545)', () => {
  const treeAt = async (minOnScreen: number | undefined, width: number, height: number) => {
    const wm = treeDemoMap(minOnScreen);
    const props = {
      ...panelProps(wm, width, height),
      data: { state: LoadingState.Done, series: treeDemoFrames(), timeRange },
    } as unknown as PanelProps<SimpleOptions>;
    const utils = render(<WeathermapPanel {...props} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    return utils.container.querySelector('svg[id^="nw-"]') as SVGSVGElement;
  };

  // The screenshots' map in a default 12 x 8 dashboard panel: drawn at 0.397,
  // where 9 px is a 22.75 font. Five links in 238 px of height leave room
  // for some labels to reach it and others only part of the way.
  test('the tree map in a 12 x 8 panel: no two pills overlap, no port label crosses a pill, nothing is cut off', async () => {
    const svg = await treeAt(9, TREE_PANEL_12X8.width, TREE_PANEL_12X8.height);
    const labels = drawnLabels(svg);
    const { overlaps, clipped } = overlapsAndClips(svg);
    // The guards: drawn at 0.397, every label is there, and the minimum
    // applies: nearly every label grew, toward 22.75 and never past it.
    expect(svg.getAttribute('viewBox')).toBe('0 0 600 600');
    expect(TREE_PANEL_12X8.height / 600).toBeCloseTo(0.397, 3);
    expect(labels.map((l) => l.key.split(':')[0])).toEqual([
      ...Array(6).fill('node'),
      ...Array(10).fill('value'),
      ...Array(10).fill('port'),
    ]);
    expect(Math.max(...labels.map((l) => l.fs))).toBeLessThanOrEqual(22.75);
    // The largest of each kind: the node labels reach 20.25, and a value
    // label and a port label the full 22.75. A link's pills grow together and stay
    // clear of the halves of its arrowheads by the tips (#722). They keep
    // out of the room between another link's port label and its line
    // (#722: growing into it, a pill cut port label Gi1/0/2 off its line).
    // The nodes take the first half of their growth before the labels they
    // carry grow (FIRST_LEVELS, #722), and are held to 1.25 times the
    // smallest of them. A value or port label is held to those of its own
    // link only, so the links with room reach the full size here. (Held over
    // the whole map, as up to 1.8.20, they stopped at 11.5 and 9: Te1/1,
    // above dist-sw-01, has little room and held them all.)
    const largest = (kind: string) => Math.max(...labels.filter((l) => l.key.startsWith(kind)).map((l) => l.fs));
    expect([largest('node'), largest('value'), largest('port')]).toEqual([20.25, 22.75, 22.75]);
    expect(labels.filter((l) => l.fs > (l.key.startsWith('node') ? 10 : 7)).length).toBeGreaterThan(20);
    const pillPairs = overlaps.filter((p) => /^value:\d+\|value:\d+$/.test(p));
    const portOnPill = overlaps.filter((p) => /value:\d+\|port:\d+|port:\d+\|value:\d+/.test(p));
    expect(pillPairs).toEqual([]);
    expect(portOnPill).toEqual([]);
    expect(clipped).toEqual([]);
    // Nothing else either: no node covers a label or another node.
    expect(overlaps).toEqual([]);
    // And no pill comes between a port label and its line (#722).
    expect(
      portLabelLines(svg)
        .filter((l) => l.between > TOLERANCE_PX)
        .map((l) => l.key)
    ).toEqual([]);
  });

  // Labels are evened out (EVEN_SPREAD): node labels over the whole map, and
  // the value labels and the port labels of a link with each other. Those of
  // another link may be larger: one with no room does not hold back the rest
  // of the map (#722).
  test('the tree map in a 12 x 8 panel: node labels, and the labels of a link, are within 1.25 times the smallest', async () => {
    expect(labelGrowthModule.EVEN_SPREAD).toBe(1.25);
    const labels = drawnLabels(await treeAt(9, TREE_PANEL_12X8.width, TREE_PANEL_12X8.height));
    for (const [kind, own] of [
      ['node', 10],
      ['value', 7],
      ['port', 7],
    ] as const) {
      const grown = labels.filter((l) => l.key.startsWith(kind) && l.fs > own).map((l) => l.fs);
      // The guard: most of each kind grew.
      expect(grown.length).toBeGreaterThan(labels.filter((l) => l.key.startsWith(kind)).length / 2);
      // Each link's A-side value label is drawn first, then each one's Z-side
      // label; a link's two port labels are drawn one after the other.
      const ofKind = labels.filter((l) => l.key.startsWith(kind));
      const links = ofKind.length / 2;
      const linkAt = (n: number) => (kind === 'value' ? n % links : Math.floor(n / 2));
      const together =
        kind === 'node'
          ? [ofKind]
          : Array.from({ length: links }, (_, link) => ofKind.filter((__, n) => linkAt(n) === link));
      const spreads = together
        .map((of) => of.filter((l) => l.fs > own).map((l) => l.fs))
        .map((of) => (of.length > 0 ? Math.max(...of) / Math.min(...of) : 1));
      expect({ kind, spread: Math.max(...spreads) <= 1.25 }).toEqual({ kind, spread: true });
      // Over the whole map, only the node labels are.
      expect({ kind, all: Math.max(...grown) / Math.min(...grown) <= 1.25 }).toEqual({ kind, all: kind === 'node' });
    }
  });

  // Held to 1.25 times the smallest, the larger ones leave others room to
  // grow, and a smaller one may come out smallest: they are evened out again
  // until they are even. Stopped after four rounds, the labels of these maps
  // were left at 1.29 to 1.34 times the smallest (#722).
  // A label that may not be drawn at any size (`confined`) counts for none.
  test.each([
    [4434, 'node'],
    [6552, 'node'],
  ])('map %i of small maps drawn from a seed: its %s labels are within 1.25 times the smallest', (seed, kind) => {
    const wm = randomMap(seed, { ports: true, dense: seed % 2 === 0, minOnScreen: 9 });
    render(<WeathermapPanel {...randomMapProps(wm, [400, 640, 900][seed % 3], [240, 400, 560][seed % 3])} />);
    const growLabels = jest.mocked(labelGrowthModule.growLabels);
    const [items] = growLabels.mock.calls[growLabels.mock.calls.length - 1];
    const { sizes } = growLabels.mock.results[growLabels.mock.results.length - 1].value as { sizes: number[] };
    const grown = items.flatMap((it, k) => (it.kind === kind && !it.confined && sizes[k] > it.own ? [sizes[k]] : []));
    // The guards: several grew, and some not as far as others.
    expect(grown.length).toBeGreaterThan(2);
    expect(Math.max(...grown)).toBeGreaterThan(Math.min(...grown));
    expect(Math.max(...grown) / Math.min(...grown)).toBeLessThanOrEqual(1.25);
  });

  test.each([
    ['a default 12 x 8 panel', TREE_PANEL_12X8.width, TREE_PANEL_12X8.height],
    ['a narrow panel', 411, 448],
    ['a tiny panel', 150, 120],
  ])('the tree map in %s: what overlaps or is cut off with it on also is with it off', async (_name, w, h) => {
    const off = overlapsAndClips(await treeAt(undefined, w, h));
    const on = overlapsAndClips(await treeAt(9, w, h));
    expect(on.overlaps.filter((p) => !off.overlaps.includes(p))).toEqual([]);
    expect(on.clipped.filter((k) => !off.clipped.includes(k))).toEqual([]);
  });

  // Node A and Node B 80 apart, no links: at the minimum their boxes would
  // meet. Each grows until one more step would bring it within a screen
  // pixel of the other.
  test('a label with room for part of the way takes the largest size that fits', () => {
    const twoNodes = (minOnScreen?: number) =>
      baseMap(minOnScreen, (wm) => {
        wm.links = [];
        wm.nodes[0].position = [260, 300];
        wm.nodes[1].position = [340, 300];
      });
    const { svg } = renderPanel(twoNodes(9), 400, 240);
    const d = drawn(svg());
    const [a, b] = drawnLabels(svg()).map((l) => l.shapes[0]);
    expect(d.nodeFont('Node A')).toBeGreaterThan(10);
    expect(d.nodeFont('Node A')).toBeLessThan(22.5);
    expect(d.nodeFont('Node B')).toBeGreaterThan(10);
    expect(d.nodeFont('Node B')).toBeLessThan(22.5);
    // A screen pixel (2.5 units at 0.4) apart, or a little more: one more
    // step (0.25 of font, 0.4125 more box on each side) would close it.
    const gap = b.cx - b.hw - (a.cx + a.hw);
    expect(gap).toBeGreaterThanOrEqual(2.5 - 1e-9);
    expect(gap).toBeLessThan(2.5 + 0.4125);
  });

  // The testData map with its nodes 130 apart, drawn at 0.4: its pills are
  // by the link's arrowheads, and its nodes a few units from its port
  // labels. Neither the pills nor those nodes have room to grow there
  // (#722). A third node, on its own below them, has, and so have the port
  // labels, above the line: once the pills have grown as far as they can,
  // the port labels grow on, as far as they have room (held to 1.25 times
  // the pills beside them for good, they stayed at 8.75, #722).
  test('a label with no room is drawn at its own size, where it is with the minimum off', () => {
    const crowded = (minOnScreen?: unknown) =>
      baseMap(minOnScreen, (wm) => {
        const [x, y] = wm.nodes[0].position;
        wm.nodes[1].position = [x + 130, y];
        wm.links[0].nodes[0].position = [x, y];
        wm.links[0].nodes[1].position = [x + 130, y];
        const alone = generateBasicNode('Node C', [300, 500], theme);
        alone.id = 'alone';
        wm.nodes.push(alone);
      });
    const off = renderPanel(crowded(undefined), 400, 240);
    const before = drawnLabels(off.svg());
    const markupOf = (svg: SVGSVGElement) =>
      [
        ...Array.from(svg.querySelectorAll('g[display="inline"][cursor]')),
        ...Array.from(svg.querySelectorAll('[data-testid="link-value-label"]')),
        ...Array.from(svg.querySelectorAll('g[transform*="rotate"]')),
      ].map((el) => el.outerHTML);
    const offMarkup = markupOf(off.svg());
    off.unmount();
    const { svg } = renderPanel(crowded(9), 400, 240);
    const after = drawnLabels(svg());
    const onMarkup = markupOf(svg());
    const kept = after.filter((l, i) => l.fs === before[i].fs);
    // The guard: the minimum applies, and most labels had no room.
    const grown = after.filter((l, i) => l.fs > before[i].fs);
    expect(grown.map((l) => l.text)).toEqual(['Node C', 'Gi0/1', 'Gi0/2']);
    expect(grown.slice(1).map((l) => l.fs)).toEqual([11.5, 10.75]);
    expect(kept.map((l) => l.text)).toEqual(['Node A', 'Node B', '2  Mb/s', '2  Mb/s']);
    // Each label kept at its own size is drawn exactly as with the minimum off.
    after.forEach((l, i) => {
      if (l.fs === before[i].fs) {
        expect(l.shapes).toEqual(before[i].shapes);
      }
    });
    expect(onMarkup.filter((m) => offMarkup.includes(m))).toHaveLength(kept.length);
  });

  // A node near the top of the map: at the minimum its box would cross the
  // map's edge; it grows only as far as the edge.
  test('a label grows only as far as the map edge', () => {
    const nearTop = (minOnScreen?: number) =>
      roomyMap(minOnScreen, (wm) => {
        wm.nodes[0].position = [300, 12];
      });
    const { svg } = renderPanel(nearTop(9), 400, 240);
    const region = shownRegion(svg());
    const nodeA = drawnLabels(svg()).find((l) => l.text === 'Node A')!;
    expect(region.y1).toBeCloseTo(0, 9);
    expect(nodeA.fs).toBeGreaterThan(10);
    expect(nodeA.fs).toBeLessThan(22.5);
    expect(nodeA.shapes[0].cy - nodeA.shapes[0].hh).toBeGreaterThanOrEqual(0);
    expect(overlapsAndClips(svg()).clipped).toEqual([]);
    // Node B has room for the minimum, but node labels are kept within
    // EVEN_SPREAD (1.25) of the smallest that grew: 1.25 x Node A's.
    expect(drawn(svg()).nodeFont('Node B')).toBe(Math.floor((nodeA.fs * 1.25) / 0.25) * 0.25);
  });

  // At 400 x 240 the 1000 x 600 map fills the panel; at 600 x 240 it is
  // drawn at the same scale with 250 units of the panel either side of it, so
  // a node at its left edge has room there.
  test('a wider panel at the same scale gives a label at the map edge the room beside it', () => {
    const atLeft = roomyMap(9, (wm) => {
      wm.nodes[0].position = [30, 300];
      wm.links[0].nodes[0].position = [30, 300];
    });
    const props = panelProps(atLeft, 400, 240);
    const { container, rerender } = render(<WeathermapPanel {...props} />);
    const nodeA = () => drawn(container.querySelector('svg[id^="nw-"]') as SVGSVGElement).nodeFont('Node A');
    expect(nodeA()).toBeLessThan(22.5);
    rerender(<WeathermapPanel {...{ ...props, width: 600 }} />);
    expect(nodeA()).toBe(22.5);
  });

  test('a label already cut off by the edge at its own size stays as it is', () => {
    const overTop = (minOnScreen?: number) =>
      roomyMap(minOnScreen, (wm) => {
        wm.nodes[0].position = [300, 5];
      });
    const off = renderPanel(overTop(undefined), 400, 240);
    const before = drawnLabels(off.svg()).find((l) => l.text === 'Node A')!;
    expect(overlapsAndClips(off.svg()).clipped).toEqual(['node:0']);
    off.unmount();
    const { svg } = renderPanel(overTop(9), 400, 240);
    expect(drawnLabels(svg()).find((l) => l.text === 'Node A')).toEqual(before);
    expect(overlapsAndClips(svg()).clipped).toEqual(['node:0']);
  });
});

// Zone labels (#530) keep clear of the nodes and labels around them. With
// the minimum on they keep clear of them as drawn, larger: a zone round
// Node A whose label sits just above the node at its own size moves when
// the node and its port label grow over that spot.
describe('zone labels keep clear of the grown labels (#545)', () => {
  const zoned = (minOnScreen?: number) =>
    roomyMap(minOnScreen, (wm) => {
      wm.zones = [{ id: 'rack', label: 'Rack one', area: { x: 60, y: 266, width: 300, height: 100 } }];
    });
  const chipOf = (svg: SVGSVGElement) => {
    const chip = svg.querySelector('[data-testid="zone-label-chip"]')!;
    const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((a) => num(chip, a));
    return { cx: x + w / 2, cy: y + h / 2, hw: w / 2, hh: h / 2, ux: 1, uy: 0 };
  };

  test('the zone label covers no label as drawn', () => {
    const off = renderPanel(zoned(undefined), 400, 240);
    const ownSpot = chipOf(off.svg());
    off.unmount();
    const { svg } = renderPanel(zoned(9), 400, 240);
    const labels = drawnLabels(svg());
    const hit = (chip: ReturnType<typeof chipOf>) =>
      labels.filter((l) => l.shapes.some((s) => labelGrowthModule.shapesOverlap(chip, s))).map((l) => l.text);
    // The guard: the labels grew, and at its spot with the minimum off the
    // zone label would be under one of them.
    expect(drawn(svg()).nodeFont('Node A')).toBe(22.5);
    expect(hit(ownSpot)).not.toEqual([]);
    expect(hit(chipOf(svg()))).toEqual([]);
  });
});

describe('what the floor leaves alone (#545)', () => {
  test('a hidden node label, a VIA and a node with no label keep their boxes', () => {
    const build = (minOnScreen?: number) =>
      roomyMap(minOnScreen, (wm) => {
        wm.nodes[0].showLabel = false;
        const empty = generateBasicNode('', [500, 450], theme);
        empty.id = 'no-label';
        const via = generateBasicNode('VIA', [650, 450], theme);
        via.id = 'via';
        via.isConnection = true;
        wm.nodes.push(empty, via);
      });
    const boxes = (svg: SVGSVGElement) =>
      Array.from(svg.querySelectorAll('rect'))
        .filter((r) => r.closest('[data-testid="link-value-label"]') === null)
        .map((r) => `${r.getAttribute('width')}x${r.getAttribute('height')}`);
    const off = renderPanel(build(), 400, 240);
    const before = boxes(off.svg());
    off.unmount();
    const { svg } = renderPanel(build(9), 400, 240);
    const after = boxes(svg());
    // Node B's box is the only one that grows, with the two focus outlines
    // drawn round it for keyboard users: its label is drawn. 22.5 font:
    // 6 characters of 0.55 em plus padding across, the font plus padding down.
    expect(after.filter((b, i) => b !== before[i])).toEqual(['94.25x30.5', '100.25x36.5', '104.25x40.5']);
    expect(drawn(svg()).nodeFont('Node B')).toBe(22.5);
  });

  test('with node labels hidden for the whole map, node boxes are unchanged; link labels still grow', () => {
    const hide = (wm: Weathermap) => (wm.settings.layers = { nodeLabels: false });
    const off = renderPanel(roomyMap(undefined, hide), 400, 240);
    const rects = (svg: SVGSVGElement) =>
      Array.from(svg.querySelectorAll('g[transform] > rect')).map((r) => r.getAttribute('height'));
    const before = rects(off.svg());
    off.unmount();
    const { svg } = renderPanel(roomyMap(9, hide), 400, 240);
    const d = drawn(svg());
    expect(d.valueFonts).toEqual([22.5, 22.5]);
    // The node rects keep their heights; only the pills (two fonts) grew.
    expect(rects(svg()).filter((h, i) => h !== before[i])).toEqual(['45', '45']);
  });

  test('nothing is saved: the drawn fonts stay out of the options, and a drag in the editor saves only the position', () => {
    const getSearch = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    try {
      const wm = roomyMap(9);
      const saved = structuredClone(wm);
      const onOptionsChange = jest.fn();
      const { svg } = renderPanel(wm, 400, 240, onOptionsChange);
      expect(drawn(svg()).nodeFont('Node A')).toBe(22.5);
      expect(onOptionsChange).not.toHaveBeenCalled();

      const node = Array.from(svg().querySelectorAll('text'))
        .find((t) => t.textContent === 'Node A')!
        .closest('g')!;
      fireEvent.mouseDown(node, { clientX: 200, clientY: 100, button: 0 });
      fireEvent.mouseMove(document, { clientX: 240, clientY: 100 });
      fireEvent.mouseUp(document);
      expect(onOptionsChange).toHaveBeenCalledTimes(1);
      const written = onOptionsChange.mock.calls[0][0].weathermap as Weathermap;
      // The node moved, and nothing else about the map changed.
      expect(written.nodes[0].position).not.toEqual(saved.nodes[0].position);
      expect({ ...written, nodes: written.nodes.map((n) => ({ ...n, position: null })) }).toEqual({
        ...saved,
        nodes: saved.nodes.map((n) => ({ ...n, position: null })),
      });
      expect(written.nodes[0]).not.toHaveProperty('fontSize');
    } finally {
      getSearch.mockRestore();
    }
  });
});

describe('the down badges and value labels keep clear at the minimum (#545, #273)', () => {
  // Every link down: its status query's latest value is 0.
  const downMap = (minOnScreen?: number) =>
    baseMap(minOnScreen, (wm) => {
      wm.settings.animation = { enabled: true };
      wm.links[0].statusQuery = 'link status';
      wm.links[0].sides.A.anchor = Anchor.Right;
      wm.links[0].sides.Z.anchor = Anchor.Left;
    });
  const downProps = (wm: Weathermap, width: number, height: number) => {
    const props = panelProps(wm, width, height);
    (props.data as { series: unknown[] }).series = [
      toDataFrame({
        fields: [
          { name: 'Time', values: [1000, 2000] },
          { name: 'Value', values: [1, 0], config: { displayNameFromDS: 'link status' } },
        ],
      }),
    ];
    return props;
  };
  type Box = { x1: number; y1: number; x2: number; y2: number };
  const overlaps = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
  const translate = (el: Element): [number, number] => {
    const m = /translate\(\s*([-0-9.e]+)\s*,?\s*([-0-9.e]+)/.exec(el.getAttribute('transform') ?? '')!;
    return [parseFloat(m[1]), parseFloat(m[2])];
  };

  const geometry = (container: HTMLElement) => {
    const pills: Box[] = Array.from(container.querySelectorAll('[data-testid="link-value-label"]')).map((g) => {
      const [x, y] = translate(g);
      const r = g.querySelector('rect')!;
      return {
        x1: x + num(r, 'x') - 1,
        y1: y + num(r, 'y') - 1,
        x2: x + num(r, 'x') + num(r, 'width') + 1,
        y2: y + num(r, 'y') + num(r, 'height') + 1,
      };
    });
    const markers: Box[] = Array.from(container.querySelectorAll('[data-testid="link-down-marker"] circle')).map(
      (c) => {
        const r = num(c, 'r') + 0.75;
        return { x1: num(c, 'cx') - r, y1: num(c, 'cy') - r, x2: num(c, 'cx') + r, y2: num(c, 'cy') + r };
      }
    );
    // Guards: the link is down and both pills read DOWN.
    expect(
      Array.from(container.querySelectorAll('[data-testid="link-value-label"] text')).map((t) => t.textContent)
    ).toEqual(['DOWN', 'DOWN']);
    return { pills, markers };
  };

  // Node A and Node B 480 apart: with the minimum on, each pill is 4.5 times
  // the size and the badges still find room between them.
  test.each([undefined, 9])('minimum %p, a long link: no ✕ covers a DOWN pill', (minOnScreen) => {
    const wm = downMap(minOnScreen);
    wm.nodes[0].position = [60, 300];
    wm.nodes[1].position = [540, 300];
    const { container } = render(<WeathermapPanel {...downProps(wm, 400, 240)} />);
    const { pills, markers } = geometry(container);
    expect(pills[0].y2 - pills[0].y1).toBe(minOnScreen ? 47 : 16);
    expect(markers).toHaveLength(3);
    expect(markers.filter((m) => pills.some((p) => overlaps(m, p)))).toEqual([]);
  });

  // On a short link the badges are placed as with the minimum off, among the
  // pills at their own size, and stay there: the pills grow only where no
  // badge is in the way.
  test('a short link: the badges keep their spots, and the pills grow round them', () => {
    const off = render(<WeathermapPanel {...downProps(downMap(), 400, 240)} />);
    const before = geometry(off.container);
    off.unmount();
    const { container } = render(<WeathermapPanel {...downProps(downMap(9), 400, 240)} />);
    const { pills, markers } = geometry(container);
    expect(markers).toEqual(before.markers);
    expect(markers.length).toBeGreaterThan(1);
    expect(markers.filter((m) => pills.some((p) => overlaps(m, p)))).toEqual([]);
  });
});

// A degraded link's ! badges (#557) are placed where a down link's ✕
// badges are, and the labels grow round them the same way: on a short link
// they keep their spots, and no grown pill covers one.
describe('the degraded ! badges and value labels keep clear at the minimum (#545, #557)', () => {
  const degradedMap = (minOnScreen?: number) =>
    baseMap(minOnScreen, (wm) => {
      wm.settings.animation = { enabled: true };
      wm.links[0].statusQuery = 'link status';
      wm.links[0].statusMappings = [
        { value: 0, state: 'down' },
        { value: 0.5, state: 'degraded' },
        { value: 1, state: 'up' },
      ];
      wm.links[0].sides.A.anchor = Anchor.Right;
      wm.links[0].sides.Z.anchor = Anchor.Left;
    });
  const degradedProps = (wm: Weathermap, width: number, height: number) => {
    const props = panelProps(wm, width, height);
    (props.data as { series: unknown[] }).series = [
      ...(props.data as { series: unknown[] }).series,
      toDataFrame({
        fields: [
          { name: 'Time', values: [1000, 2000] },
          { name: 'Value', values: [1, 0.75], config: { displayNameFromDS: 'link status' } },
        ],
      }),
    ];
    return props;
  };
  type Box = { x1: number; y1: number; x2: number; y2: number };
  const overlaps = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
  const geometry = (container: HTMLElement) => {
    const pills: Box[] = Array.from(container.querySelectorAll('[data-testid="link-value-label"]')).map((g) => {
      const m = /translate\(\s*([-0-9.e]+)\s*,?\s*([-0-9.e]+)/.exec(g.getAttribute('transform') ?? '')!;
      const [x, y] = [parseFloat(m[1]), parseFloat(m[2])];
      const r = g.querySelector('rect')!;
      return {
        x1: x + num(r, 'x') - 1,
        y1: y + num(r, 'y') - 1,
        x2: x + num(r, 'x') + num(r, 'width') + 1,
        y2: y + num(r, 'y') + num(r, 'height') + 1,
      };
    });
    const markers: Box[] = Array.from(container.querySelectorAll('[data-testid="link-degraded-marker"] circle')).map(
      (c) => {
        const r = num(c, 'r') + 0.75;
        return { x1: num(c, 'cx') - r, y1: num(c, 'cy') - r, x2: num(c, 'cx') + r, y2: num(c, 'cy') + r };
      }
    );
    // Guards: the link is degraded (badges, no DOWN) and both pills are drawn.
    expect(pills).toHaveLength(2);
    expect(container.querySelectorAll('[data-testid="link-down-marker"]')).toHaveLength(0);
    return { pills, markers };
  };

  test('a short link: the ! badges keep their spots, and no grown pill covers one', () => {
    const off = render(<WeathermapPanel {...degradedProps(degradedMap(), 400, 240)} />);
    const before = geometry(off.container);
    off.unmount();
    const { container } = render(<WeathermapPanel {...degradedProps(degradedMap(9), 400, 240)} />);
    const { pills, markers } = geometry(container);
    expect(markers).toEqual(before.markers);
    expect(markers).toHaveLength(3);
    expect(markers.filter((m) => pills.some((p) => overlaps(m, p)))).toEqual([]);
  });
});

// The compact legend (#545) docks where it covers no node, from the node
// boxes as drawn, so it keeps clear of a box the minimum made larger. A map
// designed 1200 x 800 in a 600 x 400 panel (scale 0.5, so 18 units for 9 px):
// a node whose box at its own size ends 1 px below where the legend docks by
// default, and at the minimum reaches into it.
describe('the compact legend docks clear of node boxes raised by the minimum (#545)', () => {
  const map = (minOnScreen?: number) =>
    baseMap(minOnScreen, (wm) => {
      wm.settings.panel.panelSize = { width: 1200, height: 800 };
      wm.nodes[0].position = [300, 75];
      wm.nodes[0].label = 'Core router one';
      wm.nodes[1].position = [900, 600];
    });
  type Box = { left: number; top: number; width: number; height: number };
  const legendBox = (container: HTMLElement): Box => {
    const el = (container.querySelector('[data-testid="color-scale-stack"]') ??
      container.querySelector('[data-testid="color-scale"]')) as HTMLElement;
    return {
      left: parseFloat(el.style.left),
      top: parseFloat(el.style.top),
      width: parseFloat(el.style.width),
      height: parseFloat(el.style.height),
    };
  };
  // A node's box on the panel: map units halved.
  const nodeOnPanel = (container: HTMLElement, label: string): Box => {
    const g = Array.from(container.querySelectorAll('svg text'))
      .find((t) => t.textContent === label)!
      .closest('g')!;
    const [x, y] = (/translate\(\s*([-0-9.e]+)\s*,?\s*([-0-9.e]+)/.exec(g.getAttribute('transform')!) ?? [])
      .slice(1)
      .map(Number);
    const r = g.querySelector(':scope > rect')!;
    return {
      left: (x + num(r, 'x')) / 2,
      top: (y + num(r, 'y')) / 2,
      width: num(r, 'width') / 2,
      height: num(r, 'height') / 2,
    };
  };
  const overlap = (a: Box, b: Box) =>
    Math.min(a.left + a.width, b.left + b.width) > Math.max(a.left, b.left) &&
    Math.min(a.top + a.height, b.top + b.height) > Math.max(a.top, b.top);

  test.each([undefined, 9])('minimum %p: the legend covers no node as drawn', (minOnScreen) => {
    const { container } = renderPanel(map(minOnScreen), 600, 400);
    const legend = legendBox(container);
    const nodes = ['Core router one', 'Node B'].map((n) => nodeOnPanel(container, n));
    expect(nodes.filter((n) => overlap(legend, n))).toEqual([]);
    expect(nodes[0].height).toBe(minOnScreen ? 13 : 9);
  });

  test('the raised box moves the legend from the corner it docks in at the labels’ own size', () => {
    const off = renderPanel(map(), 600, 400);
    const before = legendBox(off.container);
    const ownSize = nodeOnPanel(off.container, 'Core router one');
    off.unmount();
    const { container } = renderPanel(map(9), 600, 400);
    const raised = nodeOnPanel(container, 'Core router one');
    // The guard: at its own size the node is clear of the corner spot; at
    // the minimum it would be under it.
    expect(overlap(before, ownSize)).toBe(false);
    expect(overlap(before, raised)).toBe(true);
    expect(legendBox(container)).not.toEqual(before);
  });
});

describe('value labels placed by Label Collision Avoidance (#179) keep their spots (#545)', () => {
  // A hub with two links down to the left and right, as a core router to its
  // distribution switches: the pills at the hub sit close together.
  const hubMap = (minOnScreen?: number, collision?: boolean) =>
    baseMap(minOnScreen, (wm) => {
      const hub = generateBasicNode('HUB', [300, 100], theme);
      hub.id = 'hub';
      wm.nodes[0].position = [150, 400];
      wm.nodes[1].position = [450, 400];
      const second = structuredClone(wm.links[0]);
      second.id = 'second';
      wm.links[0].nodes = [hub, wm.nodes[0]];
      second.nodes = [hub, wm.nodes[1]];
      hub.anchors[Anchor.Center].numLinks = 2;
      wm.nodes.push(hub);
      wm.links.push(second);
      if (collision) {
        wm.settings.link.labelCollision = true;
      }
    });
  const centres = (svg: SVGSVGElement) =>
    Array.from(svg.querySelectorAll('[data-testid="link-value-label"]')).map((g) => g.getAttribute('transform'));

  test.each([false, true])('Label Collision Avoidance %p: no pill grows into another', (collision) => {
    const off = renderPanel(hubMap(undefined, collision), 300, 300);
    const before = overlapsAndClips(off.svg());
    const spots = centres(off.svg());
    off.unmount();
    const { svg } = renderPanel(hubMap(9, collision), 300, 300);
    const after = overlapsAndClips(svg());
    expect(after.overlaps.filter((p) => !before.overlaps.includes(p))).toEqual([]);
    // The guard: the pills grew.
    expect(drawnLabels(svg()).filter((l) => l.key.startsWith('value') && l.fs > 7).length).toBeGreaterThan(0);
    if (collision) {
      // The collision pass's spots are kept: only the pills' size changes.
      expect(centres(svg())).toEqual(spots);
    }
  });
});

// A one-way link (#179) is laid out from its nodes at their own size, its one
// arrowhead at the Z node's edge. The nodes are drawn over the links, so a Z
// node grown by the minimum would cover that arrowhead and hide which way the
// link runs (#722). The arrowhead moves back along the link, out from under
// the grown node; the growth itself is as for a two-way link.
describe('a one-way arrowhead stays clear of its grown Z node (#545, #722)', () => {
  type Point = { x: number; y: number };
  type Box = { x1: number; y1: number; x2: number; y2: number };
  const LABEL = 'Node B, a core switch';
  // Node B's label long enough that its grown box, round its centre, would
  // reach back over the arrowhead at its edge.
  const oneWayMap = (
    minOnScreen: number | undefined,
    link: Record<string, unknown>,
    layout?: (wm: Weathermap) => void
  ) =>
    roomyMap(minOnScreen, (wm) => {
      wm.nodes[1].label = LABEL;
      Object.assign(wm.links[0], link);
      layout?.(wm);
    });
  // Node B's box, the arrowheads (polygons of three points) and the A half's
  // line, in map units.
  const geometry = (svg: SVGSVGElement) => {
    const text = Array.from(svg.querySelectorAll('text')).find((t) => t.textContent === LABEL)!;
    const g = text.closest('g')!;
    const m = /translate\(\s*([-0-9.e]+)\s*,?\s*([-0-9.e]+)/.exec(g.getAttribute('transform') ?? '')!;
    const r = g.querySelector(':scope > rect')!;
    const [x, y] = [parseFloat(m[1]) + num(r, 'x'), parseFloat(m[2]) + num(r, 'y')];
    const nodeB: Box = { x1: x, y1: y, x2: x + num(r, 'width'), y2: y + num(r, 'height') };
    const arrows: Point[][] = Array.from(svg.querySelectorAll('[data-testid="link"] polygon'))
      .map((p) => (p.getAttribute('points') ?? '').trim().split(/\s+/).map(Number))
      .filter((v) => v.length === 6 && v.every(Number.isFinite))
      .map((v) => [0, 2, 4].map((k) => ({ x: v[k], y: v[k + 1] })));
    const line = (svg.querySelector('[data-testid="link"] polyline')?.getAttribute('points') ?? '')
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const lineEnd = { x: line[line.length - 2], y: line[line.length - 1] };
    return { nodeB, arrows, lineEnd, font: fontOf(text) };
  };
  const area = (poly: Point[]) =>
    Math.abs(
      poly.reduce((s, p, k) => s + p.x * poly[(k + 1) % poly.length].y - poly[(k + 1) % poly.length].x * p.y, 0)
    ) / 2;
  // How much of an arrowhead a node box covers: the triangle clipped to the
  // box (Sutherland-Hodgman), so a link at an angle is measured exactly.
  const covered = (box: Box, triangle: Point[]) => {
    const edges: Array<[(p: Point) => number, (a: Point, b: Point) => Point]> = (
      [
        ['x', box.x1, 1],
        ['x', box.x2, -1],
        ['y', box.y1, 1],
        ['y', box.y2, -1],
      ] as Array<['x' | 'y', number, number]>
    ).map(([axis, at, sign]) => [
      (p: Point) => sign * (p[axis] - at),
      (a: Point, b: Point) => {
        const t = (at - a[axis]) / (b[axis] - a[axis]);
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      },
    ]);
    let poly = triangle;
    for (const [inside, cut] of edges) {
      const next: Point[] = [];
      poly.forEach((p, k) => {
        const q = poly[(k + 1) % poly.length];
        if (inside(p) >= 0) {
          next.push(p);
        }
        if (inside(p) >= 0 !== inside(q) >= 0) {
          next.push(cut(p, q));
        }
      });
      poly = next;
    }
    return poly.length < 3 ? 0 : area(poly);
  };

  // The ways a link reaches node B: straight into its side, at an angle,
  // down onto its top, round a bend, and into its centre.
  const toTop = (wm: Weathermap) => {
    wm.nodes[0].position = [300, 100];
    wm.nodes[1].position = [700, 450];
    wm.links[0].nodes[0].position = [300, 100];
    wm.links[0].nodes[1].position = [700, 450];
    wm.nodes[0].anchors[Anchor.Right].numLinks = 0;
    wm.nodes[0].anchors[Anchor.Bottom].numLinks = 1;
    wm.nodes[1].anchors[Anchor.Left].numLinks = 0;
    wm.nodes[1].anchors[Anchor.Top].numLinks = 1;
    wm.links[0].sides.A.anchor = Anchor.Bottom;
    wm.links[0].sides.Z.anchor = Anchor.Top;
  };
  const shapes: Array<[string, Record<string, unknown>, ((wm: Weathermap) => void) | undefined]> = [
    ['saved Single Direction, into its side', { singleDirection: true }, undefined],
    ['the Power type, one-way by its type', { type: 'power' }, undefined],
    [
      'at an angle',
      { singleDirection: true },
      (wm) => {
        wm.nodes[1].position = [800, 480];
        wm.links[0].nodes[1].position = [800, 480];
      },
    ],
    ['down onto its top', { singleDirection: true }, toTop],
    ['round a bend', { singleDirection: true, waypoints: [{ x: 500, y: 120 }] }, undefined],
  ];

  test.each(shapes)('%s: the grown node covers no more of the arrowhead than at its own size', (_, link, layout) => {
    const off = renderPanel(oneWayMap(undefined, link, layout), 400, 240);
    const before = geometry(off.svg());
    off.unmount();
    // Guards: one arrowhead, part of it under node B as laid out (its tip
    // half a link width in from the edge), the rest out in the open.
    expect(before.arrows).toHaveLength(1);
    const ownCover = covered(before.nodeB, before.arrows[0]);
    expect(ownCover).toBeGreaterThan(0);
    expect(ownCover).toBeLessThan(area(before.arrows[0]) / 2);

    const on = renderPanel(oneWayMap(9, link, layout), 400, 240);
    const after = geometry(on.svg());
    on.unmount();
    // Node B grew, and its box would cover the arrowhead where it was laid out.
    expect(after.font).toBeGreaterThan(before.font);
    expect(covered(after.nodeB, before.arrows[0])).toBeGreaterThan(ownCover + 1);
    expect(after.arrows).toHaveLength(1);
    const [tip, p1, p2] = after.arrows[0];
    expect(covered(after.nodeB, after.arrows[0])).toBeLessThanOrEqual(ownCover + 1e-6);
    // The same arrowhead, moved: its size is as laid out, and the line ends
    // at its base, so no line shows past it.
    expect(area(after.arrows[0])).toBeCloseTo(area(before.arrows[0]), 6);
    expect(after.lineEnd.x).toBeCloseTo((p1.x + p2.x) / 2, 6);
    expect(after.lineEnd.y).toBeCloseTo((p1.y + p2.y) / 2, 6);
    expect(tip).not.toEqual(before.arrows[0][0]);

    // The growth is as on the same link drawn both ways: the arrowhead moves
    // for the node, never the node for the arrowhead.
    const twoWay = renderPanel(oneWayMap(9, { ...link, singleDirection: false, type: undefined }, layout), 400, 240);
    expect(geometry(twoWay.svg()).nodeB).toEqual(after.nodeB);
    twoWay.unmount();
  });

  test('control: an arrowhead into the node centre, under it as laid out, stays as covered as it was', () => {
    const centre = (wm: Weathermap) => {
      wm.nodes[1].anchors[Anchor.Left].numLinks = 0;
      wm.nodes[1].anchors[Anchor.Center].numLinks = 1;
      wm.links[0].sides.Z.anchor = Anchor.Center;
    };
    const off = renderPanel(oneWayMap(undefined, { singleDirection: true }, centre), 400, 240);
    const before = geometry(off.svg());
    off.unmount();
    const { svg } = renderPanel(oneWayMap(9, { singleDirection: true }, centre), 400, 240);
    const after = geometry(svg());
    expect(after.font).toBeGreaterThan(before.font);
    expect(covered(after.nodeB, after.arrows[0])).toBeCloseTo(covered(before.nodeB, before.arrows[0]), 6);
  });

  test('control: two-way arrowheads, meeting mid-link, are drawn where they are laid out', () => {
    const off = renderPanel(oneWayMap(undefined, {}), 400, 240);
    const before = geometry(off.svg());
    off.unmount();
    const { svg } = renderPanel(oneWayMap(9, {}), 400, 240);
    const after = geometry(svg());
    expect(before.arrows).toHaveLength(2);
    expect(after.font).toBeGreaterThan(before.font);
    expect(after.arrows).toEqual(before.arrows);
  });
});
