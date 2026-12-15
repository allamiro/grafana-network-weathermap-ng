// A second reading per link side (#470): a side can show a second value after
// its first, e.g. receive power and traffic on one optical link:
// "-23.1  dBm, 4.2 Gb/s". The second reading is text only. The color, the
// sign rule and the no-data look still come from the first reading, through
// the link's scale (#469). It is in the tooltip and follows the timeline.
//
// The maps are built from plain objects, so on a build without second
// readings they render, and fail on what they assert.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Threshold, Weathermap } from './types';
import { getConnectedLinkData, getData, getData2, theme } from './testData';
import {
  generateBasicLink,
  generateBasicNode,
  getSolidFromAlphaColor,
  handleVersionedStateUpdates,
  measureText,
  needsMigration,
  secondReadingOpacity,
} from './utils';
import { emotionStyle, normalizeRender, scaleFacts } from './test/renderSnapshot';

// The label clearance step (#722) also moves value labels off each other. A
// test of the collision solver's own work has it stand aside, or it would
// hide a solver that measures the labels wrongly; everywhere else it runs.
const clearance = { on: true };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    clearLabels: (labels: unknown[], ...rest: unknown[]) =>
      clearance.on ? actual.clearLabels(labels, ...rest) : labels.map(() => null),
  };
});
afterEach(() => {
  clearance.on = true;
});
import { linkName } from './a11y';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'traffic-10', type: FieldType.number, values: [1, 10] },
      { name: 'traffic-60', type: FieldType.number, values: [1, 60] },
      { name: 'traffic-90', type: FieldType.number, values: [1, 90] },
      // Receive power in dBm: negative, with a decimal.
      { name: 'rx-a', type: FieldType.number, values: [-30, -23.1] },
      { name: 'rx-z', type: FieldType.number, values: [-20, -45.2] },
      // Traffic in bits/s.
      { name: 'bps-a', type: FieldType.number, values: [1e9, 4.2e9] },
      { name: 'bps-z', type: FieldType.number, values: [1e9, 1.5e9] },
      { name: 'status-down', type: FieldType.number, values: [1, 0] },
    ],
  }),
];

const panelProps = (wm: Weathermap, data = series(), extra: Record<string, unknown> = {}) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: data, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
    ...extra,
  }) as unknown as PanelProps<SimpleOptions>;

const plainColor = (wm: Weathermap) =>
  getSolidFromAlphaColor(wm.settings.link.stroke.color, wm.settings.panel.backgroundColor);

// Sides and links are written as plain keys, so the test reads the same with
// or without the new fields in the types.
type Side = { query?: string; bandwidth?: number; secondaryQuery?: unknown; directionLabel?: string };
const bind = (wm: Weathermap, linkIndex: number, a: Side, z: Side) => {
  const link = wm.links[linkIndex];
  link.id = `second-reading-${linkIndex}`;
  link.sides.A = { ...link.sides.A, ...a } as Weathermap['links'][number]['sides']['A'];
  link.sides.Z = { ...link.sides.Z, ...z } as Weathermap['links'][number]['sides']['Z'];
  return link;
};
const setLinkKey = (wm: Weathermap, linkIndex: number, key: string, value: unknown) => {
  (wm.links[linkIndex] as unknown as Record<string, unknown>)[key] = value;
};

const percentScale = (): Threshold[] => [
  { percent: 0, color: '#111111' },
  { percent: 25, color: '#222222' },
  { percent: 50, color: '#333333' },
  { percent: 75, color: '#444444' },
];

const P = { purple: '#9900ff', orange: '#ff9900', red: '#ff0000', green: '#00ff00' };
const opticalProfile = {
  id: 'rx',
  name: 'Optical Rx',
  mode: 'value',
  unit: 'dBm',
  signedValues: true,
  thresholds: [
    { percent: -100, color: P.red },
    { percent: -41, color: P.orange },
    { percent: -36, color: P.green },
    { percent: 0, color: P.purple },
  ],
};

// A traffic map (default scale: percent, unsigned). Link 0 carries traffic
// with no second reading. Link 1 is an optical link on the "rx" profile:
// receive power first, traffic second.
const opticalMap = () => {
  const wm = handleVersionedStateUpdates(getData2(theme), theme);
  wm.scale = percentScale();
  (wm as unknown as Record<string, unknown>).scaleProfiles = [opticalProfile];
  bind(wm, 0, { query: 'traffic-60', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 });
  bind(wm, 1, { query: 'rx-a', secondaryQuery: 'bps-a' }, { query: 'rx-z', secondaryQuery: 'bps-z' });
  wm.links[1].units = 'dBm';
  setLinkKey(wm, 1, 'secondaryUnits', 'bps');
  setLinkKey(wm, 1, 'scaleProfile', 'rx');
  return wm;
};

