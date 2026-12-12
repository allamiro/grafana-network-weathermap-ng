// A saved map whose settings have the wrong type (#584): a number or a string
// where a settings block belongs ("fontSizing": "fixed", "link.stroke": 5, as
// the sample dashboard that `npm run server` provisions had them since
// v1.0.0), or numbers saved as strings ("width": "600", as some provisioning
// templates write them). The migration kept these, so its output still
// needed migrating: the panel wrote the map back every time Grafana handed
// it over, the sample drew NaN-sized boxes until the tab hung, and the
// editor crashed reading "fixed".link.
import fs from 'fs';
import path from 'path';
import React, { useState } from 'react';
import {
  createTheme,
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelProps,
  StandardEditorProps,
  toDataFrame,
} from '@grafana/data';
import { act, render, screen } from '@testing-library/react';
import { locationService } from '@grafana/runtime';
import { WeathermapPanel } from './WeathermapPanel';
import { WeathermapBuilder } from './forms/WeathermapBuilder';
import { SimpleOptions, Weathermap } from './types';
import { handleVersionedStateUpdates, needsMigration } from './utils';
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

// A complete current-version map, as this release saves it.
const completeMap = (): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.links[0].sides.A.query = 'A QUERY';
  wm.links[0].sides.Z.query = 'Z QUERY';
  return JSON.parse(JSON.stringify(wm));
};

// The settings render code reads directly (needsMigration checks each), and
// the type each needs.
const REQUIRED: Array<[string, 'number' | 'string']> = [
  ['link.spacing.horizontal', 'number'],
  ['link.spacing.vertical', 'number'],
  ['link.stroke.color', 'string'],
  ['link.label.background', 'string'],
  ['link.label.border', 'string'],
  ['link.label.font', 'string'],
  ['fontSizing.node', 'number'],
  ['fontSizing.link', 'number'],
  ['panel.panelSize.width', 'number'],
  ['panel.panelSize.height', 'number'],
  ['panel.offset.x', 'number'],
  ['panel.offset.y', 'number'],
  ['panel.zoomScale', 'number'],
  ['panel.backgroundColor', 'string'],
  ['tooltip.fontSize', 'number'],
  ['scale.position.x', 'number'],
  ['scale.position.y', 'number'],
  ['scale.size.width', 'number'],
  ['scale.size.height', 'number'],
  ['scale.fontSizing.title', 'number'],
  ['scale.fontSizing.threshold', 'number'],
];

const get = (o: unknown, dotted: string): unknown =>
  dotted.split('.').reduce((acc: unknown, k) => (acc as Json | undefined)?.[k], o);
const set = (o: unknown, dotted: string, value: unknown) => {
  const keys = dotted.split('.');
  const parent = keys.length > 1 ? get(o, keys.slice(0, -1).join('.')) : o;
  (parent as Json)[keys[keys.length - 1]] = value;
};

// Each required setting, and each settings block on its way, saved as a value
// of every wrong type JSON can hold.
const WRONG: unknown[] = ['fixed', 5, true, [], {}];
const shapes: Array<[string, string, unknown]> = [];
const blocks = new Set<string>();
for (const [leaf, type] of REQUIRED) {
  const keys = leaf.split('.');
  keys.slice(0, -1).forEach((_, i) => blocks.add(keys.slice(0, i + 1).join('.')));
  WRONG.filter((v) => (type === 'string' ? typeof v !== 'string' : typeof v !== 'number')).forEach((v) =>
    shapes.push([leaf, JSON.stringify(v), v])
  );
}
blocks.forEach((block) =>
  WRONG.filter((v) => typeof v !== 'object' || Array.isArray(v)).forEach((v) =>
    shapes.push([block, JSON.stringify(v), v])
  )
);

