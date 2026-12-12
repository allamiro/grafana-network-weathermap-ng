// A saved map with `null` where a colour or a number belongs (#589). Grafana
// 12 drops `null` properties from panel options when it loads a dashboard;
// Grafana 11 hands them to the panel as saved. Hand-edited or generated JSON
// writes them ("not set"), and Grafana 11 exports keep them. On Grafana 11 the
// migration kept the null over its default, so the panel threw and stayed
// empty, and the editor threw the same way.
import React, { useState } from 'react';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps, StandardEditorProps } from '@grafana/data';
import { act, render, screen } from '@testing-library/react';
import { locationService } from '@grafana/runtime';
import { WeathermapPanel } from './WeathermapPanel';
import { WeathermapBuilder } from './forms/WeathermapBuilder';
import { SimpleOptions, Weathermap } from './types';
import { CURRENT_VERSION, handleVersionedStateUpdates, needsMigration, withoutNullProps } from './utils';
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

// The map from the issue: a colour, a font size and the zoom left `null`.
const nullMap = (): Weathermap => {
  const wm = completeMap() as unknown as { settings: Json & Record<string, Json> };
  (wm.settings.link.stroke as Json).color = null;
  wm.settings.fontSizing.node = null;
  wm.settings.panel.zoomScale = null;
  return wm as unknown as Weathermap;
};

const at = (o: unknown, path: Array<string | number>): Json =>
  path.slice(0, -1).reduce((acc: unknown, k) => (acc as Json)[k as string], o) as Json;

// Every property path that holds a value in a complete map: settings, a
// node, a link (with its sides and the nodes it carries) and a threshold.
const leafPaths = (o: unknown, prefix: Array<string | number> = []): Array<Array<string | number>> =>
  o && typeof o === 'object'
    ? Object.entries(o).flatMap(([k, v]) => leafPaths(v, [...prefix, Array.isArray(o) ? Number(k) : k]))
    : [prefix];

