// Render control for Missing data shows as (#568): a map saved without the
// setting renders exactly as it did before the option existed, for every data
// shape the option is about.
//
// The maps are demo dashboards with status queries on nodes and links,
// signed (dBm) maps and the legacy all_dashboards.json map. Each is fed every
// binding it has, in each shape: all reporting, none at all, all-null, ending
// early, null-filled after an early end, a failed query with and without
// frames, a frame with an error notice, and the timeline scrubbed past the
// last sample.
//
// The snapshot holds, per map and shape, what a viewer reads (link colors,
// value labels, down markers, node badges, accessible names) and a hash of
// the whole normalized render (src/test/renderSnapshot.ts), which catches
// everything else. It was recorded on main before the option was added, so
// a failure here means a saved map changed: fix the code, don't re-record.
// The one allowed reason to re-record is the one renderControl allows (a
// dependency bump that changes markup we don't own), in its own commit.
//
// wm-rack-ports.json was re-recorded once on purpose (#722): it has no
// thresholds and no Scale Title, and its color scale, an empty box, is no
// longer drawn. Only its nine hashes changed, and only by that element: the
// render from before, with the element taken out, has the hashes recorded
// now.
//
// And the two shapes where the queries return nothing at all (no series, a
// query error with no frames) were taken out of the snapshot on purpose
// (#722): then a missing reading says nothing about the network, so a map
// saved without the option is drawn as Unknown there, not with every link
// DOWN. Those renders are checked against the same map set to Unknown
// instead; every shape with data in it, all null included, keeps its
// recorded snapshot.
import React from 'react';
import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { DataFrame, dateTime, FieldType, LoadingState, PanelData, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { theme } from './testData';
import { handleVersionedStateUpdates } from './utils';
import { markupOf, normalizeRender, scaleFacts } from './test/renderSnapshot';

const BASE = Date.UTC(2026, 11, 11, 14, 0);
const min = (m: number) => BASE + m * 60_000;
const timeRange = { from: dateTime(min(0)), to: dateTime(min(60)), raw: { from: 'now-1h', to: 'now' } };
const FULL_TIMES = [min(0), min(15), min(30), min(45)];
const EARLY_TIMES = [min(0), min(15)];

const DASHBOARDS = [
  'all_dashboards.json',
  'wm-wan-utilization.json',
  'wm-bgp-neighbors.json',
  'wm-dwdm-ring.json',
  'wm-optical-levels.json',
  'wm-rack-ports.json',
  'wm-sfp-dom.json',
  'wm-incident-replay.json',
];

const dashboardMaps = (file: string): Array<[string, Weathermap]> => {
  const full = path.join(__dirname, '..', 'testing', 'grafana', 'dashboards', file);
  const panels: Array<{ type?: string; title?: string; options?: { weathermap?: Weathermap } }> = JSON.parse(
    fs.readFileSync(full, 'utf8')
  ).panels;
  return panels
    .filter((p) => p.options?.weathermap && Array.isArray(p.options.weathermap.nodes))
    .map((p, i) => {
      const wm = handleVersionedStateUpdates(p.options!.weathermap!, theme);
      // As saved before Minimum Label Size, which the demos turn on.
      delete wm.settings.fontSizing.minOnScreen;
      return [`${file} #${i}`, wm];
    });
};

// Every series name a map binds: node status and metrics, link sides, their
// bandwidths, link status and link metrics.
const bindings = (wm: Weathermap): string[] => {
  const names = new Set<string>();
  const add = (n: unknown) => typeof n === 'string' && n !== '' && names.add(n);
  wm.nodes.forEach((n) => {
    add(n.statusQuery);
    n.tooltipMetrics?.forEach((m) => add(m.query));
  });
  wm.links.forEach((l) => {
    (['A', 'Z'] as const).forEach((s) => {
      add(l.sides?.[s]?.query);
      add(l.sides?.[s]?.bandwidthQuery);
    });
    add(l.statusQuery);
    l.tooltipMetrics?.forEach((m) => {
      add(m.queryA);
      add(m.queryZ);
    });
  });
  return [...names].sort();
};

// A value per name that is the same on every run: statuses come out up or
// down, traffic and dBm readings positive or negative.
const valueOf = (name: string) =>
  (parseInt(createHash('sha256').update(name).digest('hex').slice(0, 6), 16) % 200) - 50;

const frame = (name: string, times: number[], values: Array<number | null>, refId: string, meta?: DataFrame['meta']) =>
  toDataFrame({
    refId,
    meta,
    fields: [
      { name: 'Time', type: FieldType.time, values: times },
      { name: 'Value', type: FieldType.number, values, config: { displayNameFromDS: name } },
    ],
  });

type Shape = { data: (names: string[]) => Partial<PanelData>; timeline?: boolean };
const all = (
  names: string[],
  times: number[],
  value: (n: string, i: number) => number | null,
  meta?: DataFrame['meta']
) =>
  names.map((n) =>
    frame(
      n,
      times,
      times.map((_, i) => value(n, i)),
      'A',
      meta
    )
  );

const SHAPES: Record<string, Shape> = {
  reporting: { data: (names) => ({ series: all(names, FULL_TIMES, (n, i) => valueOf(n) + i) }) },
  'no series': { data: () => ({ series: [] }) },
  'all null': { data: (names) => ({ series: all(names, FULL_TIMES, () => null) }) },
  'ends early': { data: (names) => ({ series: all(names, EARLY_TIMES, (n) => valueOf(n)) }) },
  'null-filled after an early end': {
    data: (names) => ({ series: all(names, FULL_TIMES, (n, i) => (i < 2 ? valueOf(n) : null)) }),
  },
  'query error, no frames': {
    data: () => ({ state: LoadingState.Error, errors: [{ refId: 'A', message: 'connection refused' }], series: [] }),
  },
  'query error, partial frames': {
    data: (names) => ({
      state: LoadingState.Error,
      errors: [{ refId: 'A', message: 'timeout' }],
      series: all(names, EARLY_TIMES, (n) => valueOf(n)),
    }),
  },
  'error notice': {
    data: (names) => ({
      series: all(names, EARLY_TIMES, (n) => valueOf(n), { notices: [{ severity: 'error', text: 'partial' }] }),
    }),
  },
  'scrubbed past the last sample': {
    data: (names) => ({ series: all(names, EARLY_TIMES, (n) => valueOf(n)) }),
    timeline: true,
  },
};

const props = (wm: Weathermap, data: Partial<PanelData>) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, timeRange, ...data },
    timeRange,
    timeZone: 'utc',
    options: { weathermap: wm },
    width: 800,
    height: 600,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