describe('the migration gives every setting the type render code needs (#584)', () => {
  test.each(shapes)('settings.%s saved as %s: the migrated map needs no more migrating', (where, _label, value) => {
    const saved = completeMap();
    set(saved.settings, where, value);
    expect(needsMigration(saved)).toBe(true);

    const migrated = handleVersionedStateUpdates(deepFreeze(saved), theme);

    expect(needsMigration(migrated)).toBe(false);
    // What the map did not get wrong is kept.
    expect(migrated.nodes).toEqual(saved.nodes);
    expect(migrated.links).toEqual(saved.links);
  });

  test('settings saved as a string are replaced by the defaults', () => {
    const saved = completeMap() as unknown as Json;
    saved.settings = 'default';

    const migrated = handleVersionedStateUpdates(saved as unknown as Weathermap, theme);

    expect(needsMigration(migrated)).toBe(false);
    expect(migrated.settings).toEqual(
      handleVersionedStateUpdates({ ...completeMap(), settings: undefined } as never, theme).settings
    );
  });

  test.each([false, 0, ''])('a grid saved as %p gets the default grid', (grid) => {
    const saved = completeMap();
    (saved.settings.panel as unknown as Json).grid = grid;

    const migrated = handleVersionedStateUpdates(saved, theme);

    expect(migrated.settings.panel.grid).toEqual({ enabled: false, size: 10, guidesEnabled: false });
    expect(needsMigration(migrated)).toBe(false);
  });

  test('a block of the wrong type gets its defaults; its siblings keep their saved values', () => {
    const saved = completeMap();
    (saved.settings as unknown as Json).fontSizing = 'fixed';
    (saved.settings.link as unknown as Json).stroke = 5;
    saved.settings.link.spacing.horizontal = 33;

    const migrated = handleVersionedStateUpdates(saved, theme);

    expect(migrated.settings.fontSizing).toEqual({ node: 10, link: 7 });
    expect(migrated.settings.link.stroke).toEqual({ color: theme.colors.secondary.main });
    expect(migrated.settings.link.spacing.horizontal).toBe(33);
  });

  test('numbers saved as strings become those numbers', () => {
    const saved = completeMap();
    const size = saved.settings.panel.panelSize as unknown as Json;
    size.width = '650';
    size.height = ' 410 ';
    (saved.settings.fontSizing as unknown as Json).node = '12.5';
    (saved.settings.panel as unknown as Json).zoomScale = '-1';

    const migrated = handleVersionedStateUpdates(saved, theme);

    expect(migrated.settings.panel.panelSize).toEqual({ width: 650, height: 410 });
    expect(migrated.settings.fontSizing.node).toBe(12.5);
    expect(migrated.settings.panel.zoomScale).toBe(-1);
  });

  test('a string that is not a number gets the default', () => {
    const saved = completeMap();
    (saved.settings.panel.panelSize as unknown as Json).width = 'wide';
    (saved.settings.fontSizing as unknown as Json).link = '';

    const migrated = handleVersionedStateUpdates(saved, theme);

    expect(migrated.settings.panel.panelSize.width).toBe(600);
    expect(migrated.settings.fontSizing.link).toBe(7);
  });
});

// Every map this repository ships: the sample dashboard and every demo.
const ROOT = path.join(__dirname, '..');
const shipped = ['provisioning/dashboards', 'testing/grafana/dashboards'].flatMap((dir) =>
  fs
    .readdirSync(path.join(ROOT, dir))
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => {
      const dashboard = JSON.parse(fs.readFileSync(path.join(ROOT, dir, f), 'utf8'));
      const panels: Json[] = (dashboard.panels ?? []).flatMap((p: Json) => [p, ...((p.panels as Json[]) ?? [])]);
      return panels
        .filter((p) => p.type === 'tamirsuliman-weathermap-panel' && (p.options as Json)?.weathermap)
        .map((p) => [`${dir}/${f}: ${p.title}`, (p.options as Json).weathermap as Weathermap] as const);
    })
);

describe('every map the repository ships', () => {
  test('there are maps to check', () => expect(shipped.length).toBeGreaterThan(40));

  test.each(shipped)('%s needs no more migrating once migrated', (_name, wm) => {
    expect(needsMigration(handleVersionedStateUpdates(wm, createTheme()))).toBe(false);
  });
});

const panelProps = (weathermap: Weathermap, onOptionsChange: (o: SimpleOptions) => void) =>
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

