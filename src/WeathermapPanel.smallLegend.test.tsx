// On a small panel no legend covers a node (#722).
//
// Where the compact legend shows (#545: a panel under 700 px drawing its map
// shrunk), the map fills the panel and there is seldom a spot clear of all it
// draws, so the legends stayed over its nodes: on a third of a dashboard row
// the FTTx animation legend covered five nodes, the SD-WAN color scale a
// router, the rack's status legend the rack. There, in view mode, a legend
// keeps clear of the nodes where it can, and one that can't is hidden behind
// a Legend button that shows it. legendPlacement.test.ts has the rules on
// many random maps; these check the panel draws them, and is read right.
import React from 'react';
import {
  colorManipulator,
  createTheme,
  dateTime,
  getTimeZone,
  GrafanaTheme2,
  LoadingState,
  PanelProps,
} from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { ThemeContext } from '@grafana/ui';
import { fireEvent, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const renderPanel = (wm: Weathermap, width: number, height: number, inTheme?: GrafanaTheme2) => {
  const panel = (
    <WeathermapPanel
      {...({
        id: 1,
        data: { state: LoadingState.Done, series: [], timeRange },
        timeRange,
        timeZone: getTimeZone(),
        options: { weathermap: wm },
        width,
        height,
        onOptionsChange: jest.fn(),
      } as unknown as PanelProps<SimpleOptions>)}
    />
  );
  return render(inTheme ? <ThemeContext.Provider value={inTheme}>{panel}</ThemeContext.Provider> : panel);
};

type Box = { left: number; top: number; width: number; height: number };
const px = (v: string) => parseFloat(v);
const W = 400;
const H = 300;

// The testData map designed 1200 x 900, drawn in a 400 x 300 panel at a
// third of its size, its two nodes in the middle, with a status legend saved
// in the top-left corner and no color scale.
const smallMap = (designedWidth = 1200, ...edits: Array<(wm: Weathermap) => void>) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.settings.panel.panelSize = { width: designedWidth, height: (designedWidth * 3) / 4 };
  wm.nodes[0].position = [(designedWidth / 2) * 0.9, (designedWidth * 3) / 8];
  wm.nodes[1].position = [(designedWidth / 2) * 1.1, (designedWidth * 3) / 8];
  wm.scale = [];
  wm.settings.scale.title = '';
  wm.settings.statusLegend = {
    enabled: true,
    position: { x: 1, y: 1 },
    items: [{ id: 'down', label: 'Down', color: '#C4162A', shape: 'dot' }],
  } as unknown as Weathermap['settings']['statusLegend'];
  edits.forEach((edit) => edit(wm));
  return wm;
};

// jsdom does no layout: the panel and the status legend get the boxes a
// browser would give them, the status legend `size` at the left and top it
// was moved to, else at its saved 1 % / 1 %.
let rectSpy: jest.SpyInstance | undefined;
const fakeLayout = (size: { width: number; height: number }) => {
  rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const box: Box =
      this.querySelector(':scope > svg[id^="nw-"]') !== null
        ? { left: 0, top: 0, width: W, height: H }
        : this.dataset.testid === 'status-legend'
          ? {
              left: this.style.left ? px(this.style.left) : W / 100,
              top: this.style.top ? px(this.style.top) : H / 100,
              ...size,
            }
          : this.dataset.testid === 'color-scale' && this.style.width
            ? {
                left: px(this.style.left),
                top: px(this.style.top),
                width: px(this.style.width),
                height: px(this.style.height),
              }
            : { left: 0, top: 0, width: 0, height: 0 };
    return { ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top } as DOMRect;
  });
};
let getSearchSpy: jest.SpyInstance | undefined;
afterEach(() => {
  rectSpy?.mockRestore();
  getSearchSpy?.mockRestore();
});

const statusLegendOf = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-testid="status-legend"]')!;
const buttonOf = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-testid="legend-button"]');