const facts = (container: HTMLElement) => {
  const scale = scaleFacts(container);
  const svg = container.querySelector('svg[id^="nw-"]')!;
  return {
    hash: createHash('sha256')
      .update(
        markupOf(normalizeRender(container.firstElementChild!, { omit: ['[data-testid="weathermap-timeline"] > div'] }))
      )
      .digest('hex')
      .slice(0, 16),
    strokes: scale.links.map((l) => l.strokes.join(' ')),
    labels: scale.labels,
    downMarkers: scale.downMarkers,
    nodeBadges: Array.from(svg.querySelectorAll('[data-testid$="-badge"]')).length,
    names: Array.from(svg.querySelectorAll('[tabindex="0"]')).map((el) => el.getAttribute('aria-label')),
  };
};

describe('saved maps without Missing data shows as render as before (#568)', () => {
  const maps = DASHBOARDS.flatMap(dashboardMaps);

  test('the control has maps with status queries on nodes and links, and signed maps', () => {
    expect(maps.length).toBeGreaterThanOrEqual(DASHBOARDS.length);
    expect(maps.some(([, wm]) => wm.nodes.some((n) => n.statusQuery))).toBe(true);
    expect(maps.some(([, wm]) => wm.links.some((l) => l.statusQuery))).toBe(true);
    expect(maps.some(([, wm]) => wm.settings.link.signedValues)).toBe(true);
    maps.forEach(([, wm]) => expect(wm.settings).not.toHaveProperty('missingData'));
  });

  const NO_READINGS = ['no series', 'query error, no frames'];
  const drawn = (saved: Weathermap, shape: Shape, missingData?: 'unknown') => {
    const wm: Weathermap = JSON.parse(JSON.stringify(saved));
    if (shape.timeline) {
      wm.settings.link.timeline = { enabled: true };
    }
    if (missingData) {
      wm.settings.missingData = missingData;
    }
    const { container, unmount } = render(<WeathermapPanel {...props(wm, shape.data(bindings(wm)))} />);
    if (shape.timeline) {
      fireEvent.keyDown(screen.getByRole('slider'), { key: 'End', keyCode: 35 });
    }
    const drawnFacts = facts(container);
    unmount();
    return drawnFacts;
  };

  describe.each(maps)('%s', (_name, saved) => {
    test.each(Object.keys(SHAPES).filter((name) => !NO_READINGS.includes(name)))('%s', (shapeName) => {
      expect(drawn(saved, SHAPES[shapeName])).toMatchSnapshot();
    });

    test.each(NO_READINGS)('%s: drawn as the map set to Unknown (#722)', (shapeName) => {
      expect(drawn(saved, SHAPES[shapeName])).toEqual(drawn(saved, SHAPES[shapeName], 'unknown'));
    });
  });
});