const linkPolyline = (link: number, half: 0 | 1 = 0) =>
  screen.getAllByTestId('link')[link].querySelectorAll('polyline')[half];

// The rows of the link tooltip while hovering `half` of link `link`.
const tooltipRows = (link: number, half: 0 | 1 = 0) => {
  fireEvent.mouseMove(linkPolyline(link, half), { clientX: 100, clientY: 150 });
  const tip = screen.getByTestId('weathermap-link-tooltip');
  // A row is a div with no div inside: its values sit in spans (#722).
  const rows = Array.from(tip.querySelectorAll('div'))
    .filter((d) => d.querySelector('div') === null)
    .map((d) => d.textContent);
  const border = emotionStyle(tip).border;
  fireEvent.mouseOut(linkPolyline(link, half));
  return { rows, border };
};

const snapshotOf = (container: HTMLElement) => normalizeRender(container.firstElementChild!).outerHTML;

describe('a second reading per link side (#470)', () => {
  test('both readings render with their own units and signs', () => {
    const { container } = render(<WeathermapPanel {...panelProps(opticalMap())} />);
    // Labels: the A group first, then the Z group. Link 0 has no second
    // reading and reads as before.
    expect(scaleFacts(container).labels).toEqual([
      '60  b/s',
      '-23.1  dBm, 4.20  Gb/s',
      '10  b/s',
      '-45.2  dBm, 1.50  Gb/s',
    ]);
  });

  test('the second reading is never a percentage, even with Show Throughput as Percentage', () => {
    // Link 0 is a traffic link on the percent scale: its first reading turns
    // into a percentage of bandwidth, the second keeps its own unit.
    const wm = opticalMap();
    bind(wm, 0, { secondaryQuery: 'bps-a' }, { secondaryQuery: 'bps-z' });
    setLinkKey(wm, 0, 'secondaryUnits', 'bps');
    wm.links[0].showThroughputPercentage = true;
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    const [a, , z] = scaleFacts(container).labels;
    expect(a).toMatch(/^60(\.0+)?%, 4\.20  Gb\/s$/);
    expect(z).toMatch(/^10(\.0+)?%, 1\.50  Gb\/s$/);
  });

  test('screen readers hear the second reading by name, after the first', () => {
    const { container } = render(<WeathermapPanel {...panelProps(opticalMap())} />);
    const names = Array.from(container.querySelectorAll('[aria-label]'))
      .map((el) => el.getAttribute('aria-label')!)
      .filter((n) => n.includes('dBm'));
    expect(names).toHaveLength(1);
    // Without a name, the second value is called "second reading", as in the
    // tooltip, so it isn't a bare number after the first.
    expect(names[0]).toMatch(
      /, -23\.1 dBm, second reading 4\.20 Gb\/s; .+ to .+, -45\.2 dBm, second reading 1\.50 Gb\/s$/
    );
  });

  test('the two readings are joined with a comma on the label, never a middot', () => {
    const { container } = render(<WeathermapPanel {...panelProps(opticalMap())} />);
    const labels = scaleFacts(container).labels;
    expect(labels.filter((l) => l.includes(', '))).toHaveLength(2);
    labels.forEach((l) => expect(l).not.toContain('·'));
  });

  test("a first reading with a comma of its own is said as it is, not taken for the second reading's separator", () => {
    // Value mapping text can hold a comma. The screen-reader name is built
    // from the two readings, not by splitting the drawn label.
    expect(
      linkName({
        from: 'CORE-A',
        to: 'EDGE-1',
        aText: 'Up, degraded',
        zText: undefined,
        twoWay: false,
        down: false,
        aSecondText: '4.20 Gb/s',
      })
    ).toBe('CORE-A to EDGE-1, Up, degraded, second reading 4.20 Gb/s');
  });

  test("with no Link Units, the second reading follows the link's unit from its value-mode profile", () => {
    // #469: such a link reads in its profile's unit (dBm); so does a second
    // reading with no unit of its own.
    const wm = opticalMap();
    wm.links[1].units = undefined;
    setLinkKey(wm, 1, 'secondaryUnits', undefined);
    bind(wm, 1, { query: 'rx-a', secondaryQuery: 'rx-z' }, { query: 'rx-z', secondaryQuery: 'rx-a' });
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(scaleFacts(container).labels[1]).toBe('-23.1  dBm, -45.2  dBm');
  });

  test('a named second reading: the tooltip row and the screen-reader name use its name', () => {
    const wm = opticalMap();
    setLinkKey(wm, 1, 'secondaryLabel', ' Traffic ');
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(tooltipRows(1).rows).toContain('Traffic - at Node A: 4.20  Gb/s, at Node B: 1.50  Gb/s');
    const name = Array.from(container.querySelectorAll('[aria-label]'))
      .map((el) => el.getAttribute('aria-label')!)
      .find((n) => n.includes('dBm'));
    expect(name).toMatch(/, -23\.1 dBm, Traffic 4\.20 Gb\/s; .+ to .+, -45\.2 dBm, Traffic 1\.50 Gb\/s$/);
    // The map label itself doesn't change: the name is for the tooltip and
    // screen readers, not the dense map.
    expect(scaleFacts(container).labels[1]).toBe('-23.1  dBm, 4.20  Gb/s');
  });

  test('a blank or malformed second reading name keeps the generic wording', () => {
    for (const bad of ['', '   ', 42, null, { label: 'x' }]) {
      const wm = opticalMap();
      setLinkKey(wm, 1, 'secondaryLabel', bad);
      const { unmount } = render(<WeathermapPanel {...panelProps(wm)} />);
      expect(tooltipRows(1).rows).toContain('Second reading - at Node A: 4.20  Gb/s, at Node B: 1.50  Gb/s');
      unmount();
    }
  });

  test('the second reading is drawn dimmer than the first, which drives the color', () => {
    const wm = opticalMap();
    wm.links[0].statusQuery = 'status-down';
    bind(wm, 0, { secondaryQuery: 'traffic-90' }, {});
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    const texts = Array.from(container.querySelectorAll('[data-testid="link-value-label"] text'));
    // A group: link 0 (down), link 1; Z group: link 0 (down), link 1.
    const optical = texts[1];
    expect(optical.textContent).toBe('-23.1  dBm, 4.20  Gb/s');
    // The first reading is the text's own run, in the label font color.
    expect(optical.firstChild!.nodeType).toBe(Node.TEXT_NODE);
    expect(optical.firstChild!.textContent).toBe('-23.1  dBm');
    expect(optical.getAttribute('fill')).toBe(wm.settings.link.label.font);
    // The separator and the second reading are one dimmed run.
    const second = optical.querySelector('tspan')!;
    expect(second.textContent).toBe(', 4.20  Gb/s');
    expect(second.getAttribute('fill-opacity')).toBe('0.7');
    expect(second.getAttribute('fill')).toBeNull();
    // A DOWN label, and a side without a second reading, stay one plain run.
    expect(texts[0].textContent).toBe('DOWN');
    expect(texts[2].textContent).toBe('DOWN');
    texts.filter((t) => !t.textContent!.includes(', ')).forEach((t) => expect(t.querySelector('tspan')).toBeNull());
    expect(container.querySelectorAll('[data-testid="link-value-label"] tspan')).toHaveLength(2);
  });

  test('without its own unit, the second reading uses the link unit', () => {
    // Tx and Rx power on one side: both in dBm, both negative.
    const wm = opticalMap();
    setLinkKey(wm, 1, 'secondaryUnits', undefined);
    bind(wm, 1, { query: 'rx-a', secondaryQuery: 'rx-z' }, { query: 'rx-z', secondaryQuery: 'rx-a' });
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(scaleFacts(container).labels).toEqual([
      '60  b/s',
      '-23.1  dBm, -45.2  dBm',
      '10  b/s',
      '-45.2  dBm, -23.1  dBm',
    ]);
  });

  test('the color follows the first reading through the link scale', () => {
    const wm = opticalMap();
    // The traffic link gets a second reading too: 90 % would be #444444.
    bind(wm, 0, { secondaryQuery: 'traffic-90' }, { secondaryQuery: 'traffic-90' });
    wm.settings.animation = { enabled: true };
    const { container, unmount } = render(<WeathermapPanel {...panelProps(wm)} />);

    // The second readings are really there (on a build without them this
    // is where the test fails).
    expect(scaleFacts(container).labels).toEqual([
      '60  b/s, 90  b/s',
      '-23.1  dBm, 4.20  Gb/s',
      '10  b/s, 90  b/s',
      '-45.2  dBm, 1.50  Gb/s',
    ]);
    // Traffic link: 60 % and 10 % on the default scale. Optical link: the
    // "rx" profile colors -23.1 dBm green and -45.2 dBm red; 4.2 Gb/s would
    // be purple (>= 0) if the second reading drove the color.
    expect(scaleFacts(container).links).toEqual([
      { strokes: ['#333333', '#111111'], arrows: ['#333333', '#111111'] },
      { strokes: [P.green, P.red], arrows: [P.green, P.red] },
    ]);
    // The traffic link's animation dots take its side colors too, not the
    // 90 % color. (A negative reading has no dots.)
    expect(new Set(scaleFacts(container).dots)).toEqual(new Set(['#333333', '#111111']));
    expect(tooltipRows(1).border).toBe(`1px solid ${P.green}`);
    unmount();

    // So do the gradient stops.
    wm.settings.link.gradientColor = true;
    const gradientMap = render(<WeathermapPanel {...panelProps(wm)} />).container;
    const gradient = (id: string) =>
      Array.from(gradientMap.querySelectorAll(`[id$="-${id}"] stop`)).map((s) => s.getAttribute('stop-color'));
    expect(gradient('grad-a-second-reading-0')).toEqual(['#333333', '#111111']);
    expect(gradient('grad-a-second-reading-1')).toEqual([P.green, P.red]);
  });

  test('a missing second reading shows n/a for that reading only', () => {
    const wm = opticalMap();
    // A: the second series is missing. Z: the first series is missing.
    bind(wm, 1, { query: 'rx-a', secondaryQuery: 'missing' }, { query: 'missing', secondaryQuery: 'bps-z' });
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    expect(scaleFacts(container).labels).toEqual(['60  b/s', '-23.1  dBm, n/a', '10  b/s', 'n/a, 1.50  Gb/s']);
    // A keeps its reading's color; Z has no first reading, so it takes the
    // plain link color, whatever the second reading says.
    expect(scaleFacts(container).links[1]).toEqual({
      strokes: [P.green, plainColor(wm)],
      arrows: [P.green, plainColor(wm)],
    });
  });

  test('a second reading of 0 is a reading, not n/a', () => {
    const data = series();
    data.push(
      toDataFrame({
        fields: [
          { name: 'Time', type: FieldType.time, values: [1000, 2000] },
          { name: 'zero', type: FieldType.number, values: [5, 0] },
        ],
      })
    );
    const wm = opticalMap();
    bind(wm, 1, { secondaryQuery: 'zero' }, { secondaryQuery: 'zero' });
    const { container } = render(<WeathermapPanel {...panelProps(wm, data)} />);
    expect(scaleFacts(container).labels[1]).toBe('-23.1  dBm, 0  b/s');
  });

  // A rename leaves the link's copy of the node behind (#714). The tooltip
  // row and the link's screen-reader name read the drawn ends, found by id,
  // so the second reading is named after the node as the map has it now.
  test('after a node rename, the second reading row and the screen-reader name use its new label', () => {
    const wm = opticalMap();
    const copy = wm.links[1].nodes[0];
    wm.nodes = wm.nodes.map((n) => (n.id === copy.id ? { ...n, label: 'CORE-RENAMED' } : n));
    expect(wm.links[1].nodes[0].label).not.toBe('CORE-RENAMED');
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    const { rows } = tooltipRows(1);
    expect(rows).toContain(
      `Second reading - at CORE-RENAMED: 4.20  Gb/s, at ${wm.links[1].nodes[1].label}: 1.50  Gb/s`
    );
    expect(rows.join(' ')).not.toContain(`at ${copy.label}:`);
    const name = Array.from(container.querySelectorAll('[aria-label]'))
      .map((el) => el.getAttribute('aria-label')!)
      .find((n) => n.includes('second reading'))!;
    expect(name).toContain('CORE-RENAMED');
    expect(name).not.toContain(copy.label);
  });

  test('the tooltip shows both readings with their units', () => {
    render(<WeathermapPanel {...panelProps(opticalMap())} />);
    // Each side named by the end it is measured at, A then Z, as in the
    // Usage row (#571, #596).
    const { rows } = tooltipRows(1, 0);
    expect(rows).toContain('Usage - at Node A: -23.1  dBm, at Node B: -45.2  dBm');
    expect(rows).toContain('Second reading - at Node A: 4.20  Gb/s, at Node B: 1.50  Gb/s');
    // Hovering the Z half lists them in the same order.
    expect(tooltipRows(1, 1).rows).toContain('Second reading - at Node A: 4.20  Gb/s, at Node B: 1.50  Gb/s');
    // A link without a second reading has no such row.
    expect(tooltipRows(0).rows.filter((r) => r?.startsWith('Second reading'))).toEqual([]);
  });

  test('the tooltip row lists only the sides that have a second reading, with their direction labels', () => {
    const wm = opticalMap();
    bind(wm, 1, { directionLabel: 'To Z' }, {});
    delete (wm.links[1].sides.Z as unknown as Record<string, unknown>).secondaryQuery;
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(tooltipRows(1, 0).rows).toContain('Second reading - To Z: 4.20  Gb/s');
  });

  test('a down link reads DOWN on both sides; the tooltip keeps the second reading', () => {
    const wm = opticalMap();
    wm.links[1].statusQuery = 'status-down';
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(scaleFacts(container).labels).toEqual(['60  b/s', 'DOWN', '10  b/s', 'DOWN']);
    expect(tooltipRows(1).rows).toContain('Second reading - at Node A: 4.20  Gb/s, at Node B: 1.50  Gb/s');
  });

  test('timeline scrubbing moves both readings', () => {
    const wm = opticalMap();
    wm.settings.link.timeline = { enabled: true };
    bind(wm, 0, { query: 'traffic', bandwidth: 100 }, { query: 'traffic', bandwidth: 100 });
    bind(wm, 1, { query: 'rx-a', secondaryQuery: 'bps-a' }, { query: 'rx-z', secondaryQuery: 'bps-z' });
    const frame = (refId: string, name: string, values: Array<number | null>) =>
      toDataFrame({
        refId,
        fields: [
          { name: 'Time', values: [1200, 2000] },
          { name: 'Value', values, config: { displayNameFromDS: name } },
        ],
      });
    const data = [
      frame('A', 'rx-a', [-38, -23.1]),
      frame('B', 'rx-z', [-40, -45.2]),
      frame('C', 'bps-a', [3.1e9, 4.2e9]),
      // No sample yet at the scrubbed time: n/a then, not the later sample.
      frame('D', 'bps-z', [null, 1.5e9]),
      frame('E', 'traffic', [30, 60]),
    ];
    const { container } = render(<WeathermapPanel {...panelProps(wm, data)} />);
    expect(scaleFacts(container).labels).toEqual([
      '60  b/s',
      '-23.1  dBm, 4.20  Gb/s',
      '60  b/s',
      '-45.2  dBm, 1.50  Gb/s',
    ]);

    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft', keyCode: 37 });
    expect(screen.getByTestId('weathermap-timeline').firstElementChild!.textContent).toBe('1970-01-01 00:00:01');
    expect(scaleFacts(container).labels).toEqual(['30  b/s', '-38  dBm, 3.10  Gb/s', '30  b/s', '-40  dBm, n/a']);
    // The color still follows the first reading at that time: -38 is orange.
    expect(scaleFacts(container).links[1].strokes).toEqual([P.orange, P.orange]);
    expect(tooltipRows(1).rows).toContain('Second reading - at Node A: 3.10  Gb/s, at Node B: n/a');

    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(scaleFacts(container).labels).toEqual([
      '60  b/s',
      '-23.1  dBm, 4.20  Gb/s',
      '60  b/s',
      '-45.2  dBm, 1.50  Gb/s',
    ]);
  });

  test('template variables resolve in the second reading query', () => {
    const wm = opticalMap();
    bind(wm, 1, { secondaryQuery: 'bps-$side' }, { secondaryQuery: 'bps-z' });
    const replaceVariables = (s: string) => s.replace(/\$side/g, 'a');
    const { container } = render(<WeathermapPanel {...panelProps(wm, series(), { replaceVariables })} />);
    expect(scaleFacts(container).labels[1]).toBe('-23.1  dBm, 4.20  Gb/s');
  });

  // Like Link Units and the other user text (#565), the second reading's
  // unit and name may hold template variables.
  test("template variables resolve in the second reading's unit and name", () => {
    const wm = opticalMap();
    setLinkKey(wm, 1, 'secondaryUnits', '$unit');
    setLinkKey(wm, 1, 'secondaryLabel', '${what}');
    const replaceVariables = (s: string) => s.replace(/\$unit/g, 'bps').replace(/\$\{what\}/g, 'Traffic');
    const { container } = render(<WeathermapPanel {...panelProps(wm, series(), { replaceVariables })} />);
    expect(scaleFacts(container).labels[1]).toBe('-23.1  dBm, 4.20  Gb/s');
    expect(tooltipRows(1).rows).toContain('Traffic - at Node A: 4.20  Gb/s, at Node B: 1.50  Gb/s');
  });

  test('a VIA chain shows the second reading on the segment out of the VIA', () => {
    const wm = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    (wm as unknown as Record<string, unknown>).scaleProfiles = [opticalProfile];
    bind(wm, 0, { query: 'rx-a', secondaryQuery: 'bps-a' }, {});
    bind(wm, 1, {}, { query: 'rx-z', secondaryQuery: 'bps-z' });
    wm.links.forEach((l, i) => {
      l.units = 'dBm';
      setLinkKey(wm, i, 'secondaryUnits', 'bps');
      setLinkKey(wm, i, 'scaleProfile', 'rx');
    });
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(scaleFacts(container).labels).toEqual([
      '-23.1  dBm, 4.20  Gb/s',
      '-23.1  dBm, 4.20  Gb/s',
      '-45.2  dBm, 1.50  Gb/s',
    ]);
  });

  // A VIA chain shows the incoming link's A side on the segment out of the
  // VIA (withSideData). The second reading's name belongs to the segment the
  // reading came from, not to the hovered one.
  const viaChain = (names: [unknown, unknown]) => {
    const wm = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    (wm as unknown as Record<string, unknown>).scaleProfiles = [opticalProfile];
    bind(wm, 0, { query: 'rx-a', secondaryQuery: 'bps-a' }, {});
    bind(wm, 1, {}, { query: 'rx-z', secondaryQuery: 'bps-z' });
    wm.links.forEach((l, i) => {
      l.units = 'dBm';
      setLinkKey(wm, i, 'secondaryUnits', 'bps');
      setLinkKey(wm, i, 'scaleProfile', 'rx');
      setLinkKey(wm, i, 'secondaryLabel', names[i]);
    });
    return wm;
  };
  const accessibleName = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('[aria-label]'))
      .map((el) => el.getAttribute('aria-label')!)
      .find((n) => n.includes('dBm'));

  test('through a VIA, the second reading keeps the name of the segment it came from', () => {
    // Named on the first segment only. Hovering the segment out of the VIA
    // shows its A side from the first segment ("Traffic") and its own Z side
    // (no name).
    const { container, unmount } = render(<WeathermapPanel {...panelProps(viaChain(['Traffic', undefined]))} />);
    expect(tooltipRows(1, 0).rows).toEqual(
      expect.arrayContaining(['Traffic - at Node A: 4.20  Gb/s', 'Second reading - at Node B: 1.50  Gb/s'])
    );
    expect(accessibleName(container)).toMatch(
      /, -23\.1 dBm, Traffic 4\.20 Gb\/s; .+, -45\.2 dBm, second reading 1\.50 Gb\/s$/
    );
    unmount();

    // A different name on each segment: each reading keeps its own.
    const second = render(<WeathermapPanel {...panelProps(viaChain(['Traffic', 'Errors']))} />);
    const { rows } = tooltipRows(1, 0);
    expect(rows).toContain('Traffic - at Node A: 4.20  Gb/s');
    expect(rows).toContain('Errors - at Node B: 1.50  Gb/s');
    expect(accessibleName(second.container)).toMatch(/Traffic 4\.20 Gb\/s; .+Errors 1\.50 Gb\/s$/);
    second.unmount();

    // The same name on both (as a VIA split leaves it): one row.
    render(<WeathermapPanel {...panelProps(viaChain(['Traffic', 'Traffic']))} />);
    expect(tooltipRows(1, 0).rows).toContain('Traffic - at Node A: 4.20  Gb/s, at Node B: 1.50  Gb/s');
  });

  test('a first reading that itself holds ", " stays whole; the dimmed run is only the second reading', () => {
    // A custom unit with a comma puts ", " inside the first reading. Cutting
    // the label at its first ", " would move the end of the first reading
    // into the dimmed run, and into the screen reader's second reading.
    const wm = opticalMap();
    wm.links[1].units = 'suffix: dBm, rx';
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    const labels = Array.from(container.querySelectorAll('[data-testid="link-value-label"] text')).filter((t) =>
      t.querySelector('[data-testid="link-second-reading"]')
    );
    expect(labels).toHaveLength(2);
    const [a] = labels;
    expect(a.textContent).toBe('-23.1   dBm, rx, 4.20  Gb/s');
    expect(a.firstChild!.textContent).toBe('-23.1   dBm, rx');
    expect(a.querySelector('[data-testid="link-second-reading"]')!.textContent).toBe(', 4.20  Gb/s');
    expect(accessibleName(container)).toMatch(/-23\.1 +dBm, rx, /);
  });

  test('the second reading is dimmed only as far as it keeps 4.5:1 against the pill', () => {
    // A mid-grey label font on the default dark pill: 0.7 would fall to about
    // 3:1, so the second reading is drawn nearly at full strength.
    const wm = opticalMap();
    wm.settings.link.label.font = '#888888';
    wm.settings.link.label.background = '#181b1f';
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    const run = container.querySelector('[data-testid="link-second-reading"]')!;
    expect(run.getAttribute('fill-opacity')).toBe(String(secondReadingOpacity('#888888', '#181b1f')));
    expect(Number(run.getAttribute('fill-opacity'))).toBeGreaterThan(0.7);
  });

  test('over a transparent panel, the pill is read over the panel color Grafana draws under the map', () => {
    // A transparent pill on a transparent panel (#00000000, as the color
    // picker saves it) shows Grafana's panel color: background.primary,
    // #181b1f in the dark theme. Read over the darker dashboard canvas
    // (#111217) instead, this grey would be dimmed to 0.8, below 4.5:1
    // against what is really behind it.
    const wm = opticalMap();
    wm.settings.link.label.font = '#999999';
    wm.settings.link.label.background = '#00000000';
    wm.settings.panel.backgroundColor = '#00000000';
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    const run = container.querySelector('[data-testid="link-second-reading"]')!;
    expect(run.getAttribute('fill-opacity')).toBe(
      String(secondReadingOpacity('#999999', '#00000000', '#00000000', '#181b1f'))
    );
    expect(run.getAttribute('fill-opacity')).toBe('0.85');
    expect(secondReadingOpacity('#999999', '#00000000', '#00000000', '#111217')).toBe(0.8);
  });

  test('malformed saved second readings never break the map', () => {
    for (const bad of [42, null, {}, ['bps-a'], '']) {
      const wm = opticalMap();
      bind(wm, 1, { secondaryQuery: bad }, { secondaryQuery: bad });
      setLinkKey(wm, 1, 'secondaryUnits', bad);
      const { container, unmount } = render(<WeathermapPanel {...panelProps(wm)} />);
      // Read as no second reading.
      expect(scaleFacts(container).labels).toEqual(['60  b/s', '-23.1  dBm', '10  b/s', '-45.2  dBm']);
      unmount();
    }
  });
});

