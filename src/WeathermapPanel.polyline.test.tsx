// Polyline links (#332): a link with waypoints renders both directional
// halves as bent polylines, keeps its labels on the drawn path, and leaves
// straight links (no waypoints) exactly as before.
import React from 'react';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { fireEvent, render } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { SimpleOptions, Weathermap } from 'types';
import { getData, theme } from 'testData';
import { handleVersionedStateUpdates, pointAtPathPercent } from 'utils';

const renderPanel = (mutate?: (wm: Weathermap) => void) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  if (mutate) {
    mutate(wm);
  }
  const onOptionsChange = jest.fn();
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    transparent: false,
    width: 600,
    height: 400,
    fieldConfig: {},
    renderCounter: 1,
    title: 'T',
    eventBus: {},
    onOptionsChange,
  } as unknown as PanelProps<SimpleOptions>;
  const utils = render(<WeathermapPanel {...props} />);
  return { ...utils, onOptionsChange };
};

const linkPolylines = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('g[data-testid="link"] polyline'));

const pointCount = (polyline: Element) => (polyline.getAttribute('points') ?? '').trim().split(/\s+/).length;

// Edit-mode helpers shared by every describe below. jsdom's PointerEvent does
// not inherit MouseEvent fields (clientX/button/metaKey all arrive undefined),
// so pointer gestures are dispatched as MouseEvents, which carry every field
// exactly as real browsers do.
let getSearchSpy: jest.SpyInstance | undefined;
afterEach(() => {
  getSearchSpy?.mockRestore();
  getSearchSpy = undefined;
});
const enterEditMode = () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
};
const firePointer = (el: Element, type: string, opts: MouseEventInit = {}) =>
  fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...opts }));

describe('polyline links (#332)', () => {
  test('a straight link renders both halves as two-point polylines (unchanged geometry)', () => {
    const { container } = renderPanel();
    const halves = linkPolylines(container);
    expect(halves.length).toBe(2);
    halves.forEach((p) => expect(pointCount(p)).toBe(2));
    // Nodes sit at y=300, so every rendered point stays on that horizontal.
    halves.forEach((p) => {
      (p.getAttribute('points') ?? '')
        .trim()
        .split(/\s+/)
        .forEach((pt) => expect(Number(pt.split(',')[1])).toBeCloseTo(300, 5));
    });
  });

  test('a waypoint bends the drawn path through its exact coordinates', () => {
    const { container } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
    });
    const halves = linkPolylines(container);
    expect(halves.length).toBe(2);
    const allPoints = halves.map((p) => p.getAttribute('points') ?? '').join(' ');
    // The waypoint is an exact vertex of one rendered half.
    expect(allPoints).toContain('260,200');
    // And at least one half now carries more than two points.
    expect(Math.max(...halves.map(pointCount))).toBeGreaterThan(2);
  });

  test('value labels sit on the bent path, not the straight chord', () => {
    const { container } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 300, y: 200 }];
    });
    // Both nodes are at y=300; on the straight chord every label lands at
    // y=300 exactly. On the bent path the label must leave that horizontal.
    const labels = Array.from(container.querySelectorAll('g[font-style="italic"]'));
    expect(labels.length).toBeGreaterThan(0);
    const ys = labels.map((l) => {
      const m = /translate\([-\d.]+,([-\d.]+)\)/.exec(l.getAttribute('transform') ?? '');
      return m ? Number(m[1]) : NaN;
    });
    ys.forEach((y) => expect(y).toBeLessThan(300));
  });

  test('waypoints are render-only state: rendering never writes panel options', () => {
    const { onOptionsChange } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
    });
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('a saved map without waypoints round-trips migration without gaining any', () => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    expect(wm.links[0].waypoints).toBeUndefined();
  });

  test('waypoints survive the versioned migration deep-merge', () => {
    const raw = getData(theme);
    raw.links[0].waypoints = [{ x: 111, y: 222 }];
    const wm = handleVersionedStateUpdates(raw, theme);
    expect(wm.links[0].waypoints).toEqual([{ x: 111, y: 222 }]);
  });
});