// Grafana hands each write back to the panel as its new options. Capped, so a
// loop ends the test instead of hanging it.
const CAP = 10;
const PanelHost = ({ initial, writes }: { initial: Weathermap; writes: Weathermap[] }) => {
  const [weathermap, setWeathermap] = useState(initial);
  return (
    <WeathermapPanel
      {...panelProps(weathermap, (o) => {
        writes.push(o.weathermap);
        if (writes.length < CAP) {
          setWeathermap(o.weathermap);
        }
      })}
    />
  );
};
const EditorHost = ({ initial, writes }: { initial: Weathermap; writes: Weathermap[] }) => {
  const [value, setValue] = useState(initial);
  const props = {
    value,
    onChange: (wm: Weathermap) => {
      writes.push(wm);
      if (writes.length < CAP) {
        setValue(wm);
      }
    },
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <WeathermapBuilder {...props} />;
};

// The two settings blocks the sample dashboard of v1.0.0 to v1.7.2 got wrong.
const sampleLikeMap = (): Weathermap => {
  const wm = completeMap() as unknown as { version: number; settings: Json & { link: Json } };
  wm.version = 2;
  wm.settings.fontSizing = 'fixed';
  wm.settings.link.stroke = 5;
  return wm as unknown as Weathermap;
};

// Numbers saved as strings: a string font size was added to the node padding
// as text ("12" + 8 = "128"), so every node box was drawn 128 px tall.
const numbersAsStrings = (): Weathermap => {
  const wm = completeMap();
  (wm.settings.panel as unknown as Json).panelSize = { width: '600', height: '400' };
  (wm.settings.fontSizing as unknown as Json).node = '12';
  return wm;
};

describe('the panel (#584)', () => {
  test.each([
    ['the sample dashboard settings', sampleLikeMap],
    ['numbers saved as strings', numbersAsStrings],
  ])('%s: written back once, and never again once Grafana hands the write back', async (_name, make) => {
    enterEditMode();
    const writes: Weathermap[] = [];
    render(<PanelHost initial={deepFreeze(make())} writes={writes} />);
    await act(async () => {});

    expect(writes).toHaveLength(1);
    expect(needsMigration(writes[0])).toBe(false);
  });

  test('the sample dashboard settings draw no NaN geometry', () => {
    const { container } = render(<WeathermapPanel {...panelProps(deepFreeze(sampleLikeMap()), () => {})} />);

    expect(screen.getByText('Node A')).toBeInTheDocument();
    const geometry = Array.from(container.querySelectorAll('svg *')).flatMap((el) =>
      ['x', 'y', 'width', 'height', 'points', 'font-size', 'transform', 'viewBox'].map((a) => el.getAttribute(a) ?? '')
    );
    expect(geometry.filter((v) => v.includes('NaN'))).toEqual([]);
  });

  // #331 rebinds legacy query names only once the queries have finished, so
  // an old map viewed while they load is migrated first and rebound later.
  // The rebind is new when it comes and is written, although Grafana has just
  // handed the migration write back (the write-once guard must not hold it).
  test('an old map migrated while its queries load is rebound once they finish (#331)', () => {
    enterEditMode();
    // 'Interface A' is the legacy name (first non-time field, a string);
    // 'Throughput A' is the value field the link should read.
    const frame = toDataFrame({
      refId: 'A',
      fields: [
        { name: 'Time', values: [1, 2] },
        { name: 'iface', type: FieldType.string, values: ['a', 'b'], config: { displayNameFromDS: 'Interface A' } },
        { name: 'bps', values: [777, 777], config: { displayNameFromDS: 'Throughput A' } },
      ],
    });
    const old = getData(theme);
    old.links[0].sides.A.query = 'Interface A';
    expect(needsMigration(old)).toBe(true);
    const onOptionsChange = jest.fn();
    const props = (weathermap: Weathermap, state: LoadingState) =>
      ({
        ...panelProps(weathermap, onOptionsChange),
        data: { state, series: [frame], timeRange: getDefaultRelativeTimeRange() },
      }) as unknown as PanelProps<SimpleOptions>;
    const written = (): Weathermap => onOptionsChange.mock.calls[onOptionsChange.mock.calls.length - 1][0].weathermap;
    const handBack = () => JSON.parse(JSON.stringify(written()));

    const { rerender } = render(<WeathermapPanel {...props(deepFreeze(old), LoadingState.Loading)} />);
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    expect(written().links[0].sides.A.query).toBe('Interface A');

    rerender(<WeathermapPanel {...props(handBack(), LoadingState.Loading)} />);
    rerender(<WeathermapPanel {...props(handBack(), LoadingState.Done)} />);
    expect(onOptionsChange).toHaveBeenCalledTimes(2);
    expect(written().links[0].sides.A.query).toBe('Throughput A');

    rerender(<WeathermapPanel {...props(handBack(), LoadingState.Done)} />);
    expect(onOptionsChange).toHaveBeenCalledTimes(2);
  });

  test('numbers saved as strings draw what the same numbers draw', () => {
    const asNumbers = completeMap();
    asNumbers.settings.panel.panelSize = { width: 600, height: 400 };
    asNumbers.settings.fontSizing.node = 12;
    const expected = render(<WeathermapPanel {...panelProps(asNumbers, () => {})} />);
    const want = expected.container.innerHTML.replace(/wm-1-[^-"]+/g, 'wm-1-ID');
    expected.unmount();

    const { container } = render(<WeathermapPanel {...panelProps(deepFreeze(numbersAsStrings()), () => {})} />);

    expect(container.innerHTML.replace(/wm-1-[^-"]+/g, 'wm-1-ID')).toBe(want);
  });
});

describe('the editor (#584)', () => {
  test('opens on the sample dashboard settings and writes the repaired map once', async () => {
    const writes: Weathermap[] = [];
    render(<EditorHost initial={deepFreeze(sampleLikeMap())} writes={writes} />);
    await act(async () => {});

    expect(screen.getByText('Tooltip Font Size')).toBeInTheDocument();
    expect(writes).toHaveLength(1);
    expect(writes[0].settings.fontSizing).toEqual({ node: 10, link: 7 });
  });
});
