// An ancestor that scales the panel on screen (a CSS transform: scale() or
// zoom, as kiosk and TV setups use) draws it `k` times its CSS size. The
// pointer still reports where it is and how far it moved in screen pixels
// (clientX, movementX), while the map, its drags and the tooltips work in the
// panel's CSS pixels. Read as CSS pixels, everything that should follow the
// pointer moved k times as far as the pointer on screen, and the tooltips
// opened away from it.
//
// So: under a scaled panel, a gesture of D screen pixels must do what a
// gesture of D / k does unscaled, and a tooltip must open beside the pointer.
// Each `k` scales down (0.5, 0.8), up (1.1, as zoom: 1.1 does), or one way
// only (scale(0.8, 1), scale(0.5, 0.8)), so neither axis can be worked out
// with the other's scale; with moves that divide by it exactly, so both sides
// round the same.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

// The link tooltip's graph isn't what these tests are about, and uPlot needs
// a layout jsdom doesn't have.
jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TimeSeries: jest.fn(() => null),
}));

const WIDTH = 600;
const HEIGHT = 400;

let getSearchSpy: jest.SpyInstance | undefined;
afterEach(() => {
  getSearchSpy?.mockRestore();
  getSearchSpy = undefined;
});
const enterEditMode = () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
};

const renderPanel = (mutate?: (wm: Weathermap) => void) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.links[0].sides.A.query = 'out';
  wm.links[0].sides.Z.query = 'in';
  wm.nodes[0].tooltipMetrics = [{ label: 'Traffic', query: 'out' }];
  // Away from the default view, so the maths can't lean on zeros.
  wm.settings.panel.zoomScale = 2;
  mutate?.(wm);
  const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
  const onOptionsChange = jest.fn();
  const props = {
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', type: FieldType.time, values: [1000, 2000] },
            { name: 'out', type: FieldType.number, values: [10, 20] },
            { name: 'in', type: FieldType.number, values: [30, 40] },
          ],
        }),
      ],
      timeRange,
    },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: WIDTH,
    height: HEIGHT,
    onOptionsChange,
  } as unknown as PanelProps<SimpleOptions>;
  const utils = render(<WeathermapPanel {...props} />);
  const svg = utils.container.querySelector('svg[id^="nw-"]') as SVGSVGElement;
  return { ...utils, svg, wm, onOptionsChange };
};

type Scale = { x: number; y: number };

// The panel on screen from (0, 0), k times its layout size across and down.
// jsdom lays nothing out, so the panel's layout size (offsetWidth: its size
// before any ancestor scales it) is given too: the panel's scale on screen is
// read from the two.
const scaleOnScreen = (svg: SVGSVGElement, k: Scale) => {
  const panel = svg.parentElement!;
  Object.defineProperty(panel, 'offsetWidth', { configurable: true, value: WIDTH });
  Object.defineProperty(panel, 'offsetHeight', { configurable: true, value: HEIGHT });
  const [width, height] = [WIDTH * k.x, HEIGHT * k.y];
  jest
    .spyOn(panel, 'getBoundingClientRect')
    .mockReturnValue({ left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0 } as DOMRect);
};

const SCALES: Array<[string, Scale, { x: number; y: number }]> = [
  ['0.5', { x: 0.5, y: 0.5 }, { x: 40, y: 30 }],
  ['0.8', { x: 0.8, y: 0.8 }, { x: 40, y: 32 }],
  ['1.1', { x: 1.1, y: 1.1 }, { x: 44, y: 33 }],
  ['0.8 across, 1 down', { x: 0.8, y: 1 }, { x: 40, y: 33 }],
  ['0.5 across, 0.8 down', { x: 0.5, y: 0.8 }, { x: 40, y: 32 }],
];
const unscaled = (move: { x: number; y: number }, k: Scale) => ({ x: move.x / k.x, y: move.y / k.y });

const panOf = (svg: SVGSVGElement) => {
  const group = svg.querySelectorAll(':scope > g')[1];
  const [, x, y] = /translate\(([^,]+),\s*([^)]+)\)/.exec(group.getAttribute('transform')!)!.map(Number);
  return { x, y };
};