// Review hardening (#334): exact-position, side-consistency, and hostile-input
// guarantees on top of the shape assertions above.
describe('polyline links — precision and hardening (#334 review)', () => {
  test('the A value label sits at its exact arc-length position on the bent path', () => {
    const wp = { x: 300, y: 200 };
    const { container } = renderPanel((wm) => {
      wm.links[0].waypoints = [wp];
    });
    const halves = linkPolylines(container);
    const firstPoint = (p: Element) => (p.getAttribute('points') ?? '').trim().split(/\s+/)[0].split(',').map(Number);
    const [ax, ay] = firstPoint(halves[0]);
    const [zx, zy] = firstPoint(halves[1]);
    const path = [{ x: ax, y: ay }, wp, { x: zx, y: zy }];
    // Default labelOffset 55 -> aPct = 27.5, measured from the A node.
    const expected = pointAtPathPercent(path, 0.275);
    const labels = Array.from(container.querySelectorAll('g[font-style="italic"]'));
    const positions = labels.map((l) => {
      const m = /translate\(([-\d.]+),([-\d.]+)\)/.exec(l.getAttribute('transform') ?? '');
      return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
    });
    const match = positions.some((p) => p && Math.abs(p.x - expected.x) < 0.01 && Math.abs(p.y - expected.y) < 0.01);
    expect(match).toBe(true);
  });

  test('a collinear waypoint keeps both port labels on the same side as a straight link', () => {
    const { container } = renderPanel((wm) => {
      wm.links[0].sides.A.portLabel = 'eth-A';
      wm.links[0].sides.Z.portLabel = 'eth-Z';
      // Collinear with the horizontal link: bends nothing visually, but flips
      // hasBends on — the Z label must not switch sides (or rotate) because
      // of the internal path representation.
      wm.links[0].waypoints = [{ x: 300, y: 300 }];
    });
    const texts = Array.from(container.querySelectorAll('text')).filter((t) =>
      ['eth-A', 'eth-Z'].includes(t.textContent ?? '')
    );
    expect(texts).toHaveLength(2);
    const rotations = texts.map((t) => {
      const m = /rotate\(([-\d.]+)\)/.exec(t.parentElement?.getAttribute('transform') ?? '');
      return m ? Number(m[1]) : NaN;
    });
    // Forward-path direction is horizontal: both rotate by 0.
    rotations.forEach((r) => expect(r).toBeCloseTo(0, 5));
    // Same side of the line: both text y offsets are negative (above).
    texts.forEach((t) => expect(Number(t.getAttribute('y'))).toBeLessThan(0));
  });

  test('malformed saved waypoints render sanitized — no NaN reaches the SVG', () => {
    const { container } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: NaN, y: 100 }, 'garbage', { x: 260, y: 200 }, { x: 5, y: Infinity }] as never;
    });
    const halves = linkPolylines(container);
    expect(halves.length).toBe(2);
    const allPoints = halves.map((p) => p.getAttribute('points') ?? '').join(' ');
    expect(allPoints).toContain('260,200'); // the one valid waypoint survives
    expect(allPoints).not.toMatch(/NaN|Infinity/);
    expect(container.innerHTML).not.toContain('NaN');
  });
});

// Canvas waypoint handles + rounded corners (#336 items 1 & 2).
import { locationService } from '@grafana/runtime';

