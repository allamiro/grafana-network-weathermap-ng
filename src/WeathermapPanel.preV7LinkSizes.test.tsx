// Maps saved by the original knightss27 plugin before its schema v7 (plugin
// 0.3.1 and earlier) set one link width and one arrow size for the whole map:
// settings.link.stroke.width and settings.linkArrow. Its v7 moved both into
// each link (links[].stroke, links[].arrows), and no migration carried them
// over, so such maps drew every link 8 px wide with 8x10 arrows (#585).
import React from 'react';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { render, screen } from '@testing-library/react';
import { locationService } from '@grafana/runtime';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { CURRENT_VERSION, handleVersionedStateUpdates } from './utils';
import { getData, theme } from './testData';
import { deepFreeze } from './test/deepFreeze';

// The panel writes a migration back only in the panel editor (#575).
let getSearchSpy: jest.SpyInstance | undefined;
const enterEditMode = () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
};
afterEach(() => {
  getSearchSpy?.mockRestore();
  getSearchSpy = undefined;
});

type Json = Record<string, unknown>;

const WIDTH = 3;
const ARROWS = { width: 4, height: 5, offset: 1 };

// The same two-link map as each schema saved it: before v7 (`version` 0-6,
// or none at all), and at v7.
const savedAt = (version: number | undefined): Weathermap => {
  const wm = JSON.parse(JSON.stringify(getData(theme))) as Json & {
    settings: Json & { link: Json & { stroke: Json } };
    links: Json[];
  };
  wm.links.push({ ...JSON.parse(JSON.stringify(wm.links[0])), id: 'nw-link-1' });
  if (version === undefined) {
    delete wm.version;
  } else {
    wm.version = version;
  }
  if (version !== undefined && version >= 7) {
    wm.links.forEach((l) => {
      l.stroke = WIDTH;
      l.arrows = { ...ARROWS };
    });
  } else {
    wm.settings.link.stroke.width = WIDTH;
    wm.settings.linkArrow = { ...ARROWS };
    wm.links.forEach((l) => {
      delete l.stroke;
      delete l.arrows;
    });
  }
  return wm as unknown as Weathermap;
};

const PRE_V7 = [undefined, 0, 1, 2, 3, 4, 5, 6];

describe('migrating a map saved before schema v7 (#585)', () => {
  test.each(PRE_V7)('version %p: every link gets the map-wide width and arrow size', (version) => {
    const migrated = handleVersionedStateUpdates(deepFreeze(savedAt(version)), theme);

    expect(migrated.links.map((l) => l.stroke)).toEqual([WIDTH, WIDTH]);
    expect(migrated.links.map((l) => l.arrows)).toEqual([ARROWS, ARROWS]);
    expect(migrated.version).toBe(CURRENT_VERSION);
  });

  test.each(PRE_V7)('version %p: migrates to what the same map saved at v7 migrates to', (version) => {
    const migrated = handleVersionedStateUpdates(savedAt(version), theme);

    expect(migrated.links).toEqual(handleVersionedStateUpdates(savedAt(7), theme).links);
  });

  test('a link with a width and arrows of its own keeps them', () => {
    const wm = savedAt(6);
    wm.links[1].stroke = 12;
    wm.links[1].arrows = { width: 14, height: 16, offset: 4 };

    const migrated = handleVersionedStateUpdates(wm, theme);

    expect(migrated.links.map((l) => l.stroke)).toEqual([WIDTH, 12]);
    expect(migrated.links[1].arrows).toEqual({ width: 14, height: 16, offset: 4 });
  });

  test('a saved null is no width or arrows of its own, as Grafana 12 loads it', () => {
    const wm = savedAt(6) as unknown as { links: Json[] };
    wm.links[0].stroke = null;
    wm.links[0].arrows = null;

    const migrated = handleVersionedStateUpdates(wm as unknown as Weathermap, theme);

    expect(migrated.links[0].stroke).toBe(WIDTH);
    expect(migrated.links[0].arrows).toEqual(ARROWS);
  });

  test('a partial arrow size keeps the defaults for the rest', () => {
    const wm = savedAt(5) as unknown as { settings: Json };
    wm.settings.linkArrow = { width: 4, height: 'tall' };

    const migrated = handleVersionedStateUpdates(wm as unknown as Weathermap, theme);

    expect(migrated.links[0].arrows).toEqual({ width: 4, height: 10, offset: 2 });
  });

  test('a width that is not a finite number is left out', () => {
    const wm = savedAt(5) as unknown as { settings: { link: { stroke: Json } } };
    wm.settings.link.stroke.width = '3';

    expect(handleVersionedStateUpdates(wm as unknown as Weathermap, theme).links[0].stroke).toBe(8);
  });

  // Controls: schema v7 and later never read the old settings.
  test.each([7, 13, CURRENT_VERSION])('version %p: old map-wide settings left in the map are ignored', (version) => {
    const wm = savedAt(version) as unknown as { settings: Json & { link: { stroke: Json } }; links: Json[] };
    wm.settings.link.stroke.width = 20;
    wm.settings.linkArrow = { width: 20, height: 20, offset: 5 };
    delete wm.links[0].stroke;
    delete wm.links[0].arrows;

    const migrated = handleVersionedStateUpdates(wm as unknown as Weathermap, theme);

    expect(migrated.links.map((l) => l.stroke)).toEqual([8, WIDTH]);
    expect(migrated.links[0].arrows).toEqual({ width: 8, height: 10, offset: 2 });
  });
});

const panelProps = (weathermap: Weathermap, onOptionsChange = jest.fn()) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap },
    width: 600,
    height: 400,
    onOptionsChange,
  }) as unknown as PanelProps<SimpleOptions>;

// SVG ids carry React's per-render id: the same map rendered twice differs
// only there.
const markup = (container: HTMLElement) => container.innerHTML.replace(/wm-1-[^-"]+/g, 'wm-1-ID');

describe('the panel (#585)', () => {
  test.each(PRE_V7)('version %p: draws the links as the same map saved at v7', (version) => {
    const v7 = render(<WeathermapPanel {...panelProps(savedAt(7))} />);
    const expected = markup(v7.container);
    v7.unmount();

    const { container } = render(<WeathermapPanel {...panelProps(deepFreeze(savedAt(version)))} />);

    expect(screen.getAllByTestId('link')).toHaveLength(2);
    expect(markup(container)).toBe(expected);
  });

  test('the migration it writes back carries the width and arrow size in each link', () => {
    enterEditMode();
    const onOptionsChange = jest.fn();
    render(<WeathermapPanel {...panelProps(deepFreeze(savedAt(6)), onOptionsChange)} />);

    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    const written = onOptionsChange.mock.calls[0][0].weathermap as Weathermap;
    expect(written.links.map((l) => [l.stroke, l.arrows])).toEqual([
      [WIDTH, ARROWS],
      [WIDTH, ARROWS],
    ]);
  });
});
