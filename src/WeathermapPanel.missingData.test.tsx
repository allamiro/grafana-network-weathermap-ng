// Missing data shows as (#568).
//
// A reading that isn't there (the query failed, no series came back, or the
// bound series has no real sample) used to be drawn as a real one: every node
// with a status query DOWN, every link in the color of 0 with "n/a" (or
// "0 b/s" for an all-null series). A NOC read a monitoring outage as a
// network outage. The panel option "Missing data shows as" picks:
// - Unknown: grey, a short 4 4 dash, "no data" pills, a "?" on nodes, no ✕,
//   no animation. New maps save it;
// - Down: today's behaviour, and what a map saved without the option gets;
// - Lowest threshold: missing values take the lowest threshold's color, a
//   missing status reads up.
// A link or node can override the panel's choice.
//
// The shapes below are the ones a data source really hands the panel. Each is
// rendered with the real WeathermapPanel for links and nodes under all three
// choices, and checked on what a viewer sees and hears: stroke, dash, value
// pills, badges, the accessible names and the tooltip's status row.
import React from 'react';
import { DataFrame, dateTime, FieldType, LoadingState, PanelData, PanelProps, toDataFrame } from '@grafana/data';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

// 14:00 to 15:00 UTC on one day; samples every 8 minutes up to 14:32 for a
// series that ends early, up to 14:56 otherwise.
const BASE = Date.UTC(2026, 11, 11, 14, 0);
const min = (m: number) => BASE + m * 60_000;
const timeRange = { from: dateTime(min(0)), to: dateTime(min(60)), raw: { from: 'now-1h', to: 'now' } };
const FULL_TIMES = [min(0), min(8), min(16), min(24), min(32), min(40), min(48), min(56)];
const EARLY_TIMES = [min(0), min(8), min(16), min(24), min(32)];

const GREEN = '#00ff00';
const ORANGE = '#ffa500';
const DOWN_RED = '#d32f2f';

type Choice = 'unknown' | 'down' | 'lowestThreshold';

// Bindings: two nodes with status queries and one link with a status query
// and a traffic query per side (50 and 40 of 100 when present).
const BINDINGS: Record<string, number> = {
  'core-status': 1,
  'edge-status': 1,
  'link-status': 1,
  'link-out': 50,
  'link-in': 40,
};

const mapWith = (choice: Choice | undefined, edit?: (wm: Weathermap) => void): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const [core, edge] = wm.nodes;
  core.label = 'Core';
  core.statusQuery = 'core-status';
  edge.label = 'Edge';
  edge.statusQuery = 'edge-status';
  const link = wm.links[0];
  link.id = 'missing-data-link';
  link.statusQuery = 'link-status';
  link.sides.A = { ...link.sides.A, query: 'link-out', bandwidth: 100, dashboardLink: '' };
  link.sides.Z = { ...link.sides.Z, query: 'link-in', bandwidth: 100, dashboardLink: '' };
  wm.scale = [
    { percent: 0, color: GREEN },
    { percent: 30, color: ORANGE },
    { percent: 80, color: '#ff0000' },
  ];
  if (choice) {
    (wm.settings as { missingData?: Choice }).missingData = choice;
  }
  edit?.(wm);
  return wm;
};

// One frame per binding, the way Prometheus and most data sources return
// series: its own time field, named by its display name, under one refId.
const frame = (name: string, times: number[], values: Array<number | null>, refId = 'A', meta?: DataFrame['meta']) =>
  toDataFrame({
    refId,
    meta,
    fields: [
      { name: 'Time', type: FieldType.time, values: times },
      { name: 'Value', type: FieldType.number, values, config: { displayNameFromDS: name } },
    ],
  });

const allFrames = (
  times: number[],
  valueFor: (name: string, i: number) => number | null,
  refId = 'A',
  meta?: DataFrame['meta']
) =>
  Object.keys(BINDINGS).map((name) =>
    frame(
      name,
      times,
      times.map((_, i) => valueFor(name, i)),
      refId,
      meta
    )
  );

type Shape = { name: string; data: () => Partial<PanelData>; timeline?: 'end' };

const live = (times: number[]) => (name: string) => BINDINGS[name];