describe('waypoint drag handles and rounded corners (#336)', () => {
  test('handles render only in edit mode, one per waypoint', () => {
    enterEditMode();
    const { container } = renderPanel((wm) => {
      wm.links[0].waypoints = [
        { x: 260, y: 200 },
        { x: 340, y: 220 },
      ];
    });
    expect(container.querySelectorAll('[data-testid="waypoint-handle"]')).toHaveLength(2);
  });

  test('no handles in view mode', () => {
    const { container } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
    });
    expect(container.querySelectorAll('[data-testid="waypoint-handle"]')).toHaveLength(0);
  });

  test('right-clicking a handle removes exactly that waypoint (single commit)', () => {
    enterEditMode();
    const { container, onOptionsChange } = renderPanel((wm) => {
      wm.links[0].waypoints = [
        { x: 260, y: 200 },
        { x: 340, y: 220 },
      ];
    });
    const handles = container.querySelectorAll('[data-testid="waypoint-handle"]');
    fireEvent.contextMenu(handles[0]);
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    const saved = onOptionsChange.mock.calls[0][0].weathermap;
    expect(saved.links[0].waypoints).toEqual([{ x: 340, y: 220 }]);
  });

  test('removing the last waypoint deletes the field entirely', () => {
    enterEditMode();
    const { container, onOptionsChange } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
    });
    fireEvent.contextMenu(container.querySelector('[data-testid="waypoint-handle"]')!);
    const saved = onOptionsChange.mock.calls[0][0].weathermap;
    expect(saved.links[0].waypoints).toBeUndefined();
  });

  test('dragging a handle (pointer events) commits the moved waypoint once, on release', () => {
    enterEditMode();
    const { container, onOptionsChange } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
    });
    const handle = container.querySelector('[data-testid="waypoint-handle"]')!;
    firePointer(handle, 'pointerdown', { clientX: 100, clientY: 100 });
    firePointer(handle, 'pointermove', { clientX: 120, clientY: 90 });
    expect(onOptionsChange).not.toHaveBeenCalled(); // preview only while dragging
    firePointer(handle, 'pointerup', { clientX: 120, clientY: 90 });
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    const saved = onOptionsChange.mock.calls[0][0].weathermap;
    const moved = saved.links[0].waypoints[0];
    expect(moved.x).toBeGreaterThan(260); // moved right
    expect(moved.y).toBeLessThan(200); // moved up
  });

  test('a modifier-key pointerdown never starts a waypoint drag (pan stays pan)', () => {
    enterEditMode();
    const { container, onOptionsChange } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
    });
    const handle = container.querySelector('[data-testid="waypoint-handle"]')!;
    firePointer(handle, 'pointerdown', { clientX: 100, clientY: 100, metaKey: true });
    firePointer(handle, 'pointermove', { clientX: 150, clientY: 60 });
    firePointer(handle, 'pointerup', { clientX: 150, clientY: 60 });
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('a canceled pointer reverts the preview and commits nothing', () => {
    enterEditMode();
    const { container, onOptionsChange } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
    });
    const handle = container.querySelector('[data-testid="waypoint-handle"]')!;
    firePointer(handle, 'pointerdown', { clientX: 100, clientY: 100 });
    firePointer(handle, 'pointermove', { clientX: 140, clientY: 80 });
    firePointer(handle, 'pointercancel');
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('arrow keys nudge a focused handle; Delete removes it', () => {
    enterEditMode();
    const { container, onOptionsChange } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
    });
    const handle = container.querySelector('[data-testid="waypoint-handle"]')!;
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    expect(onOptionsChange.mock.calls[0][0].weathermap.links[0].waypoints[0]).toEqual({ x: 261, y: 200 });
    fireEvent.keyDown(handle, { key: 'ArrowUp', shiftKey: true });
    expect(onOptionsChange.mock.calls[1][0].weathermap.links[0].waypoints[0]).toEqual({ x: 260, y: 190 });
    fireEvent.keyDown(handle, { key: 'Delete' });
    expect(onOptionsChange.mock.calls[2][0].weathermap.links[0].waypoints).toBeUndefined();
  });

  // A screen reader user hears what a control is before using it. "Button" promises
  // that Enter or Space does something, and here neither does: the handle moves
  // with the arrow keys and Delete removes it. So it is announced as a
  // "waypoint handle" whose name says how to use it.
  test('a handle is announced as a waypoint handle, not a button, with its keys in its name', () => {
    enterEditMode();
    const { container, getAllByRole, queryAllByRole } = renderPanel((wm) => {
      wm.links[0].waypoints = [
        { x: 260, y: 200 },
        { x: 340, y: 220 },
      ];
    });
    expect(queryAllByRole('button', { name: /^Waypoint/ })).toHaveLength(0);
    const handles = getAllByRole('group', { name: /^Waypoint \d of link .+\. Arrow keys move, Delete removes\.$/ });
    expect(handles).toHaveLength(2);
    expect(handles).toEqual(Array.from(container.querySelectorAll('[data-testid="waypoint-handle"]')));
    handles.forEach((h) => {
      expect(h.getAttribute('aria-roledescription')).toBe('waypoint handle');
      expect(h.getAttribute('tabindex')).toBe('0');
    });
    expect(handles[1].getAttribute('aria-label')).toMatch(/^Waypoint 2 of link /);
  });

  test('Enter and Space on a handle change nothing; the arrow keys still move it', () => {
    enterEditMode();
    const { container, onOptionsChange } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
    });
    const handle = container.querySelector('[data-testid="waypoint-handle"]')!;
    fireEvent.keyDown(handle, { key: 'Enter' });
    fireEvent.keyDown(handle, { key: ' ' });
    expect(onOptionsChange).not.toHaveBeenCalled();
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(onOptionsChange.mock.calls[0][0].weathermap.links[0].waypoints[0]).toEqual({ x: 260, y: 201 });
  });

  test('right-clicking a link in edit mode inserts a waypoint (VIA double-click untouched)', () => {
    enterEditMode();
    const { container, onOptionsChange } = renderPanel();
    const linkGroup = container.querySelector('g[data-testid="link"]')!;
    fireEvent.contextMenu(linkGroup, { clientX: 300, clientY: 300 });
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    const saved = onOptionsChange.mock.calls[0][0].weathermap;
    // jsdom has no CTM, so the handler falls back to the path midpoint.
    expect(saved.links[0].waypoints).toHaveLength(1);
    const wp = saved.links[0].waypoints[0];
    expect(wp.y).toBeCloseTo(300, 0); // on the horizontal link
  });

  test('double-click on a value label adds a VIA, like double-click on the line', () => {
    // Labels sit ON the line and swallow its pointer events. Right-click was
    // already wired through to them; double-click was not, so VIA creation was
    // silently dead at the middle of a link — the spot users aim for. Both
    // gestures must behave identically wherever you click on a link.
    enterEditMode();
    const { container, onOptionsChange } = renderPanel();
    const label = container.querySelector('g[font-style="italic"]')!;
    expect(label).not.toBeNull();
    fireEvent.doubleClick(label);
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    const saved = onOptionsChange.mock.calls[0][0].weathermap;
    // A VIA splits one link into two and adds a connection node.
    expect(saved.links.length).toBeGreaterThan(1);
    expect(saved.nodes.some((n: { isConnection?: boolean }) => n.isConnection)).toBe(true);
  });

  test('right-click on a value label still adds a waypoint (not a VIA)', () => {
    enterEditMode();
    const { container, onOptionsChange } = renderPanel();
    const label = container.querySelector('g[font-style="italic"]')!;
    fireEvent.contextMenu(label, { clientX: 300, clientY: 300 });
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    const saved = onOptionsChange.mock.calls[0][0].weathermap;
    expect(saved.links[0].waypoints).toHaveLength(1);
  });

  test('cornerRadius flattens bends into curves — the sharp vertex disappears', () => {
    const { container } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
      wm.links[0].cornerRadius = 15;
    });
    const halves = linkPolylines(container);
    const allPoints = halves.map((p) => p.getAttribute('points') ?? '').join(' ');
    expect(allPoints).not.toContain('260,200'); // vertex replaced by curve points
    expect(Math.max(...halves.map(pointCount))).toBeGreaterThan(4); // dense flattening
    expect(allPoints).not.toMatch(/NaN/);
  });
});

