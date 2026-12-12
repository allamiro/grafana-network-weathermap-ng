// View-mode zoom & pan (#306): opt-in wheel zoom and drag pan while VIEWING
// a dashboard. The viewer's zoom/pan is local browser state — it must never
// be written into the saved panel options — and double-click resets it.
// jsdom runs without ?editPanel, so these tests exercise real view mode.
import React from 'react';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { locationService } from '@grafana/runtime';
import { WeathermapPanel } from 'WeathermapPanel';
import { SimpleOptions, Weathermap } from 'types';
import { getData, theme } from 'testData';
import { handleVersionedStateUpdates } from 'utils';
import { hover } from './test/hover';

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
  const svg = utils.container.querySelector('svg[id^="nw-"]')! as SVGSVGElement;
  return { ...utils, svg, onOptionsChange, savedWidth: wm.settings.panel.panelSize.width };
};

const viewBoxWidth = (svg: SVGSVGElement) => Number(svg.getAttribute('viewBox')!.split(' ')[2]);

describe('view-mode zoom & pan (#306)', () => {
  test('without the opt-in, plain wheel does nothing in view mode (page scroll preserved)', () => {
    const { svg, onOptionsChange, savedWidth } = renderPanel();
    fireEvent.wheel(svg, { deltaY: 100 });
    expect(viewBoxWidth(svg)).toBe(savedWidth);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('without the opt-in, Shift+wheel zooms locally and never writes the panel options', () => {
    const { svg, onOptionsChange, savedWidth } = renderPanel();
    fireEvent.wheel(svg, { deltaY: 100, shiftKey: true });
    expect(viewBoxWidth(svg)).toBeCloseTo(savedWidth * 1.2, 6);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('with the opt-in, wheel zooms locally and never writes the panel options', () => {
    const { svg, onOptionsChange, savedWidth } = renderPanel((wm) => {
      wm.settings.panel.viewZoomPan = true;
    });
    fireEvent.wheel(svg, { deltaY: 100 }); // zoom out one step
    expect(viewBoxWidth(svg)).toBeCloseTo(savedWidth * 1.2, 6);
    fireEvent.wheel(svg, { deltaY: -100 }); // and back in
    expect(viewBoxWidth(svg)).toBeCloseTo(savedWidth, 6);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('double-click resets the viewer-local zoom and pan to the saved view', () => {
    const { svg, onOptionsChange, savedWidth } = renderPanel((wm) => {
      wm.settings.panel.viewZoomPan = true;
    });
    fireEvent.wheel(svg, { deltaY: 100 });
    fireEvent.wheel(svg, { deltaY: 100 });
    expect(viewBoxWidth(svg)).toBeCloseTo(savedWidth * 1.44, 6);
    fireEvent.doubleClick(svg);
    expect(viewBoxWidth(svg)).toBeCloseTo(savedWidth, 6);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('plain left-drag pans in view mode and the pan is never persisted', () => {
    const { svg, container, onOptionsChange } = renderPanel((wm) => {
      wm.settings.panel.viewZoomPan = true;
    });
    const group = container.querySelectorAll('svg[id^="nw-"] > g')[1] as SVGGElement;
    const before = group.getAttribute('transform');

    fireEvent.mouseDown(svg, { buttons: 1 });
    const move = new MouseEvent('mousemove', { bubbles: true, buttons: 1 });
    Object.defineProperty(move, 'movementX', { value: 40 });
    Object.defineProperty(move, 'movementY', { value: 25 });
    // fireEvent, not svg.dispatchEvent: it wraps the pan's state update in
    // act() (#577).
    fireEvent(svg, move);
    fireEvent.mouseUp(svg);

    expect(group.getAttribute('transform')).not.toBe(before);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('without the opt-in, plain left-drag does not pan (legacy behavior)', () => {
    const { svg, container, onOptionsChange } = renderPanel();
    const group = container.querySelectorAll('svg[id^="nw-"] > g')[1] as SVGGElement;
    const before = group.getAttribute('transform');

    fireEvent.mouseDown(svg, { buttons: 1 });
    const move = new MouseEvent('mousemove', { bubbles: true, buttons: 1 });
    Object.defineProperty(move, 'movementX', { value: 40 });
    Object.defineProperty(move, 'movementY', { value: 25 });
    fireEvent(svg, move);

    expect(group.getAttribute('transform')).toBe(before);
    // Nothing moved, so mouse-up has nothing to persist.
    fireEvent.mouseUp(svg);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });
});

// Phones and tablets (#573). With the opt-in, one finger pans the map and two
// pinch-zoom it, instead of scrolling or zooming the page. Without it, touch
// is left alone, so the page scrolls past the map as before.
describe('view-mode touch pan and pinch zoom (#573)', () => {
  const finger = (identifier: number, clientX: number, clientY: number) => ({ identifier, clientX, clientY });
  type Finger = ReturnType<typeof finger>;
  const down = (svg: SVGSVGElement, touches: Finger[], changed: Finger[]) =>
    fireEvent.touchStart(svg, { touches, changedTouches: changed });
  const move = (touches: Finger[], changed: Finger[]) =>
    fireEvent.touchMove(document, { touches, changedTouches: changed });
  const up = (touches: Finger[], changed: Finger[]) =>
    fireEvent.touchEnd(document, { touches, changedTouches: changed });

  // The svg on screen at (0, 0), at the size it is drawn. jsdom lays nothing
  // out, so its rect is otherwise all zeros.
  const placeAtOrigin = (svg: SVGSVGElement) => {
    const width = Number(svg.getAttribute('width'));
    const height = Number(svg.getAttribute('height'));
    jest
      .spyOn(svg, 'getBoundingClientRect')
      .mockReturnValue({ left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0 } as DOMRect);
  };

  // The map point drawn at a screen point, worked out from what was rendered:
  // the viewBox (fitted into the svg as preserveAspectRatio's default,
  // xMidYMid meet, does) and the pan group's translate. This is SVG's own
  // geometry, not the panel's pan and zoom maths, so it checks that maths.
  const mapPointAt = (svg: SVGSVGElement, x: number, y: number) => {
    const [, , vw, vh] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    const width = Number(svg.getAttribute('width'));
    const height = Number(svg.getAttribute('height'));
    const k = Math.min(width / vw, height / vh);
    const group = svg.querySelectorAll(':scope > g')[1];
    const [, tx, ty] = /translate\(([^,]+),\s*([^)]+)\)/.exec(group.getAttribute('transform')!)!.map(Number);
    return { x: (x - (width - vw * k) / 2) / k - tx, y: (y - (height - vh * k) / 2) / k - ty };
  };
  const expectClose = (actual: { x: number; y: number }, expected: { x: number; y: number }) => {
    expect(actual.x).toBeCloseTo(expected.x, 6);
    expect(actual.y).toBeCloseTo(expected.y, 6);
  };

  const withTouch = () =>
    renderPanel((wm) => {
      wm.settings.panel.viewZoomPan = true;
      // Start away from the default view, so the maths can't lean on zeros.
      wm.settings.panel.zoomScale = 2;
      wm.settings.panel.offset = { x: 30, y: -20 };
    });

  test('one finger drags the map with it, and the page does not scroll', () => {
    const { svg, onOptionsChange } = withTouch();
    placeAtOrigin(svg);
    const grabbed = mapPointAt(svg, 100, 120);

    // touchstart is not cancelled, so a tap still opens a tooltip.
    expect(down(svg, [finger(1, 100, 120)], [finger(1, 100, 120)])).toBe(true);
    // touchmove is: the page doesn't scroll.
    expect(move([finger(1, 160, 150)], [finger(1, 160, 150)])).toBe(false);
    move([finger(1, 190, 100)], [finger(1, 190, 100)]);
    up([], [finger(1, 190, 100)]);

    expectClose(mapPointAt(svg, 190, 100), grabbed);
    expect(svg.style.touchAction).toBe('none');
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('a one-finger drag pans as far as the same mouse drag', () => {
    const mouse = withTouch();
    fireEvent.mouseDown(mouse.svg, { buttons: 1 });
    const drag = new MouseEvent('mousemove', { bubbles: true, buttons: 1 });
    Object.defineProperty(drag, 'movementX', { value: 40 });
    Object.defineProperty(drag, 'movementY', { value: 25 });
    fireEvent(mouse.svg, drag);
    fireEvent.mouseUp(mouse.svg);
    const mouseView = mapPointAt(mouse.svg, 0, 0);
    mouse.unmount();

    const { svg } = withTouch();
    down(svg, [finger(1, 100, 100)], [finger(1, 100, 100)]);
    move([finger(1, 140, 125)], [finger(1, 140, 125)]);
    up([], [finger(1, 140, 125)]);
    expectClose(mapPointAt(svg, 0, 0), mouseView);
  });

  test('two fingers zoom around their midpoint, and the page does not zoom', () => {
    const { svg, onOptionsChange } = withTouch();
    placeAtOrigin(svg);
    const width = viewBoxWidth(svg);
    down(svg, [finger(1, 200, 150)], [finger(1, 200, 150)]);
    down(svg, [finger(1, 200, 150), finger(2, 300, 150)], [finger(2, 300, 150)]);
    const pinched = mapPointAt(svg, 250, 150);

    // Twice as far apart: the map is drawn twice as large (half the viewBox).
    const spread = [finger(1, 150, 150), finger(2, 350, 150)];
    expect(move(spread, spread)).toBe(false);
    expect(viewBoxWidth(svg)).toBeCloseTo(width / 2, 6);
    expectClose(mapPointAt(svg, 250, 150), pinched);

    // Both fingers move together: the map follows their midpoint.
    const moved = [finger(1, 190, 110), finger(2, 390, 110)];
    move(moved, moved);
    expectClose(mapPointAt(svg, 290, 110), pinched);

    // Pinching back in zooms out again.
    const closer = [finger(1, 240, 110), finger(2, 340, 110)];
    move(closer, closer);
    expect(viewBoxWidth(svg)).toBeCloseTo(width, 6);
    expectClose(mapPointAt(svg, 290, 110), pinched);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('lifting one finger mid-pinch leaves the map under the other one', () => {
    const { svg } = withTouch();
    placeAtOrigin(svg);
    down(svg, [finger(1, 200, 150)], [finger(1, 200, 150)]);
    down(svg, [finger(1, 200, 150), finger(2, 300, 150)], [finger(2, 300, 150)]);
    const spread = [finger(1, 150, 150), finger(2, 350, 150)];
    move(spread, spread);
    const zoomed = viewBoxWidth(svg);

    up([finger(2, 350, 150)], [finger(1, 150, 150)]);
    const underFinger = mapPointAt(svg, 350, 150);
    // The remaining finger pans from where it is: no jump to the old midpoint,
    // and no more zooming.
    expect(move([finger(2, 300, 190)], [finger(2, 300, 190)])).toBe(false);
    expectClose(mapPointAt(svg, 300, 190), underFinger);
    expect(viewBoxWidth(svg)).toBeCloseTo(zoomed, 6);

    up([], [finger(2, 300, 190)]);
    expect(move([finger(2, 0, 0)], [finger(2, 0, 0)])).toBe(true);
  });

  test('a double tap goes back to the saved view', () => {
    const { svg } = withTouch();
    const saved = { width: viewBoxWidth(svg), origin: mapPointAt(svg, 0, 0) };
    down(svg, [finger(1, 200, 150)], [finger(1, 200, 150)]);
    down(svg, [finger(1, 200, 150), finger(2, 300, 150)], [finger(2, 300, 150)]);
    const spread = [finger(1, 150, 170), finger(2, 350, 170)];
    move(spread, spread);
    up([], spread);
    expect(viewBoxWidth(svg)).not.toBeCloseTo(saved.width, 6);

    for (const id of [3, 4]) {
      down(svg, [finger(id, 120, 120)], [finger(id, 120, 120)]);
      up([], [finger(id, 120, 120)]);
    }
    expect(viewBoxWidth(svg)).toBeCloseTo(saved.width, 6);
    expectClose(mapPointAt(svg, 0, 0), saved.origin);
  });

  test('a touch pan closes a tooltip a tap opened, which the map would leave behind', async () => {
    const { svg } = withTouch();
    const link = screen.getAllByTestId('link')[0].firstChild as Element;
    await hover(link, { clientX: 100, clientY: 150 });
    expect(screen.getByTestId('weathermap-link-tooltip')).toBeInTheDocument();

    down(svg, [finger(1, 100, 150)], [finger(1, 100, 150)]);
    move([finger(1, 140, 150)], [finger(1, 140, 150)]);
    expect(screen.queryByTestId('weathermap-link-tooltip')).not.toBeInTheDocument();
    up([], [finger(1, 140, 150)]);
  });

  test('without the opt-in, touch belongs to the page as before', () => {
    const { svg } = renderPanel();
    const before = { width: viewBoxWidth(svg), origin: mapPointAt(svg, 0, 0) };

    expect(svg.style.touchAction).not.toBe('none');
    expect(down(svg, [finger(1, 100, 100)], [finger(1, 100, 100)])).toBe(true);
    // Not cancelled, so the page scrolls; and the map stays put.
    expect(move([finger(1, 160, 40)], [finger(1, 160, 40)])).toBe(true);
    down(svg, [finger(1, 160, 40), finger(2, 300, 40)], [finger(2, 300, 40)]);
    const spread = [finger(1, 100, 40), finger(2, 400, 40)];
    expect(move(spread, spread)).toBe(true);
    up([], spread);

    expect(viewBoxWidth(svg)).toBe(before.width);
    expect(mapPointAt(svg, 0, 0)).toEqual(before.origin);
  });

  test('in edit mode, touch on the map is left to node dragging and the page', () => {
    const search = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    try {
      const { svg, onOptionsChange } = withTouch();
      const before = mapPointAt(svg, 0, 0);
      expect(svg.style.touchAction).not.toBe('none');
      down(svg, [finger(1, 100, 100)], [finger(1, 100, 100)]);
      expect(move([finger(1, 160, 40)], [finger(1, 160, 40)])).toBe(true);
      up([], [finger(1, 160, 40)]);
      expect(mapPointAt(svg, 0, 0)).toEqual(before);
      expect(onOptionsChange).not.toHaveBeenCalled();
    } finally {
      search.mockRestore();
    }
  });

  // An ancestor that scales the panel (transform: scale(), or zoom, as kiosk
  // and TV setups use) draws it `k` times its CSS size, while the fingers
  // still come in screen pixels. Read as CSS pixels, a 20 px finger move at
  // 0.5 panned the map 10 px on screen, and a pinch away from the centre
  // slid the map out from under the fingers.
  describe('under a scaled panel', () => {
    // The panel and its svg on screen from (0, 0), `k` times their layout
    // size, across and down. jsdom lays nothing out, so the panel's layout
    // size (offsetWidth, the size it has before any ancestor scales it) is
    // given too: that's how the panel's scale on screen is read.
    type Scale = { x: number; y: number };
    const scaleOnScreen = (svg: SVGSVGElement, k: Scale) => {
      const panel = svg.parentElement!;
      const box = (width: number, height: number) =>
        ({ left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0 }) as DOMRect;
      Object.defineProperty(panel, 'offsetWidth', { configurable: true, value: 600 });
      Object.defineProperty(panel, 'offsetHeight', { configurable: true, value: 400 });
      jest.spyOn(panel, 'getBoundingClientRect').mockReturnValue(box(600 * k.x, 400 * k.y));
      const width = Number(svg.getAttribute('width'));
      const height = Number(svg.getAttribute('height'));
      jest.spyOn(svg, 'getBoundingClientRect').mockReturnValue(box(width * k.x, height * k.y));
      // The map point under a screen point: the svg point k times nearer
      // the corner.
      return (x: number, y: number) => mapPointAt(svg, x / k.x, y / k.y);
    };
    // Down (0.5, 0.8) and up (1.1, as zoom: 1.1 does), and squeezed one way
    // only (scale(0.8, 1), scale(0.5, 0.8)), so neither axis can be worked out
    // with the other's scale.
    const SCALES: Array<[string, Scale]> = [
      ['0.5', { x: 0.5, y: 0.5 }],
      ['0.8', { x: 0.8, y: 0.8 }],
      ['1.1', { x: 1.1, y: 1.1 }],
      ['0.8 across, 1 down', { x: 0.8, y: 1 }],
      ['0.5 across, 0.8 down', { x: 0.5, y: 0.8 }],
    ];

    test.each(SCALES)('at %s, one finger keeps the map point it grabbed under it', (_, k) => {
      const { svg } = withTouch();
      const mapAt = scaleOnScreen(svg, k);
      const grabbed = mapAt(100, 120);

      down(svg, [finger(1, 100, 120)], [finger(1, 100, 120)]);
      move([finger(1, 160, 150)], [finger(1, 160, 150)]);
      move([finger(1, 190, 100)], [finger(1, 190, 100)]);
      up([], [finger(1, 190, 100)]);

      expectClose(mapAt(190, 100), grabbed);
    });

    test.each(SCALES)('at %s, a pinch away from the centre keeps the map under the fingers', (_, k) => {
      const { svg } = withTouch();
      const mapAt = scaleOnScreen(svg, k);
      const width = viewBoxWidth(svg);
      // Left of and above the svg's centre on screen at every k here.
      down(svg, [finger(1, 60, 50)], [finger(1, 60, 50)]);
      down(svg, [finger(1, 60, 50), finger(2, 120, 50)], [finger(2, 120, 50)]);
      const pinched = mapAt(90, 50);

      const spread = [finger(1, 30, 50), finger(2, 150, 50)];
      move(spread, spread);
      expect(viewBoxWidth(svg)).toBeCloseTo(width / 2, 6);
      expectClose(mapAt(90, 50), pinched);

      // The fingers move together, away from the centre: the map goes with
      // their midpoint.
      const moved = [finger(1, 10, 30), finger(2, 130, 30)];
      move(moved, moved);
      expectClose(mapAt(70, 30), pinched);
      up([], moved);
    });
  });
});