describe('the migration treats a saved null as a missing value (#589)', () => {
  const base = completeMap();
  base.scale = [{ percent: 0, color: '#00ff00' }];
  const paths = [
    ...leafPaths(base.settings, ['settings']),
    ...leafPaths(base.nodes[0], ['nodes', 0]),
    ...leafPaths(base.links[0], ['links', 0]),
    ...leafPaths(base.scale, ['scale']),
  ]
    // An id the map leaves out is generated at random: not comparable.
    .filter((p) => p[p.length - 1] !== 'id')
    // A node position is never replaced by a guess (#339): tested below.
    .filter((p) => p.join('.') !== 'nodes.0.position')
    // Array entries are kept as Grafana keeps them, null or not.
    .filter((p) => typeof p[p.length - 1] === 'string');

  test('the table covers the settings the renderer reads', () => {
    expect(paths.map((p) => p.join('.'))).toEqual(
      expect.arrayContaining([
        'settings.link.stroke.color',
        'settings.fontSizing.node',
        'settings.panel.zoomScale',
        'settings.panel.panelSize.width',
        'settings.scale.fontSizing.threshold',
        'nodes.0.colors.background',
        'links.0.sides.A.labelOffset',
        'links.0.stroke',
      ])
    );
  });

  test.each(paths.map((p) => [p.join('.'), p] as const))('null at %s migrates as if it were missing', (_name, p) => {
    const withNull = JSON.parse(JSON.stringify(base));
    at(withNull, p)[p[p.length - 1]] = null;
    const missing = JSON.parse(JSON.stringify(base));
    delete at(missing, p)[p[p.length - 1]];

    const migrated = handleVersionedStateUpdates(deepFreeze(withNull), theme);

    expect(migrated).toEqual(handleVersionedStateUpdates(missing, theme));
    expect(JSON.stringify(migrated)).not.toContain('null');
    // Migrated once is migrated for good: the panel stops writing it back.
    expect(needsMigration(migrated)).toBe(false);
  });

  // A position that can't be read is drawn at a fallback and never written
  // over (#339): a saved null position is kept, unlike any other null.
  test('a null node position stays null', () => {
    const withNull = JSON.parse(JSON.stringify(base));
    withNull.nodes[0].position = null;
    withNull.nodes[0].colors.font = null;

    const migrated = handleVersionedStateUpdates(deepFreeze(withNull), theme);

    expect(migrated.nodes[0].position).toBeNull();
    expect(migrated.nodes[0].colors.font).toBe(theme.colors.secondary.contrastText);
  });

  test('withoutNullProps drops null properties and keeps array entries, as Grafana 12 does', () => {
    const saved = deepFreeze({ a: null, b: [null, { c: null, d: 0 }], e: { f: null, g: '' }, h: false });

    expect(withoutNullProps(saved)).toEqual({ b: [null, { d: 0 }], e: { g: '' }, h: false });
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

// Grafana hands each write back to the panel as its new options.
const Host = ({ initial, writes }: { initial: Weathermap; writes: Weathermap[] }) => {
  const [weathermap, setWeathermap] = useState(initial);
  return (
    <WeathermapPanel
      {...panelProps(weathermap, (o) => {
        writes.push(o.weathermap);
        if (writes.length < 10) {
          setWeathermap(o.weathermap);
        }
      })}
    />
  );
};

// SVG ids carry React's per-render id: the same map rendered twice differs
// only there.
const markup = (container: HTMLElement) => container.innerHTML.replace(/wm-1-[^-"]+/g, 'wm-1-ID');

describe('the panel on Grafana 11, which hands nulls over as saved (#589)', () => {
  test('draws the map exactly as Grafana 12 draws it without the nulls', () => {
    const grafana12 = render(<WeathermapPanel {...panelProps(withoutNullProps(nullMap()), () => {})} />);
    const expected = markup(grafana12.container);
    grafana12.unmount();

    const { container } = render(<WeathermapPanel {...panelProps(deepFreeze(nullMap()), () => {})} />);

    expect(screen.getByText('Node A')).toBeInTheDocument();
    expect(screen.getAllByTestId('link')).toHaveLength(1);
    expect(markup(container)).toBe(expected);
  });

  test('writes the map back once, with the defaults in place of the nulls', () => {
    enterEditMode();
    const writes: Weathermap[] = [];
    render(<Host initial={deepFreeze(nullMap())} writes={writes} />);

    expect(writes).toHaveLength(1);
    const written = writes[0] as unknown as { settings: Record<string, Json> };
    // The panel's own theme gives the colour.
    expect((written.settings.link.stroke as Json).color).toEqual(expect.stringMatching(/^(#|rgb)/));
    expect(written.settings.fontSizing.node).toBe(10);
    expect(written.settings.panel.zoomScale).toBe(0);
    expect(written).toMatchObject({ version: CURRENT_VERSION });
  });

  test('the editor opens on it and saves the defaults in place of the nulls', () => {
    const onChange = jest.fn();
    const props = {
      value: deepFreeze(nullMap()),
      onChange,
      context: { data: [] },
      item: { settings: { placeholder: '' } },
    } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
    render(<WeathermapBuilder {...props} />);

    expect(screen.getByText('Tooltip Font Size')).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(onChange.mock.calls[0][0])).not.toContain('null');
  });

  // Control: a null the migration never sees. A complete map is not migrated,
  // so it renders and is left as saved, on main as with the fix.
  test('a complete map with a null node icon is drawn and not written back', async () => {
    const wm = completeMap() as unknown as { nodes: Json[] };
    wm.nodes.forEach((n) => (n.nodeIcon = null));
    const writes: Weathermap[] = [];
    render(<Host initial={deepFreeze(wm as unknown as Weathermap)} writes={writes} />);
    await act(async () => {});

    expect(screen.getByText('Node A')).toBeInTheDocument();
    expect(writes).toHaveLength(0);
  });
});