// Right-click puts the new waypoint under the pointer (#719), wherever the
// map is panned or zoomed to and however the panel is scaled on screen. The
// panel is 600 × 400 CSS px and shows a 600 × 600 map, fitted by its height:
// 2/3 px per map unit, 100 px free on each side; or a 900 × 300 one, fitted
// by its width: 2/3 px per unit, 100 px free above and below. Laid out here
// as a browser
// would: the svg's box on screen, and its screen CTM, as Chromium gives it
// (the viewBox fitted, without the shift of the group the map is drawn in)
// or as Firefox gives it under an ancestor's CSS zoom (without the zoom).
describe('right-click puts the new waypoint under the pointer (#719)', () => {
  type View = {
    zoomScale?: number;
    offset?: { x: number; y: number };
    // Screen px per CSS px, across and down: transform: scale() or zoom.
    k?: { x: number; y: number };
    firefoxZoom?: boolean;
    // The map's size, in map units: 600 × 600 unless given.
    map?: { width: number; height: number };
  };
  const BOX = { left: 40, top: 30 };
  // On the link from Node A (200, 300) to Node B (400, 300), away from its
  // midpoint (where a click falls back to without a layout).
  const AT = { x: 340, y: 304 };
  const restore: Array<() => void> = [];
  afterEach(() => restore.splice(0).forEach((f) => f()));

  const layOut = (view: View) => {
    const k = view.k ?? { x: 1, y: 1 };
    const zoom = Math.pow(1.2, view.zoomScale ?? 0);
    const offset = view.offset ?? { x: 0, y: 0 };
    const { width: mw, height: mh } = view.map ?? { width: 600, height: 600 };
    const fit = Math.min(600 / (mw * zoom), 400 / (mh * zoom));
    const margin = { x: (600 - mw * zoom * fit) / 2, y: (400 - mh * zoom * fit) / 2 };
    const shift = { x: (mw * zoom - mw) / 2 + offset.x, y: (mh * zoom - mh) / 2 + offset.y };
    const rect = jest.spyOn(SVGElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: SVGElement
    ) {
      const svg = this.tagName === 'svg' && this.id.startsWith('nw-');
      const [w, h] = svg ? [600 * k.x, 400 * k.y] : [0, 0];
      const [left, top] = svg ? [BOX.left, BOX.top] : [0, 0];
      return { x: left, y: top, left, top, width: w, height: h, right: left + w, bottom: top + h } as DOMRect;
    });
    restore.push(() => rect.mockRestore());
    // The svg root's screen CTM, as the browser gives it.
    const ctm = {
      a: view.firefoxZoom ? fit : fit * k.x,
      d: view.firefoxZoom ? fit : fit * k.y,
      e: BOX.left + margin.x * k.x,
      f: BOX.top + margin.y * k.y,
    };
    const matrix = (a: number, d: number, e: number, f: number) => ({
      a,
      b: 0,
      c: 0,
      d,
      e,
      f,
      inverse: () => matrix(1 / a, 1 / d, -e / a, -f / d),
    });
    const point = () => ({
      x: 0,
      y: 0,
      matrixTransform(m: { a: number; d: number; e: number; f: number }) {
        return { x: m.a * this.x + m.e, y: m.d * this.y + m.f };
      },
    });
    Object.defineProperty(SVGElement.prototype, 'getScreenCTM', {
      configurable: true,
      value: () => matrix(ctm.a, ctm.d, ctm.e, ctm.f),
    });
    Object.defineProperty(SVGElement.prototype, 'createSVGPoint', { configurable: true, value: point });
    restore.push(() => {
      delete (SVGElement.prototype as unknown as { getScreenCTM?: unknown }).getScreenCTM;
      delete (SVGElement.prototype as unknown as { createSVGPoint?: unknown }).createSVGPoint;
    });
    // Where map point p is on screen.
    return (p: { x: number; y: number }) => ({
      clientX: BOX.left + k.x * (margin.x + (p.x + shift.x) * fit),
      clientY: BOX.top + k.y * (margin.y + (p.y + shift.y) * fit),
    });
  };

  test.each<[string, View]>([
    ['as saved', {}],
    ['panned', { offset: { x: 60, y: -40 } }],
    ['zoomed in', { zoomScale: 2 }],
    ['zoomed out and panned', { zoomScale: -1, offset: { x: -30, y: 20 } }],
    ['under transform: scale(0.8)', { k: { x: 0.8, y: 0.8 } }],
    ['scaled 0.8 across, 1 down', { k: { x: 0.8, y: 1 } }],
    [
      'zoomed and panned, scaled 0.5 across, 0.8 down',
      { zoomScale: 1, offset: { x: 25, y: 15 }, k: { x: 0.5, y: 0.8 } },
    ],
    ['in Firefox, under an ancestor zoom: 1.1', { k: { x: 1.1, y: 1.1 }, firefoxZoom: true }],
    [
      'in Firefox, under zoom: 1.1, zoomed and panned',
      { zoomScale: 1, offset: { x: 25, y: 15 }, k: { x: 1.1, y: 1.1 }, firefoxZoom: true },
    ],
    ['a wide map', { map: { width: 900, height: 300 } }],
    ['a wide map, zoomed and panned', { map: { width: 900, height: 300 }, zoomScale: 1, offset: { x: -40, y: 10 } }],
  ])('%s', (_label, view) => {
    enterEditMode();
    const { container, onOptionsChange } = renderPanel((wm) => {
      wm.settings.panel.zoomScale = view.zoomScale ?? 0;
      wm.settings.panel.offset = view.offset ?? { x: 0, y: 0 };
      wm.settings.panel.panelSize = view.map ?? { width: 600, height: 600 };
    });
    const screenAt = layOut(view);
    fireEvent.contextMenu(container.querySelector('g[data-testid="link"]')!, screenAt(AT));
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    expect(onOptionsChange.mock.calls[0][0].weathermap.links[0].waypoints).toEqual([AT]);
  });
});