const SHAPES: Record<string, Shape> = {
  full: { name: 'every series reporting', data: () => ({ series: allFrames(FULL_TIMES, live(FULL_TIMES)) }) },
  none: { name: 'no series at all', data: () => ({ series: [] }) },
  allNull: { name: 'an all-null series', data: () => ({ series: allFrames(FULL_TIMES, () => null) }) },
  endsEarly: {
    name: 'a series ending early',
    data: () => ({ series: allFrames(EARLY_TIMES, live(EARLY_TIMES)) }),
  },
  errorNoFrames: {
    name: 'a query error with no frames',
    data: () => ({
      state: LoadingState.Error,
      errors: [{ refId: 'A', message: 'Post "http://prometheus:9090": dial tcp: no such host' }],
      series: [],
    }),
  },
  errorPartial: {
    // Some data sources return the frames they had along with the error.
    name: 'a query error with partial frames',
    data: () => ({
      state: LoadingState.Error,
      errors: [{ refId: 'A', message: 'query timed out' }],
      series: allFrames(EARLY_TIMES, live(EARLY_TIMES)),
    }),
  },
  errorNotice: {
    name: 'a frame carrying an error notice',
    data: () => ({
      series: allFrames(EARLY_TIMES, live(EARLY_TIMES), 'A', {
        notices: [{ severity: 'error', text: 'partial response' }],
      }),
    }),
  },
  scrubbedPastEnd: {
    // The timeline steps through the range; past a series' last sample it
    // holds that sample, as it does between samples.
    name: 'the timeline scrubbed past the last sample',
    data: () => ({ series: allFrames(EARLY_TIMES, live(EARLY_TIMES)) }),
    timeline: 'end',
  },
};

const props = (wm: Weathermap, data: Partial<PanelData>) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, timeRange, ...data },
    timeRange,
    timeZone: 'utc',
    options: { weathermap: wm },
    width: 600,
    height: 600,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

const renderShape = (shape: Shape, choice: Choice | undefined, edit?: (wm: Weathermap) => void) => {
  const wm = mapWith(choice, (m) => {
    if (shape.timeline) {
      m.settings.link.timeline = { enabled: true };
    }
    edit?.(m);
  });
  const result = render(<WeathermapPanel {...props(wm, shape.data())} />);
  if (shape.timeline === 'end') {
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'End', keyCode: 35 });
  }
  return { ...result, wm };
};

// What a viewer sees of the link and the two nodes.
const halves = () => Array.from(screen.getAllByTestId('link')[0].querySelectorAll('polyline'));
const arrows = () => Array.from(screen.getAllByTestId('link')[0].querySelectorAll('polygon'));
const pills = () => screen.getAllByTestId('link-value-label').map((g) => g.textContent!.replace(/\s+/g, ' ').trim());
const nodeGroup = (label: string) =>
  Array.from(document.querySelectorAll('svg[id^="nw-"] text'))
    .find((t) => t.textContent === label)!
    .closest('g')!;
const nodeRect = (label: string) => nodeGroup(label).querySelector('rect')!;
const names = (container: Element) =>
  Array.from(container.querySelectorAll('[tabindex]'))
    .filter((el) => el.getAttribute('tabindex') !== '-1')
    .map((el) => el.getAttribute('aria-label'));

