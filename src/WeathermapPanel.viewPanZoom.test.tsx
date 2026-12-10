// View-mode pan and zoom never write to the dashboard.
//
// Without the viewZoomPan opt-in (#306), a viewer can still pan with
// Shift/Ctrl/Cmd/middle-button drag and zoom with Shift+wheel. Those gestures
// used to call onOptionsChange, which put one viewer's pan and zoom into the
// dashboard model, and the next save by anyone persisted it. Now they move the
// map for that viewer only: local state that starts from the saved view and
// goes back to it when the saved view changes. Edit mode still saves pan and
// zoom, because that is how an editor sets the default view.
import React from 'react';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { fireEvent, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

const savedView = { offset: { x: 30, y: -20 }, zoomScale: 2 };

const mapWith = (mutate?: (wm: Weathermap) => void) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.settings.panel.offset = { ...savedView.offset };
  wm.settings.panel.zoomScale = savedView.zoomScale;
  mutate?.(wm);
  return wm;
};

const propsFor = (wm: Weathermap, onOptionsChange: jest.Mock) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange,
  }) as unknown as PanelProps<SimpleOptions>;

const renderPanel = (wm = mapWith()) => {
  const onOptionsChange = jest.fn();
  const utils = render(<WeathermapPanel {...propsFor(wm, onOptionsChange)} />);
  const svg = () => utils.container.querySelector('svg[id^="nw-"]') as SVGSVGElement;
  // The group that carries the pan offset.
  const transform = () => utils.container.querySelectorAll('svg[id^="nw-"] > g')[1].getAttribute('transform');
  const viewBox = () => svg().getAttribute('viewBox');
  const rerenderWith = (next: Weathermap) => utils.rerender(<WeathermapPanel {...propsFor(next, onOptionsChange)} />);
  return { ...utils, svg, transform, viewBox, onOptionsChange, rerenderWith };
};

type DragKeys = { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; buttons?: number };

const drag = (svg: SVGSVGElement, keys: DragKeys, dx = 40, dy = 25) => {
  const buttons = keys.buttons ?? 1;
  fireEvent.mouseDown(svg, { ...keys, buttons });
  const move = new MouseEvent('mousemove', { bubbles: true, ...keys, buttons });
  Object.defineProperty(move, 'movementX', { value: dx });
  Object.defineProperty(move, 'movementY', { value: dy });
  fireEvent(svg, move);
  fireEvent.mouseUp(svg, keys);
};

let searchSpy: jest.SpyInstance | undefined;
const setEditMode = (on: boolean) => {
  searchSpy?.mockRestore();
  searchSpy = on
    ? jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'))
    : undefined;
};
afterEach(() => setEditMode(false));

const panGestures: Array<[string, DragKeys]> = [
  ['Shift+drag', { shiftKey: true }],
  ['Ctrl+drag', { ctrlKey: true }],
  ['Cmd+drag', { metaKey: true }],
  ['middle-button drag', { buttons: 4 }],
];

describe('view mode', () => {
  test.each(panGestures)('%s moves the map and writes nothing', (_, keys) => {
    const { svg, transform, onOptionsChange } = renderPanel();
    const before = transform();

    drag(svg(), keys);

    expect(transform()).not.toBe(before);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('Shift+wheel zooms the map and writes nothing', () => {
    const { svg, viewBox, onOptionsChange } = renderPanel();
    const before = viewBox();

    fireEvent.wheel(svg(), { deltaY: 100, shiftKey: true });
    expect(viewBox()).not.toBe(before);
    fireEvent.wheel(svg(), { deltaY: 100, shiftKey: true });

    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('plain wheel still does nothing without the opt-in', () => {
    const { svg, viewBox, onOptionsChange } = renderPanel();
    const before = viewBox();

    fireEvent.wheel(svg(), { deltaY: 100 });

    expect(viewBox()).toBe(before);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('the local view starts from the saved offset and zoom', () => {
    const { transform, viewBox } = renderPanel();
    // Edit mode draws the saved view as is: the reference.
    setEditMode(true);
    const edit = renderPanel();

    expect(transform()).toBe(edit.transform());
    expect(viewBox()).toBe(edit.viewBox());
  });

  test('a change to the saved view resets the local pan and zoom to it', () => {
    const { svg, transform, viewBox, rerenderWith, onOptionsChange } = renderPanel();
    const saved = { transform: transform(), viewBox: viewBox() };
    drag(svg(), { shiftKey: true });
    fireEvent.wheel(svg(), { deltaY: 100, shiftKey: true });
    expect(transform()).not.toBe(saved.transform);
    expect(viewBox()).not.toBe(saved.viewBox);

    // An editor saves a new default view; the viewer's dashboard reloads it.
    const next = mapWith((wm) => {
      wm.settings.panel.offset = { x: 0, y: 0 };
      wm.settings.panel.zoomScale = 0;
    });
    rerenderWith(next);
    const fresh = renderPanel(next);

    expect(transform()).toBe(fresh.transform());
    expect(viewBox()).toBe(fresh.viewBox());
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('an options change that keeps the saved view keeps the local view', () => {
    const { svg, transform, viewBox, rerenderWith } = renderPanel();
    drag(svg(), { shiftKey: true });
    fireEvent.wheel(svg(), { deltaY: 100, shiftKey: true });
    const local = { transform: transform(), viewBox: viewBox() };

    rerenderWith(mapWith((wm) => (wm.nodes[0].label = 'Renamed')));

    expect(transform()).toBe(local.transform);
    expect(viewBox()).toBe(local.viewBox);
  });

  test('with the viewZoomPan opt-in, plain wheel and drag stay local as before (#306)', () => {
    const { svg, transform, viewBox, onOptionsChange } = renderPanel(
      mapWith((wm) => (wm.settings.panel.viewZoomPan = true))
    );
    const before = { transform: transform(), viewBox: viewBox() };

    drag(svg(), {});
    fireEvent.wheel(svg(), { deltaY: 100 });

    expect(transform()).not.toBe(before.transform);
    expect(viewBox()).not.toBe(before.viewBox);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });
});

describe('edit mode still saves pan and zoom', () => {
  beforeEach(() => setEditMode(true));

  test.each(panGestures)('%s writes the new offset once', (_, keys) => {
    const { svg, onOptionsChange } = renderPanel();

    drag(svg(), keys);

    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    const offset = onOptionsChange.mock.calls[0][0].weathermap.settings.panel.offset;
    expect(offset).not.toEqual(savedView.offset);
  });

  test.each([
    ['wheel', {}],
    ['Shift+wheel', { shiftKey: true }],
  ])('%s writes the new zoomScale', (_, keys) => {
    const { svg, onOptionsChange } = renderPanel();

    fireEvent.wheel(svg(), { deltaY: 100, ...keys });

    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    expect(onOptionsChange.mock.calls[0][0].weathermap.settings.panel.zoomScale).toBe(savedView.zoomScale + 1);
  });

  test('a viewer’s local pan and zoom are dropped on entering edit mode', () => {
    setEditMode(false);
    const { svg, transform, viewBox, rerenderWith } = renderPanel();
    const saved = { transform: transform(), viewBox: viewBox() };
    drag(svg(), { shiftKey: true });
    fireEvent.wheel(svg(), { deltaY: 100, shiftKey: true });

    setEditMode(true);
    rerenderWith(mapWith());

    expect(transform()).toBe(saved.transform);
    expect(viewBox()).toBe(saved.viewBox);
  });
});