// Link Offset now combines with waypoints (#336 item 3). The whole polyline is
// translated along the A->Z chord normal, so its shape and arc length survive
// intact; waypoints stay STORED unshifted and only the drawing moves.
describe('linkOffset on polyline links (#336)', () => {
  // Every rendered point of both halves, in order.
  const drawnPoints = (container: HTMLElement) =>
    linkPolylines(container).flatMap((p) =>
      (p.getAttribute('points') ?? '')
        .trim()
        .split(/\s+/)
        .map((pt) => {
          const [x, y] = pt.split(',').map(Number);
          return { x, y };
        })
    );

  // The house fixture's nodes both sit at y=300, so the A->Z chord is
  // horizontal and its normal is +y: a linkOffset of 20 shifts the link down
  // by exactly 20.
  test('a straight link with an offset keeps its pre-#336 geometry', () => {
    const { container } = renderPanel((wm) => {
      wm.links[0].linkOffset = 20;
    });
    const halves = linkPolylines(container);
    expect(halves.length).toBe(2);
    halves.forEach((p) => expect(pointCount(p)).toBe(2));
    drawnPoints(container).forEach((p) => expect(p.y).toBeCloseTo(320, 5));
  });

  test('an offset shifts the whole bent path rigidly — same shape, no distortion', () => {
    const bend = (wm: Weathermap) => {
      wm.links[0].waypoints = [
        { x: 260, y: 200 },
        { x: 340, y: 240 },
      ];
      wm.links[0].cornerRadius = 18;
    };
    const plain = drawnPoints(renderPanel(bend).container);
    const shifted = drawnPoints(
      renderPanel((wm) => {
        bend(wm);
        wm.links[0].linkOffset = 20;
      }).container
    );
    // Identical structure (rounding is unaffected) and an exact rigid shift.
    expect(shifted).toHaveLength(plain.length);
    expect(plain.length).toBeGreaterThan(4);
    shifted.forEach((p, i) => {
      expect(p.x).toBeCloseTo(plain[i].x, 5);
      expect(p.y).toBeCloseTo(plain[i].y + 20, 5);
    });
  });

  test('the bend point itself lands at waypoint + offset, not at the stored coordinate', () => {
    const { container } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
      wm.links[0].linkOffset = 20;
    });
    const all = linkPolylines(container)
      .map((p) => p.getAttribute('points') ?? '')
      .join(' ');
    expect(all).toContain('260,220');
    expect(all).not.toContain('260,200');
    expect(all).not.toMatch(/NaN/);
  });

  test('opposite offsets spread a bundle apart without ever touching', () => {
    const bend = (wm: Weathermap) => {
      wm.links[0].waypoints = [{ x: 300, y: 220 }];
    };
    const lo = drawnPoints(
      renderPanel((wm) => {
        bend(wm);
        wm.links[0].linkOffset = -12;
      }).container
    );
    const hi = drawnPoints(
      renderPanel((wm) => {
        bend(wm);
        wm.links[0].linkOffset = 12;
      }).container
    );
    expect(lo).toHaveLength(hi.length);
    lo.forEach((p, i) => expect(hi[i].y - p.y).toBeCloseTo(24, 5));
  });

  test('drag handles sit on the drawn line, at waypoint + offset', () => {
    enterEditMode();
    const { container } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
      wm.links[0].linkOffset = 20;
    });
    const handle = container.querySelector('[data-testid="waypoint-handle"]')!;
    expect(Number(handle.getAttribute('cx'))).toBeCloseTo(260, 5);
    expect(Number(handle.getAttribute('cy'))).toBeCloseTo(220, 5);
  });

  test('dragging an offset link commits stored coordinates — the link never creeps', () => {
    // The failure this guards: mixing drawn and stored space would add
    // linkOffset to the waypoint on every gesture, walking the link away by 20px
    // per drag. A zero-distance drag must round-trip the waypoint unchanged.
    enterEditMode();
    const { container, onOptionsChange } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
      wm.links[0].linkOffset = 20;
    });
    const handle = container.querySelector('[data-testid="waypoint-handle"]')!;
    firePointer(handle, 'pointerdown', { clientX: 100, clientY: 100 });
    firePointer(handle, 'pointermove', { clientX: 100, clientY: 100 });
    firePointer(handle, 'pointerup', { clientX: 100, clientY: 100 });
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    expect(onOptionsChange.mock.calls[0][0].weathermap.links[0].waypoints[0]).toEqual({ x: 260, y: 200 });
  });

  test('keyboard nudges on an offset link stay in stored space', () => {
    enterEditMode();
    const { container, onOptionsChange } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
      wm.links[0].linkOffset = 20;
    });
    fireEvent.keyDown(container.querySelector('[data-testid="waypoint-handle"]')!, { key: 'ArrowRight' });
    expect(onOptionsChange.mock.calls[0][0].weathermap.links[0].waypoints[0]).toEqual({ x: 261, y: 200 });
  });

  test('right-clicking an offset link stores the unshifted waypoint', () => {
    // The click lands on the DRAWN line (y=320 for a 20px offset); the saved
    // waypoint must come back through the offset to y=300, so that turning the
    // offset off leaves the link where it always was.
    enterEditMode();
    const { container, onOptionsChange } = renderPanel((wm) => {
      wm.links[0].linkOffset = 20;
    });
    fireEvent.contextMenu(container.querySelector('g[data-testid="link"]')!, { clientX: 300, clientY: 320 });
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    const saved = onOptionsChange.mock.calls[0][0].weathermap;
    expect(saved.links[0].waypoints).toHaveLength(1);
    expect(saved.links[0].waypoints[0].y).toBeCloseTo(300, 0);
  });

  test('an offset polyline renders without persisting anything', () => {
    const { onOptionsChange } = renderPanel((wm) => {
      wm.links[0].waypoints = [{ x: 260, y: 200 }];
      wm.links[0].linkOffset = 20;
    });
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('linkOffset and waypoints survive the versioned migration together', () => {
    const raw = getData(theme);
    raw.links[0].linkOffset = 14;
    raw.links[0].waypoints = [{ x: 111, y: 222 }];
    const wm = handleVersionedStateUpdates(raw, theme);
    expect(wm.links[0].linkOffset).toBe(14);
    expect(wm.links[0].waypoints).toEqual([{ x: 111, y: 222 }]);
  });
});