// The label is one line, so every place that measures it (pill, collision
// solver, node clearance, port labels, down badges) measures the whole of it.
describe('a two-reading label is measured as it is drawn (#470)', () => {
  interface Box {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }
  const num = (el: Element, attr: string) => parseFloat(el.getAttribute(attr) ?? 'NaN');
  const translate = (el: Element): [number, number] => {
    const m = /translate\(\s*([-0-9.e]+)\s*,?\s*([-0-9.e]+)/.exec(el.getAttribute('transform') ?? '')!;
    return [parseFloat(m[1]), parseFloat(m[2])];
  };
  const labelBoxes = (): Array<Box & { text: string; width: number }> =>
    screen.getAllByTestId('link-value-label').map((g) => {
      const [x, y] = translate(g);
      const r = g.querySelector('rect')!;
      return {
        text: g.querySelector('text')!.textContent!,
        width: num(r, 'width'),
        x1: x + num(r, 'x'),
        y1: y + num(r, 'y'),
        x2: x + num(r, 'x') + num(r, 'width'),
        y2: y + num(r, 'y') + num(r, 'height'),
      };
    });
  const overlaps = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
  const overlappingPairs = (boxes: Box[]) =>
    boxes.flatMap((a, i) =>
      boxes
        .slice(i + 1)
        .filter((b) => overlaps(a, b))
        .map(() => i)
    );

  // Three links drawn on top of each other between two nodes, every side
  // with two readings.
  const stackedLinks = (labelCollision: boolean) => {
    const base = getData(theme);
    const l = generateBasicNode('L', [150, 200], theme);
    const r = generateBasicNode('R', [450, 200], theme);
    const links = [0, 1, 2].map((i) => {
      const link = generateBasicLink([l, r]);
      link.id = `stack-${i}`;
      link.units = 'dBm';
      (link as unknown as Record<string, unknown>).secondaryUnits = 'bps';
      link.sides.A = { ...link.sides.A, query: 'rx-a', secondaryQuery: 'bps-a' } as typeof link.sides.A;
      link.sides.Z = { ...link.sides.Z, query: 'rx-z', secondaryQuery: 'bps-z' } as typeof link.sides.Z;
      return link;
    });
    l.anchors[0].numLinks = 3;
    r.anchors[0].numLinks = 3;
    const wm = handleVersionedStateUpdates({ ...base, nodes: [l, r], links }, theme);
    wm.settings.link.signedValues = true;
    wm.settings.link.labelCollision = labelCollision;
    return wm;
  };

  test('the pill fits both readings, and the collision solver keeps two-reading labels apart', () => {
    const fs = stackedLinks(true).settings.fontSizing.link;
    clearance.on = false;
    // The control: without the solver the labels sit on top of each other.
    const off = render(<WeathermapPanel {...panelProps(stackedLinks(false))} />);
    expect(overlappingPairs(labelBoxes()).length).toBeGreaterThan(0);
    off.unmount();

    render(<WeathermapPanel {...panelProps(stackedLinks(true))} />);
    const boxes = labelBoxes();
    expect(boxes.map((b) => b.text)).toEqual([
      ...Array(3).fill('-23.1  dBm, 4.20  Gb/s'),
      ...Array(3).fill('-45.2  dBm, 1.50  Gb/s'),
    ]);
    // Each pill is as wide as the whole label it holds.
    boxes.forEach((b) => expect(b.width).toBe(measureText(b.text, fs).width + fs * 1.5));
    expect(overlappingPairs(boxes)).toEqual([]);
  });

  // With the solver off, the clearance step keeps them apart by itself (#722).
  test('two-reading labels on stacked links are drawn apart without the collision solver', () => {
    render(<WeathermapPanel {...panelProps(stackedLinks(false))} />);
    const boxes = labelBoxes();
    expect(boxes).toHaveLength(6);
    expect(overlappingPairs(boxes)).toEqual([]);
  });
});

describe('saved maps without a second reading do not change (#470)', () => {
  // The same map rendered with and without the new keys must produce the
  // same DOM: a unit with no second query, or an empty query, is no second
  // reading. (The existing render-control snapshots cover maps saved before
  // #470 and must not change.)
  const compare = (edit: (wm: Weathermap) => void) => {
    const base = () => {
      const wm = opticalMap();
      [0, 1].forEach((i) => {
        delete (wm.links[i].sides.A as unknown as Record<string, unknown>).secondaryQuery;
        delete (wm.links[i].sides.Z as unknown as Record<string, unknown>).secondaryQuery;
        delete (wm.links[i] as unknown as Record<string, unknown>).secondaryUnits;
      });
      wm.settings.link.gradientColor = true;
      wm.settings.animation = { enabled: true };
      return wm;
    };
    const a = render(<WeathermapPanel {...panelProps(base())} />);
    const without = snapshotOf(a.container);
    a.unmount();
    const wm = base();
    edit(wm);
    const b = render(<WeathermapPanel {...panelProps(wm)} />);
    const withThem = snapshotOf(b.container);
    b.unmount();
    expect(withThem).toBe(without);
  };

  test('a second reading unit with no second query', () => compare((wm) => setLinkKey(wm, 1, 'secondaryUnits', 'bps')));
  test('an empty second query', () => compare((wm) => bind(wm, 1, { secondaryQuery: '' }, { secondaryQuery: '' })));

  test('a current map with a second reading is not migrated or written back', () => {
    const wm = opticalMap();
    expect(needsMigration(wm)).toBe(false);
    const onOptionsChange = jest.fn();
    render(<WeathermapPanel {...panelProps(wm, series(), { onOptionsChange })} />);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });
});