// WCAG contrast, worked out here rather than with the code under test.
const contrast = (a: string, b: string) => {
  const rgbOf = (c: string) =>
    c.startsWith('#')
      ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
      : c
          .match(/\d+(\.\d+)?/g)!
          .slice(0, 3)
          .map(Number);
  const lum = (c: string) => {
    const [r, g, b] = rgbOf(c).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

type Expect = {
  link: 'values' | 'unknown' | 'down' | 'lowest';
  nodes: 'up' | 'unknown' | 'down';
};

// Each shape under each choice. "values": the link draws its real readings
// (50 and 40 of 100) and the nodes read up.
const TABLE: Array<[keyof typeof SHAPES, Record<Choice, Expect>]> = [
  [
    'full',
    {
      unknown: { link: 'values', nodes: 'up' },
      down: { link: 'values', nodes: 'up' },
      lowestThreshold: { link: 'values', nodes: 'up' },
    },
  ],
  [
    'none',
    {
      unknown: { link: 'unknown', nodes: 'unknown' },
      down: { link: 'down', nodes: 'down' },
      lowestThreshold: { link: 'lowest', nodes: 'up' },
    },
  ],
  [
    'allNull',
    {
      unknown: { link: 'unknown', nodes: 'unknown' },
      down: { link: 'down', nodes: 'down' },
      lowestThreshold: { link: 'lowest', nodes: 'up' },
    },
  ],
  [
    'endsEarly',
    {
      unknown: { link: 'values', nodes: 'up' },
      down: { link: 'values', nodes: 'up' },
      lowestThreshold: { link: 'values', nodes: 'up' },
    },
  ],
  [
    'errorNoFrames',
    {
      unknown: { link: 'unknown', nodes: 'unknown' },
      down: { link: 'down', nodes: 'down' },
      lowestThreshold: { link: 'lowest', nodes: 'up' },
    },
  ],
  [
    'errorPartial',
    {
      unknown: { link: 'unknown', nodes: 'unknown' },
      // Down reads the frames it was given, exactly as before the option.
      down: { link: 'values', nodes: 'up' },
      lowestThreshold: { link: 'lowest', nodes: 'up' },
    },
  ],
  [
    'errorNotice',
    {
      unknown: { link: 'unknown', nodes: 'unknown' },
      down: { link: 'values', nodes: 'up' },
      lowestThreshold: { link: 'lowest', nodes: 'up' },
    },
  ],
  [
    'scrubbedPastEnd',
    {
      unknown: { link: 'values', nodes: 'up' },
      down: { link: 'values', nodes: 'up' },
      lowestThreshold: { link: 'values', nodes: 'up' },
    },
  ],
];

const expectLink = (kind: Expect['link']) => {
  const grey = halves()[0].getAttribute('stroke')!;
  switch (kind) {
    case 'values':
      expect(halves().map((h) => h.getAttribute('stroke'))).toEqual([ORANGE, ORANGE]);
      halves().forEach((h) => expect(h).not.toHaveAttribute('stroke-dasharray'));
      expect(pills()).toEqual(['50 b/s', '40 b/s']);
      expect(screen.queryAllByTestId('link-down-marker')).toHaveLength(0);
      return;
    case 'unknown':
      halves().forEach((h) => {
        expect(h).toHaveAttribute('stroke', grey);
        expect(h).toHaveAttribute('stroke-dasharray', '4 4');
        // No blink, no flow animation.
        expect(h.getAttribute('style') ?? '').not.toMatch(/animation/);
      });
      arrows().forEach((a) => expect(a).toHaveAttribute('fill', grey));
      expect([GREEN, ORANGE, DOWN_RED]).not.toContain(grey);
      expect(contrast(grey, '#ffffff')).toBeGreaterThanOrEqual(3);
      expect(pills()).toEqual(['no data', 'no data']);
      expect(screen.queryAllByTestId('link-down-marker')).toHaveLength(0);
      return;
    case 'down':
      halves().forEach((h) => {
        expect(h).toHaveAttribute('stroke', DOWN_RED);
        expect(h).toHaveAttribute('stroke-dasharray', '8 4');
      });
      expect(pills()).toEqual(['DOWN', 'DOWN']);
      expect(screen.getAllByTestId('link-down-marker')).toHaveLength(3);
      return;
    case 'lowest':
      expect(halves().map((h) => h.getAttribute('stroke'))).toEqual([GREEN, GREEN]);
      halves().forEach((h) => expect(h).not.toHaveAttribute('stroke-dasharray'));
      expect(pills()).toEqual(['n/a', 'n/a']);
      expect(screen.queryAllByTestId('link-down-marker')).toHaveLength(0);
      return;
  }
};

const expectNodes = (kind: Expect['nodes']) => {
  ['Core', 'Edge'].forEach((label) => {
    const g = nodeGroup(label);
    const unknownBadge = g.querySelector('[data-testid="node-unknown-badge"]');
    const downBadge = g.querySelector('[data-testid="node-down-badge"]');
    const rect = nodeRect(label);
    if (kind === 'unknown') {
      expect(unknownBadge).not.toBeNull();
      expect(unknownBadge!.textContent).toBe('?');
      expect(downBadge).toBeNull();
      expect(rect).toHaveAttribute('stroke-dasharray', '4 4');
      expect(rect.getAttribute('stroke')).not.toBe('rgb(255,0,0)');
    } else if (kind === 'down') {
      expect(downBadge).not.toBeNull();
      expect(unknownBadge).toBeNull();
      expect(rect).not.toHaveAttribute('stroke-dasharray');
    } else {
      expect(downBadge).toBeNull();
      expect(unknownBadge).toBeNull();
      expect(rect).not.toHaveAttribute('stroke-dasharray');
    }
  });
};

const expectNames = (container: Element, e: Expect) => {
  const nodeWord = { up: 'up', unknown: 'unknown', down: 'down' }[e.nodes];
  const link = {
    values: 'Core to Edge, 50 b/s; Edge to Core, 40 b/s',
    unknown: 'Core to Edge, status unknown, no data; Edge to Core, no data',
    down: 'Core to Edge, DOWN',
    lowest: 'Core to Edge, n/a; Edge to Core, n/a',
  }[e.link];
  // Edit mode has no focus targets; the timeline's slider and Live button
  // are focusable too, after the map.
  expect(names(container).filter((n) => n !== null && /^(Core|Edge)/.test(n))).toEqual([
    `Core, ${nodeWord}`,
    `Edge, ${nodeWord}`,
    link,
  ]);
};

describe('each data shape, under each Missing data shows as choice (#568)', () => {
  describe.each(TABLE)('%s', (shapeKey, byChoice) => {
    test.each(['unknown', 'down', 'lowestThreshold'] as Choice[])('%s', (choice) => {
      const { container } = renderShape(SHAPES[shapeKey], choice);
      expectLink(byChoice[choice].link);
      expectNodes(byChoice[choice].nodes);
      expectNames(container, byChoice[choice]);
    });
  });
});

describe('a series that ends early, filled with nulls to the end of the range', () => {
  // TestData, SQL fill, joined frames, Elasticsearch histograms and Graphite
  // pad a series that stopped with null rows. Those are empty buckets, not a
  // missing reading: a link reads its last real sample, as it always has, and
  // so does a node's status since #539. Neither is unknown under any choice.
  test.each(['unknown', 'down', 'lowestThreshold'] as Choice[])(
    'links and nodes read the last real sample: %s',
    (choice) => {
      const { container } = renderShape(
        {
          name: 'null-filled',
          data: () => ({
            series: allFrames(FULL_TIMES, (name, i) => (i <= 4 ? BINDINGS[name] : null)),
          }),
        },
        choice
      );
      expect(pills()).toEqual(['50 b/s', '40 b/s']);
      halves().forEach((h) => expect(h).not.toHaveAttribute('stroke-dasharray'));
      expectNodes('up');
      expectNames(container, { link: 'values', nodes: 'up' });
    }
  );
});

describe('maps saved without the option render as they always have', () => {
  // The key is absent on every map saved before 1.8.0: that is Down.
  test.each(Object.keys(SHAPES) as Array<keyof typeof SHAPES>)('%s', (shapeKey) => {
    const saved = renderShape(SHAPES[shapeKey], undefined);
    const savedSvg = saved.container.querySelector('svg[id^="nw-"]')!.outerHTML;
    saved.unmount();
    const down = renderShape(SHAPES[shapeKey], 'down');
    expect(down.container.querySelector('svg[id^="nw-"]')!.outerHTML).toBe(savedSvg);
    expect(saved.wm.settings).not.toHaveProperty('missingData');
  });
});

describe('Unknown is never color alone', () => {
  test('a link differs from DOWN in its dash, its pills and its badges as well as its color', () => {
    const unknown = renderShape(SHAPES.none, 'unknown');
    const u = {
      dash: halves().map((h) => h.getAttribute('stroke-dasharray')),
      stroke: halves().map((h) => h.getAttribute('stroke')),
      pills: pills(),
      badges: screen.queryAllByTestId('link-down-marker').length,
    };
    unknown.unmount();
    renderShape(SHAPES.none, 'down');
    const d = {
      dash: halves().map((h) => h.getAttribute('stroke-dasharray')),
      stroke: halves().map((h) => h.getAttribute('stroke')),
      pills: pills(),
      badges: screen.queryAllByTestId('link-down-marker').length,
    };
    expect(u.dash).toEqual(['4 4', '4 4']);
    expect(d.dash).toEqual(['8 4', '8 4']);
    expect(u.pills).toEqual(['no data', 'no data']);
    expect(d.pills).toEqual(['DOWN', 'DOWN']);
    expect(u.badges).toBe(0);
    expect(d.badges).toBe(3);
    expect(u.stroke).not.toEqual(d.stroke);
  });

  test('a node differs from a down node in its outline and its badge as well as its color', () => {
    const unknown = renderShape(SHAPES.none, 'unknown');
    const uRect = nodeRect('Core');
    const u = {
      dash: uRect.getAttribute('stroke-dasharray'),
      stroke: uRect.getAttribute('stroke'),
      badge: nodeGroup('Core').querySelector('[data-testid$="-badge"] text')!.textContent,
    };
    unknown.unmount();
    renderShape(SHAPES.none, 'down');
    const dRect = nodeRect('Core');
    const d = {
      dash: dRect.getAttribute('stroke-dasharray'),
      stroke: dRect.getAttribute('stroke'),
      badge: nodeGroup('Core').querySelector('[data-testid$="-badge"] text')!.textContent,
    };
    expect(u.dash).toBe('4 4');
    expect(d.dash).toBeNull();
    expect(u.badge).toBe('?');
    expect(d.badge).toBe('✕');
    expect(u.stroke).not.toBe(d.stroke);
  });

  test('the "?" badge sits where the ✕ badge does, at the same size', () => {
    const unknown = renderShape(SHAPES.none, 'unknown');
    const circle = (testId: string) => {
      const c = nodeGroup('Core').querySelector(`[data-testid="${testId}"] circle`)!;
      return ['cx', 'cy', 'r'].map((a) => c.getAttribute(a));
    };
    const u = circle('node-unknown-badge');
    unknown.unmount();
    renderShape(SHAPES.none, 'down');
    expect(circle('node-down-badge')).toEqual(u);
  });

  test('an unknown link has no traffic animation even when the map animates', () => {
    renderShape(SHAPES.none, 'unknown', (wm) => {
      wm.settings.animation = { enabled: true };
      wm.settings.link.flowAnimation = { enabled: true, speed: 2 };
      wm.links[0].statusBlink = true;
    });
    halves().forEach((h) => expect(h.getAttribute('style') ?? '').not.toMatch(/animation|dasharray/));
    expect(screen.queryAllByTestId('link-anim-dot')).toHaveLength(0);
    expect(screen.queryAllByTestId('link-down-marker')).toHaveLength(0);
  });

  test('the grey reads at 3:1 or better on a dark map too', () => {
    renderShape(SHAPES.none, 'unknown', (wm) => {
      wm.settings.panel.backgroundColor = '#111217';
    });
    const grey = halves()[0].getAttribute('stroke')!;
    expect(contrast(grey, '#111217')).toBeGreaterThanOrEqual(3);
    // There it is the dark theme's disabled text, rgba(204, 204, 220, 0.6),
    // laid over the map.
    expect(grey).toBe('rgb(129, 130, 141)');
  });
});

describe('a link or node can override the panel', () => {
  test('a node set to Down stays DOWN on an Unknown map, and one set to Unknown is unknown on a Down map', () => {
    const { container, unmount } = renderShape(SHAPES.none, 'unknown', (wm) => {
      wm.nodes[1].missingData = 'down';
    });
    expect(names(container).slice(0, 2)).toEqual(['Core, unknown', 'Edge, down']);
    unmount();
    const again = renderShape(SHAPES.none, undefined, (wm) => {
      wm.nodes[0].missingData = 'unknown';
    });
    expect(names(again.container).slice(0, 2)).toEqual(['Core, unknown', 'Edge, down']);
  });

  test('a link set to Down is DOWN on an Unknown map; one set to Lowest threshold reads up', () => {
    const down = renderShape(SHAPES.none, 'unknown', (wm) => {
      wm.links[0].missingData = 'down';
    });
    expect(pills()).toEqual(['DOWN', 'DOWN']);
    down.unmount();
    renderShape(SHAPES.none, 'unknown', (wm) => {
      wm.links[0].missingData = 'lowestThreshold';
    });
    expect(pills()).toEqual(['n/a', 'n/a']);
    expect(halves().map((h) => h.getAttribute('stroke'))).toEqual([GREEN, GREEN]);
  });
});

describe('a mix of real DOWN and unknown on one map', () => {
  test('a reported down stays DOWN; only the missing readings are unknown', () => {
    const { container } = renderShape(
      {
        name: 'one device down, one not reporting',
        data: () => ({
          series: [
            frame(
              'core-status',
              FULL_TIMES,
              FULL_TIMES.map(() => 0)
            ),
            frame(
              'link-status',
              FULL_TIMES,
              FULL_TIMES.map(() => 0)
            ),
            frame(
              'link-out',
              FULL_TIMES,
              FULL_TIMES.map(() => 50)
            ),
          ],
        }),
      },
      'unknown'
    );
    // DOWN wins on the link: its status reports 0.
    expect(pills()).toEqual(['DOWN', 'DOWN']);
    expect(names(container).slice(0, 2)).toEqual(['Core, down', 'Edge, unknown']);
  });

  test('a link with its status missing but traffic flowing keeps its values, drawn unknown', () => {
    const { container } = renderShape(
      {
        name: 'status query failed, traffic fine',
        data: () => ({
          state: LoadingState.Error,
          errors: [{ refId: 'B', message: 'parse error' }],
          series: [
            frame(
              'link-out',
              FULL_TIMES,
              FULL_TIMES.map(() => 50),
              'A'
            ),
            frame(
              'link-in',
              FULL_TIMES,
              FULL_TIMES.map(() => 40),
              'A'
            ),
          ],
        }),
      },
      'unknown'
    );
    expect(pills()).toEqual(['50 b/s', '40 b/s']);
    halves().forEach((h) => expect(h).toHaveAttribute('stroke-dasharray', '4 4'));
    expect(names(container)[2]).toBe('Core to Edge, status unknown, 50 b/s; Edge to Core, 40 b/s');
  });

  test('one side missing: only that side is unknown', () => {
    renderShape(
      {
        name: 'Z side missing',
        data: () => ({
          series: [
            frame(
              'link-status',
              FULL_TIMES,
              FULL_TIMES.map(() => 1)
            ),
            frame(
              'link-out',
              FULL_TIMES,
              FULL_TIMES.map(() => 50)
            ),
          ],
        }),
      },
      'unknown'
    );
    expect(pills()).toEqual(['50 b/s', 'no data']);
    const [a, z] = halves();
    expect(a).toHaveAttribute('stroke', ORANGE);
    expect(a).not.toHaveAttribute('stroke-dasharray');
    expect(z).toHaveAttribute('stroke-dasharray', '4 4');
  });

  test('a DOWN link with one side missing is drawn as any DOWN link: no grey, no unknown dash, no Unknown row', () => {
    // DOWN wins over a missing side. Flow animation is on and the legend is
    // enabled, so a missing side that leaked into the drawing would change the
    // half's stroke, dash or animation, or add the legend's Unknown row.
    const draw = (series: DataFrame[]) => {
      const shown = renderShape({ name: 'down link', data: () => ({ series }) }, 'unknown', (wm) => {
        wm.settings.statusLegend = {
          enabled: true,
          position: { x: 1, y: 1 },
          items: [{ color: '#ff0000', label: 'Down' }],
        };
        wm.settings.link.flowAnimation = { enabled: true, speed: 2 };
      });
      const drawn = {
        halves: halves().map((h) => [
          h.getAttribute('stroke'),
          h.getAttribute('stroke-dasharray'),
          h.getAttribute('style'),
        ]),
        arrows: arrows().map((a) => a.getAttribute('fill')),
        pills: pills(),
        legend: Array.from(screen.getByTestId('status-legend').children).map((r) => r.textContent!.trim()),
        names: names(shown.container),
      };
      shown.unmount();
      return drawn;
    };
    // Both devices report up, so nothing but the link's missing side could
    // make anything unknown.
    const devices = allFrames(FULL_TIMES, live(FULL_TIMES)).filter((f) =>
      ['core-status', 'edge-status'].includes(f.fields[1].config.displayNameFromDS!)
    );
    const status = frame(
      'link-status',
      FULL_TIMES,
      FULL_TIMES.map(() => 0)
    );
    const out = frame(
      'link-out',
      FULL_TIMES,
      FULL_TIMES.map(() => 50)
    );
    const inbound = frame(
      'link-in',
      FULL_TIMES,
      FULL_TIMES.map(() => 40)
    );
    const bothSides = draw([...devices, status, out, inbound]);
    expect(bothSides.pills).toEqual(['DOWN', 'DOWN']);
    expect(bothSides.legend).toEqual(['Down']);
    expect(draw([...devices, status, out])).toEqual(bothSides);
  });

  test('the first series of a name is the binding: a failed one is unknown, not a later series of the same name', () => {
    // Two queries return the same display name and the first one failed. The
    // link reads the first series, as the query picker lists it; the node
    // must too, rather than falling through to the second query's value.
    const { container } = renderShape(
      {
        name: 'duplicate names, first query failed',
        data: () => ({
          state: LoadingState.Error,
          errors: [{ refId: 'A', message: 'query timed out' }],
          series: [
            ...allFrames(FULL_TIMES, live(FULL_TIMES), 'A'),
            ...allFrames(FULL_TIMES, () => 0, 'B'),
            ...allFrames(FULL_TIMES, live(FULL_TIMES), 'C'),
          ],
        }),
      },
      'unknown'
    );
    expect(names(container).slice(0, 3)).toEqual([
      'Core, unknown',
      'Edge, unknown',
      'Core to Edge, status unknown, no data; Edge to Core, no data',
    ]);
  });

  test('an unbound side is not missing data: it keeps its n/a', () => {
    renderShape(SHAPES.full, 'unknown', (wm) => {
      wm.links[0].sides.Z.query = undefined;
    });
    expect(pills()).toEqual(['50 b/s', 'n/a']);
    halves().forEach((h) => expect(h).not.toHaveAttribute('stroke-dasharray'));
  });
});

describe('a sample that is not a number is no reading, for nodes as for links', () => {
  // NaN and ±Infinity come from rate() over a reset counter, a division by
  // zero or a broken exporter. Link values skip them; under Unknown and
  // Lowest threshold node status does too, so neither reads such a sample as
  // up (NaN < 1 is false).
  const withStatus = (valueFor: (i: number) => number) =>
    allFrames(FULL_TIMES, (name, i) => (name.endsWith('status') ? valueFor(i) : BINDINGS[name]));

  test.each([NaN, Infinity, -Infinity])('a status series of nothing but %s is unknown', (junk) => {
    const { container } = renderShape(
      { name: 'junk status', data: () => ({ series: withStatus(() => junk) }) },
      'unknown'
    );
    expect(names(container).slice(0, 3)).toEqual([
      'Core, unknown',
      'Edge, unknown',
      'Core to Edge, status unknown, 50 b/s; Edge to Core, 40 b/s',
    ]);
  });

  test('a status series ending in NaN reads its last number, as a link value does', () => {
    const last = FULL_TIMES.length - 1;
    const { container } = renderShape(
      { name: 'trailing NaN', data: () => ({ series: withStatus((i) => (i === last ? NaN : 0)) }) },
      'unknown'
    );
    expect(names(container).slice(0, 3)).toEqual(['Core, down', 'Edge, down', 'Core to Edge, DOWN']);
  });

  test('Lowest threshold reads a NaN status as up, and Down reads it as it always has', () => {
    const series = withStatus(() => NaN);
    const lowest = renderShape({ name: 'NaN status', data: () => ({ series }) }, 'lowestThreshold');
    expect(names(lowest.container).slice(0, 2)).toEqual(['Core, up', 'Edge, up']);
    expectNodes('up');
    lowest.unmount();
    // Down is every map saved before the option: unchanged.
    const saved = renderShape({ name: 'NaN status', data: () => ({ series }) }, undefined);
    const savedNames = names(saved.container).slice(0, 3);
    saved.unmount();
    const down = renderShape({ name: 'NaN status', data: () => ({ series }) }, 'down');
    expect(names(down.container).slice(0, 3)).toEqual(savedNames);
  });
});

describe('a link status is unknown exactly when the value it is read with is missing', () => {
  // The status value is the series' value at the moment shown, held from its
  // first sample when the timeline is scrubbed to before the series starts,
  // as it always has been. That value is a reading, so the link reads it:
  // up or DOWN, not unknown.
  // The status series starts at 14:16; everything else at 14:00.
  const lateStatus = (value: number) => [
    ...allFrames(FULL_TIMES, live(FULL_TIMES)).filter((f) => f.fields[1].config.displayNameFromDS !== 'link-status'),
    frame(
      'link-status',
      FULL_TIMES.slice(2),
      FULL_TIMES.slice(2).map(() => value)
    ),
  ];
  const scrubToStart = (series: DataFrame[], choice: Choice) => {
    const shown = renderShape({ name: 'late status', data: () => ({ series }) }, choice, (wm) => {
      wm.settings.link.timeline = { enabled: true };
    });
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home', keyCode: 36 });
    const linkName = names(shown.container)[2];
    shown.unmount();
    return linkName;
  };

  test.each([
    [1, 'Core to Edge, 50 b/s; Edge to Core, 40 b/s'],
    [0, 'Core to Edge, DOWN'],
  ])('scrubbed to before a status series whose first sample is %s', (value, expected) => {
    expect(scrubToStart(lateStatus(value), 'unknown')).toBe(expected);
    expect(scrubToStart(lateStatus(value), 'down')).toBe(expected);
  });
});

describe('the tooltip says since when there has been no data', () => {
  const hoverLink = () => fireEvent.mouseMove(halves()[0], { clientX: 100, clientY: 150 });
  const hoverNode = (label: string) => fireEvent.mouseMove(nodeGroup(label), { clientX: 100, clientY: 150 });

  test('nothing in the range: "No data in the selected range"', () => {
    renderShape(SHAPES.none, 'unknown');
    hoverLink();
    expect(screen.getByTestId('weathermap-link-tooltip')).toHaveTextContent('No data in the selected range');
  });

  test('an unknown node gets a tooltip with the status row, metrics or not', () => {
    renderShape(SHAPES.none, 'unknown');
    hoverNode('Core');
    const tip = screen.getByTestId('weathermap-node-tooltip');
    expect(tip).toHaveTextContent('Core');
    expect(tip).toHaveTextContent('No data in the selected range');
  });

  test('a failed query whose frames had samples: "No data since" the last of them', () => {
    renderShape(SHAPES.errorPartial, 'unknown');
    hoverLink();
    expect(screen.getByTestId('weathermap-link-tooltip')).toHaveTextContent('No data since 14:32');
    fireEvent.mouseOut(halves()[0]);
    hoverNode('Edge');
    expect(screen.getByTestId('weathermap-node-tooltip')).toHaveTextContent('No data since 14:32');
  });

  test('a data source that goes down while the map is open: "No data since" its last sample', () => {
    const wm = mapWith('unknown');
    const { rerender } = render(
      <WeathermapPanel {...props(wm, { series: allFrames(EARLY_TIMES, live(EARLY_TIMES)) })} />
    );
    act(() => {
      rerender(
        <WeathermapPanel
          {...props(wm, {
            state: LoadingState.Error,
            errors: [{ refId: 'A', message: 'dial tcp: connection refused' }],
            series: [],
          })}
        />
      );
    });
    hoverLink();
    expect(screen.getByTestId('weathermap-link-tooltip')).toHaveTextContent('No data since 14:32');
  });

  test('a sample seen before the range now shown is not "since": the range has no data', () => {
    // The map saw samples up to 14:32, then the dashboard moved to 16:00-17:00
    // while the data source is down. 14:32 is outside the range shown, so
    // the tooltip doesn't claim it.
    const wm = mapWith('unknown');
    const { rerender } = render(
      <WeathermapPanel {...props(wm, { series: allFrames(EARLY_TIMES, live(EARLY_TIMES)) })} />
    );
    const later = { from: dateTime(min(120)), to: dateTime(min(180)), raw: { from: 'now-1h', to: 'now' } };
    act(() => {
      rerender(
        <WeathermapPanel
          {...({
            ...props(wm, {
              state: LoadingState.Error,
              errors: [{ refId: 'A', message: 'dial tcp: connection refused' }],
              series: [],
              timeRange: later,
            }),
            timeRange: later,
          } as PanelProps<SimpleOptions>)}
        />
      );
    });
    hoverLink();
    const tip = screen.getByTestId('weathermap-link-tooltip');
    expect(tip).toHaveTextContent('No data in the selected range');
    expect(tip).not.toHaveTextContent('14:32');
  });

  test('an up link has no status row, and a Down map keeps its tooltip as it was', () => {
    renderShape(SHAPES.full, 'unknown');
    hoverLink();
    expect(screen.getByTestId('weathermap-link-tooltip')).not.toHaveTextContent(/No data/);
    fireEvent.mouseOut(halves()[0]);
    hoverNode('Core');
    // No metrics and not unknown: no node tooltip, as before.
    expect(screen.queryByTestId('weathermap-node-tooltip')).toBeNull();
  });
});

describe('the status legend', () => {
  const withLegend = (items: Array<{ color: string; label: string }>) => (wm: Weathermap) => {
    wm.settings.statusLegend = { enabled: true, position: { x: 1, y: 1 }, items };
  };
  const rows = () =>
    Array.from(screen.getByTestId('status-legend').children).map((r) => r.textContent!.replace(/\s+/g, ' ').trim());

  test('gains an Unknown row while something on the map is unknown', () => {
    renderShape(SHAPES.none, 'unknown', withLegend([{ color: '#ff0000', label: 'Down' }]));
    expect(rows()).toEqual(['Down', 'Unknown']);
  });

  test('has no Unknown row when nothing is unknown', () => {
    renderShape(SHAPES.full, 'unknown', withLegend([{ color: '#ff0000', label: 'Down' }]));
    expect(rows()).toEqual(['Down']);
  });

  test('has no Unknown row on a Down map, whatever is missing', () => {
    renderShape(SHAPES.none, undefined, withLegend([{ color: '#ff0000', label: 'Down' }]));
    expect(rows()).toEqual(['Down']);
  });

  test('an enabled legend with no rows of its own shows just Unknown; a disabled one stays hidden', () => {
    const shown = renderShape(SHAPES.none, 'unknown', withLegend([]));
    expect(rows()).toEqual(['Unknown']);
    shown.unmount();
    renderShape(SHAPES.none, 'unknown', (wm) => {
      wm.settings.statusLegend = { enabled: false, position: { x: 1, y: 1 }, items: [] };
    });
    expect(screen.queryByTestId('status-legend')).toBeNull();
  });
});