describe('a legend that covers a node wherever it goes (#722)', () => {
  // 300 x 200 in a 400 x 300 panel: wherever it goes it covers the middle,
  // where the nodes are.
  const big = { width: 300, height: 200 };

  test('is hidden behind a Legend button, which shows it and hides it again', () => {
    fakeLayout(big);
    const { container } = renderPanel(smallMap(), W, H);
    const legend = statusLegendOf(container);
    const button = buttonOf(container)!;
    expect(button).not.toBeNull();
    expect(button.textContent).toBe('Legend');
    expect(button.tagName).toBe('BUTTON');
    expect(legend.style.visibility).toBe('hidden');
    // The button names what it shows, and says it is closed.
    expect(legend.id).not.toBe('');
    expect(button.getAttribute('aria-controls')).toBe(legend.id);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    // Inside the panel, on an opaque backing of the card's color.
    const spot = container.querySelector<HTMLElement>('[data-testid="legend-button-spot"]')!;
    expect(spot.contains(button)).toBe(true);
    expect(spot.style.background).toMatch(/^rgb\(/);
    const at = { left: px(spot.style.left), top: px(spot.style.top) };
    expect(at.left).toBeGreaterThanOrEqual(0);
    expect(at.top).toBeGreaterThanOrEqual(0);
    expect(at.left).toBeLessThan(W);
    expect(at.top).toBeLessThan(H);

    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(statusLegendOf(container).style.visibility).toBe('');
    // Where it was placed, as it was before it was hidden.
    expect(statusLegendOf(container).style.left).toBe(legend.style.left);

    fireEvent.keyDown(button, { key: 'Escape' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(statusLegendOf(container).style.visibility).toBe('hidden');

    fireEvent.click(button);
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(statusLegendOf(container).style.visibility).toBe('hidden');
  });

  test('control: in edit mode it shows where it is, and there is no button', () => {
    getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    fakeLayout(big);
    const { container } = renderPanel(smallMap(), W, H);
    expect(buttonOf(container)).toBeNull();
    expect(statusLegendOf(container).style.visibility).toBe('');
    expect(statusLegendOf(container).id).toBe('');
  });

  test('control: on a panel at the map’s designed width it shows exactly as before', () => {
    fakeLayout(big);
    const { container } = renderPanel(smallMap(W), W, H);
    expect(buttonOf(container)).toBeNull();
    const legend = statusLegendOf(container);
    expect(legend.getAttribute('style')).toBeNull();
    expect(legend.hasAttribute('id')).toBe(false);
  });
});

// The compact color scale docks itself (#545) at the corner or edge spot
// covering the fewest nodes; on a map with nodes all over, every spot covers
// one, and it is hidden behind the button as the other legends are.
test('a compact color scale that covers a node at every spot it docks at is hidden behind the button (#722)', () => {
  fakeLayout({ width: 0, height: 0 });
  const { container } = renderPanel(
    smallMap(1200, (wm) => {
      wm.settings.statusLegend = undefined as unknown as Weathermap['settings']['statusLegend'];
      wm.scale = [0, 50, 90].map((percent, i) => ({ percent, color: ['#73BF69', '#FADE2A', '#F2495C'][i] }));
      wm.settings.scale.title = 'Load';
      wm.nodes = [];
      for (let x = 0; x < 8; x++) {
        for (let y = 0; y < 6; y++) {
          wm.nodes.push({ ...generateBasicNode(`N${x}-${y}`, [75 + x * 150, 75 + y * 150], theme), id: `n${x}-${y}` });
        }
      }
      wm.links = [];
    }),
    W,
    H
  );
  const scale = container.querySelector<HTMLElement>('[data-testid="color-scale"]')!;
  const button = buttonOf(container)!;
  expect(button).not.toBeNull();
  expect(scale.style.visibility).toBe('hidden');
  expect(button.getAttribute('aria-controls')).toBe(scale.id);
  fireEvent.click(button);
  expect(container.querySelector<HTMLElement>('[data-testid="color-scale"]')!.style.visibility).toBe('');
});

// As on the rack demo in a third of the width: the status legend covered no
// node, but hid the cable runs where they turn down the rack. A link that
// zigzags over the whole panel, turning every 50 px, at waypoints or at VIA
// points: a 120 x 100 legend hides a turn wherever it goes.
describe('a legend that hides where a link turns wherever it goes (#722)', () => {
  // The zigzag in the panel's pixels: two rows 50 px apart, then the next
  // two 100 px down, back the other way. The map is drawn at a third.
  const zigzag: Array<[number, number]> = [];
  for (let band = 0; band < 3; band++) {
    const xs = [25, 75, 125, 175, 225, 275, 325, 375];
    (band % 2 ? xs.reverse() : xs).forEach((x, k) => zigzag.push([x * 3, (25 + band * 100 + (k % 2) * 50) * 3]));
  }
  const withWaypoints = (wm: Weathermap) => {
    wm.links[0].waypoints = zigzag.map(([x, y]) => ({ x, y }));
  };
  // The same path as a chain of VIA points, each its own link.
  const withVias = (wm: Weathermap) => {
    const [a, z] = wm.nodes;
    const vias = zigzag.map(([x, y], i) => {
      const via = { ...generateBasicNode('', [x, y], theme), id: `via-${i}`, isConnection: true };
      via.anchors[0].numLinks = 2;
      return via;
    });
    wm.nodes.push(...vias);
    const chain = [a, ...vias, z];
    wm.links = chain.slice(1).map((to, i) => ({ ...generateBasicLink([chain[i], to]), id: `chain-${i}` }));
  };

  test.each([
    ['waypoints', withWaypoints],
    ['VIA points', withVias],
  ])('at %s: it is hidden behind the Legend button', (_name, edit) => {
    fakeLayout({ width: 120, height: 100 });
    const { container } = renderPanel(smallMap(1200, edit), W, H);
    const button = buttonOf(container)!;
    expect(button).not.toBeNull();
    expect(statusLegendOf(container).style.visibility).toBe('hidden');
    expect(button.getAttribute('aria-controls')).toBe(statusLegendOf(container).id);
  });

  test('control: a legend with room clear of the turns moves there and shows', () => {
    // Saved over the first row; 100 x 30 fits between two bands.
    fakeLayout({ width: 100, height: 30 });
    const { container } = renderPanel(smallMap(1200, withWaypoints), W, H);
    expect(buttonOf(container)).toBeNull();
    const legend = statusLegendOf(container);
    expect(legend.style.visibility).toBe('');
    expect(legend.style.top).not.toBe('');
  });

  test('control: with the link drawn straight the legend shows, with no button', () => {
    fakeLayout({ width: 120, height: 100 });
    const { container } = renderPanel(smallMap(), W, H);
    expect(buttonOf(container)).toBeNull();
    expect(statusLegendOf(container).style.visibility).toBe('');
  });

  // The compact color scale docks at a corner or an edge (#545): where one
  // covers no node, it takes one that covers no turn either, and shows.
  test.each([
    ['a link that turns under the top-left corner: it docks clear of the turn', [{ x: 90, y: 60 }], false],
    ['control: drawn straight, it docks top-left, nearest its own spot', undefined, true],
  ])('the compact color scale, %s', (_name, waypoints, topLeft) => {
    fakeLayout({ width: 0, height: 0 });
    const { container } = renderPanel(
      smallMap(1200, (wm) => {
        wm.settings.statusLegend = undefined as unknown as Weathermap['settings']['statusLegend'];
        wm.scale = [0, 50, 90].map((percent, i) => ({ percent, color: ['#73BF69', '#FADE2A', '#F2495C'][i] }));
        wm.settings.scale.title = 'Load';
        wm.settings.scale.position = { x: 0, y: 0 };
        wm.links[0].waypoints = waypoints;
      }),
      W,
      H
    );
    expect(buttonOf(container)).toBeNull();
    const scale = container.querySelector<HTMLElement>('[data-testid="color-scale"]')!;
    expect(scale.style.visibility).toBe('');
    const at = { left: px(scale.style.left), top: px(scale.style.top) };
    expect(at.top).toBeLessThan(10);
    // The turn is at 30, 20 in the panel: docked top-left, it covers it.
    expect(at.left < 10).toBe(topLeft);
    if (!topLeft) {
      expect(at.left).toBeGreaterThan(31);
    }
  });

  // It is what every link's color is read by: a thin strip over a bend costs
  // less than a click to see it. Collapsed only where every dock covers a node.
  const compactScale = (wm: Weathermap) => {
    wm.settings.statusLegend = undefined as unknown as Weathermap['settings']['statusLegend'];
    wm.scale = [0, 50, 90].map((percent, i) => ({ percent, color: ['#73BF69', '#FADE2A', '#F2495C'][i] }));
    wm.settings.scale.title = 'Load';
    wm.settings.scale.position = { x: 0, y: 0 };
    // No value labels to cover: only the nodes and the turns are in the way.
    wm.settings.layers = { ...wm.settings.layers, valueLabels: false };
  };
  const scaleBoxOf = (container: HTMLElement): Box => {
    const scale = container.querySelector<HTMLElement>('[data-testid="color-scale"]')!;
    return {
      left: px(scale.style.left),
      top: px(scale.style.top),
      width: px(scale.style.width),
      height: px(scale.style.height),
    };
  };
  const under = (box: Box, x: number, y: number) =>
    x > box.left && x < box.left + box.width && y > box.top && y < box.top + box.height;

  test('the compact scale stays visible over a turn when no node or label is covered', () => {
    fakeLayout({ width: 0, height: 0 });
    const { container } = renderPanel(smallMap(1200, compactScale, withWaypoints), W, H);
    expect(buttonOf(container)).toBeNull();
    const scale = container.querySelector<HTMLElement>('[data-testid="color-scale"]')!;
    expect(scale.style.visibility).toBe('');
    // Every dock clear of the nodes lies over a turn: so does this one.
    const box = scaleBoxOf(container);
    expect(zigzag.some(([x, y]) => under(box, x / 3, y / 3))).toBe(true);
    // And over no node: the two in the middle of the panel.
    expect(under(box, 180, 150) || under(box, 220, 150)).toBe(false);
  });

  test('control: it collapses when every dock covers a node', () => {
    fakeLayout({ width: 0, height: 0 });
    // A node under each corner and edge the scale docks at, links straight.
    const everyDock = (wm: Weathermap) => {
      [40, 200, 360].forEach((x, i) =>
        [20, 150, 280].forEach((y, j) =>
          wm.nodes.push({ ...generateBasicNode(`DOCK-${i}${j}`, [x * 3, y * 3], theme), id: `dock-${i}${j}` })
        )
      );
    };
    const { container } = renderPanel(smallMap(1200, compactScale, everyDock), W, H);
    const button = buttonOf(container)!;
    expect(button).not.toBeNull();
    const scale = container.querySelector<HTMLElement>('[data-testid="color-scale"]')!;
    expect(scale.style.visibility).toBe('hidden');
    expect(button.getAttribute('aria-controls')).toBe(scale.id);
  });
});

test('control: a legend with room clear of the nodes moves there and shows, with no button (#722)', () => {
  fakeLayout({ width: 120, height: 60 });
  const { container } = renderPanel(
    smallMap(1200, (wm) => {
      // Saved over the nodes.
      wm.settings.statusLegend!.position = { x: 40, y: 40 };
    }),
    W,
    H
  );
  expect(buttonOf(container)).toBeNull();
  const legend = statusLegendOf(container);
  expect(legend.style.visibility).toBe('');
  expect(legend.hasAttribute('id')).toBe(false);
  // Moved off them.
  expect(legend.style.left !== '' || legend.style.top !== '').toBe(true);
});

// The button sits on the map, so it takes the legends' colors (#722): in the
// light theme on a dark map, Grafana's secondary button was dark text on the
// dark map, unreadable.
describe('the Legend button reads on the map (#722)', () => {
  const DARK = createTheme({ colors: { mode: 'dark' } });
  const LIGHT = createTheme({ colors: { mode: 'light' } });
  test.each([
    ['a dark map in the light theme', LIGHT, '#111217'],
    ['control: a light map in the light theme', LIGHT, '#ffffff'],
    ['control: a dark map in the dark theme', DARK, '#111217'],
  ])('%s', (_name, inTheme, background) => {
    fakeLayout({ width: 300, height: 200 });
    const { container } = renderPanel(
      smallMap(1200, (wm) => {
        wm.settings.panel.backgroundColor = background;
      }),
      W,
      H,
      inTheme
    );
    const text = getComputedStyle(buttonOf(container)!).color;
    expect(text).not.toBe('');
    expect(colorManipulator.getContrastRatio(text, background)).toBeGreaterThanOrEqual(4.5);
  });
});