describe('under a scaled panel, what follows the pointer keeps up with it', () => {
  test.each(SCALES)('at %s, a mouse drag pans the map as far as the pointer moved', (_, k, move) => {
    const mouseDrag = (svg: SVGSVGElement, by: { x: number; y: number }) => {
      fireEvent.mouseDown(svg, { buttons: 1 });
      const drag = new MouseEvent('mousemove', { bubbles: true, buttons: 1 });
      Object.defineProperty(drag, 'movementX', { value: by.x });
      Object.defineProperty(drag, 'movementY', { value: by.y });
      fireEvent(svg, drag);
      fireEvent.mouseUp(svg);
      return panOf(svg);
    };
    const viewZoomPan = (wm: Weathermap) => {
      wm.settings.panel.viewZoomPan = true;
    };
    const plain = renderPanel(viewZoomPan);
    const expected = mouseDrag(plain.svg, unscaled(move, k));
    plain.unmount();

    const { svg } = renderPanel(viewZoomPan);
    scaleOnScreen(svg, k);
    const pan = mouseDrag(svg, move);
    expect(pan.x).toBeCloseTo(expected.x, 6);
    expect(pan.y).toBeCloseTo(expected.y, 6);
  });

  test.each(SCALES)('at %s, a node dragged in the editor moves as far as the pointer', (_, k, move) => {
    const nodeDrag = (by: { x: number; y: number }, onOptionsChange: jest.Mock) => {
      const node = screen.getByText('Node A', { selector: 'text' }).closest('g')!;
      fireEvent.mouseDown(node, { clientX: 200, clientY: 100, button: 0 });
      fireEvent.mouseMove(document, { clientX: 200 + by.x, clientY: 100 + by.y });
      fireEvent.mouseUp(document);
      const saved = onOptionsChange.mock.calls.at(-1)![0].weathermap as Weathermap;
      return saved.nodes[0].position;
    };
    enterEditMode();
    const plain = renderPanel();
    const expected = nodeDrag(unscaled(move, k), plain.onOptionsChange);
    const start = plain.wm.nodes[0].position;
    plain.unmount();

    const { svg, onOptionsChange } = renderPanel();
    scaleOnScreen(svg, k);
    const moved = nodeDrag(move, onOptionsChange);
    expect(moved).toEqual(expected);
    // A move the maths can't lose in rounding.
    expect(Math.abs(moved[0] - start[0])).toBeGreaterThan(10);
  });

  test.each(SCALES)('at %s, a dragged waypoint moves as far as the pointer', (_, k, move) => {
    // jsdom's PointerEvent has no clientX, so the pointer gestures are sent
    // as MouseEvents of the pointer types, as the polyline tests do.
    const pointer = (el: Element, type: string, at: { x: number; y: number }) =>
      fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: at.x, clientY: at.y }));
    const waypointDrag = (container: HTMLElement, by: { x: number; y: number }, onOptionsChange: jest.Mock) => {
      const handle = container.querySelector('[data-testid="waypoint-handle"]')!;
      pointer(handle, 'pointerdown', { x: 100, y: 100 });
      pointer(handle, 'pointermove', { x: 100 + by.x, y: 100 + by.y });
      pointer(handle, 'pointerup', { x: 100 + by.x, y: 100 + by.y });
      const saved = onOptionsChange.mock.calls.at(-1)![0].weathermap as Weathermap;
      return saved.links[0].waypoints![0];
    };
    const withWaypoint = (wm: Weathermap) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
    };
    enterEditMode();
    const plain = renderPanel(withWaypoint);
    const expected = waypointDrag(plain.container, unscaled(move, k), plain.onOptionsChange);
    plain.unmount();

    const { svg, container, onOptionsChange } = renderPanel(withWaypoint);
    scaleOnScreen(svg, k);
    const moved = waypointDrag(container, move, onOptionsChange);
    expect(moved).toEqual(expected);
    expect(Math.abs(moved.x - 260)).toBeGreaterThan(10);
  });

  // A tooltip opens 14 px right of the pointer and 10 px above it, in the
  // panel's CSS pixels (its style), which is where the pointer is on screen
  // divided by k.
  test.each(SCALES)('at %s, the link tooltip opens beside the pointer', (_, k) => {
    const { svg } = renderPanel();
    scaleOnScreen(svg, k);
    fireEvent.mouseMove(screen.getAllByTestId('link')[0].firstChild!, { clientX: 100, clientY: 150 });
    const tip = screen.getByTestId('weathermap-link-tooltip');
    expect(parseFloat(tip.style.left)).toBeCloseTo(100 / k.x + 14, 6);
    expect(parseFloat(tip.style.top)).toBeCloseTo(150 / k.y - 10, 6);
  });

  test.each(SCALES)('at %s, the node tooltip opens beside the pointer', (_, k) => {
    const { svg } = renderPanel();
    scaleOnScreen(svg, k);
    fireEvent.mouseMove(screen.getByText('Node A', { selector: 'text' }).closest('g')!, { clientX: 120, clientY: 90 });
    const tip = screen.getByTestId('weathermap-node-tooltip');
    expect(parseFloat(tip.style.left)).toBeCloseTo(120 / k.x + 14, 6);
    expect(parseFloat(tip.style.top)).toBeCloseTo(90 / k.y - 10, 6);
  });

  // Control: an unscaled panel places and drags exactly as before.
  test('unscaled, the tooltip opens 14 px right of and 10 px above the pointer', () => {
    renderPanel();
    fireEvent.mouseMove(screen.getAllByTestId('link')[0].firstChild!, { clientX: 100, clientY: 150 });
    const tip = screen.getByTestId('weathermap-link-tooltip');
    expect(tip.style.left).toBe('114px');
    expect(tip.style.top).toBe('140px');
  });
});