// Gradient coloring follows the drawn path (#336 item 4).
describe('gradient coloring on bent links (#336)', () => {
  const withGradient = (mutate?: (wm: Weathermap) => void) =>
    renderPanel((wm) => {
      wm.settings.link.gradientColor = true;
      mutate?.(wm);
    });

  const stopsOf = (container: HTMLElement, which: 'a' | 'z' = 'a') =>
    Array.from(container.querySelectorAll(`linearGradient[id*="-grad-${which}-"] stop`)).map((s) => ({
      offset: s.getAttribute('offset') ?? '',
      color: s.getAttribute('stop-color') ?? '',
    }));

  test('a straight link still renders exactly two stops at 0% and 100%', () => {
    const { container } = withGradient();
    const stops = stopsOf(container);
    expect(stops).toHaveLength(2);
    expect(stops[0].offset).toBe('0%');
    expect(stops[1].offset).toBe('100%');
  });

  test('a bent link renders a stop per path vertex, in non-decreasing order', () => {
    const { container } = withGradient((wm) => {
      wm.links[0].waypoints = [{ x: 300, y: 180 }];
    });
    const stops = stopsOf(container);
    expect(stops.length).toBeGreaterThan(2);
    const offsets = stops.map((s) => parseFloat(s.offset));
    offsets.forEach((o) => {
      expect(o).toBeGreaterThanOrEqual(0);
      expect(o).toBeLessThanOrEqual(100);
      expect(Number.isNaN(o)).toBe(false);
    });
    for (let i = 1; i < offsets.length; i++) {
      expect(offsets[i]).toBeGreaterThanOrEqual(offsets[i - 1]);
    }
    expect(offsets[0]).toBe(0);
    expect(offsets[offsets.length - 1]).toBe(100);
  });

  test('both halves sample identical stops, so there is no break at the arrow tips', () => {
    const { container } = withGradient((wm) => {
      wm.links[0].waypoints = [{ x: 300, y: 180 }];
    });
    expect(stopsOf(container, 'a')).toEqual(stopsOf(container, 'z'));
  });

  test('a rounded bend produces a dense, still-valid stop list', () => {
    const { container } = withGradient((wm) => {
      wm.links[0].waypoints = [
        { x: 260, y: 200 },
        { x: 340, y: 200 },
      ];
      wm.links[0].cornerRadius = 16;
    });
    const stops = stopsOf(container);
    expect(stops.length).toBeGreaterThan(8);
    stops.forEach((s) => {
      expect(s.offset).not.toMatch(/NaN/);
      expect(s.color).not.toMatch(/NaN/);
    });
  });

  test('the gradient axis moves with linkOffset', () => {
    const plain = withGradient();
    const shifted = withGradient((wm) => {
      wm.links[0].linkOffset = 20;
    });
    const axis = (c: HTMLElement) => {
      const g = c.querySelector('linearGradient[id*="-grad-a-"]')!;
      return { y1: Number(g.getAttribute('y1')), y2: Number(g.getAttribute('y2')) };
    };
    const before = axis(plain.container);
    const after = axis(shifted.container);
    expect(after.y1).toBeCloseTo(before.y1 + 20, 5);
    expect(after.y2).toBeCloseTo(before.y2 + 20, 5);
  });

  test('gradient rendering never writes panel options', () => {
    const { onOptionsChange } = withGradient((wm) => {
      wm.links[0].waypoints = [{ x: 300, y: 180 }];
      wm.links[0].linkOffset = 12;
    });
    expect(onOptionsChange).not.toHaveBeenCalled();
  });
});
