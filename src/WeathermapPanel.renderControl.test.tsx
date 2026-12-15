// Render control for scale profiles (#469) and two readings per side (#470).
//
// Those features change how every link picks its color, its value text and
// its legend. Maps saved without them must render exactly as they do today,
// so this file pins today's full render of the maps we have: the legacy
// all_dashboards.json map, the testData map in both color modes (including a
// down link, animation and gradients), a signed dBm map live and scrubbed,
// and the branches a scale can skip: a percent side with no bandwidth, a side
// under the lowest threshold, a link through a connection (VIA) node, a
// single-direction link and a bent link with a gradient.
//
// Two layers per map:
// - explicit expectations for what a color scale decides (stroke and arrow
//   color per side, label text, legend rows, animation dot colors, tooltip
//   border), so a failure names the broken behavior;
// - a snapshot of the whole panel (SVG, legend, timestamp and timeline row),
//   normalized by normalizeRender, which catches everything else: label and
//   port label positions, band heights, gradient stops, down markers.
//
// These pass on main. A later PR that changes either layer for one of these
// maps has changed an existing map: fix the PR, don't re-record.
//
// The one allowed reason to re-record (jest -u) is a dependency bump (Grafana,
// emotion, React) that changes markup or styles we don't own. A re-record goes
// in its own commit with nothing else in it, so its diff is reviewed on its
// own and can't hide a change to how a map is drawn.
import React from 'react';
import fs from 'fs';
import path from 'path';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { LinkSide, SimpleOptions, Threshold, Weathermap } from './types';
import { getConnectedLinkData, getData, getData2, theme } from './testData';
import { getSolidFromAlphaColor, handleVersionedStateUpdates } from './utils';
import { emotionStyle, normalizeRender, scaleFacts } from './test/renderSnapshot';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

// One wide frame: each value field is a bindable series named after the
// field. Live values are the last sample.
const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'traffic-10', type: FieldType.number, values: [1, 10] },
      { name: 'traffic-60', type: FieldType.number, values: [1, 60] },
      { name: 'traffic-90', type: FieldType.number, values: [1, 90] },
      { name: 'value-1200', type: FieldType.number, values: [0, 1200] },
      { name: 'value-negative', type: FieldType.number, values: [5, -5] },
      { name: 'status-up', type: FieldType.number, values: [1, 1] },
      { name: 'status-down', type: FieldType.number, values: [1, 0] },
      { name: 'rx-green', type: FieldType.number, values: [-50, -23] },
      { name: 'rx-red', type: FieldType.number, values: [-20, -45] },
      { name: 'rx-zero', type: FieldType.number, values: [-3, 0] },
      { name: 'varied', type: FieldType.number, values: [100000, 489167.8772070111] },
      { name: 'constant', type: FieldType.number, values: [700000, 700000] },
      { name: 'below-first-stop', type: FieldType.number, values: [50000, 50000] },
    ],
  }),
];

const panelProps = (wm: Weathermap, data = series()) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: data, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

// The panel (legend, SVG, timestamp and our timeline row) as a readable
// snapshot. Only the slider's container is left out: the <Slider> markup in it
// is Grafana's. The scrub-time label and the Live button stay in.
const panelSnapshot = (container: HTMLElement) =>
  normalizeRender(container.firstElementChild!, { omit: ['[data-testid="weathermap-timeline"] > div'] });

// The color of a side with no threshold applied: the plain link stroke.
const plainColor = (wm: Weathermap) =>
  getSolidFromAlphaColor(wm.settings.link.stroke.color, wm.settings.panel.backgroundColor);

// The hover tooltip's border for one half of a link (0 = A, 1 = Z).
const tooltipBorder = (link: number, half: 0 | 1) => {
  const polyline = screen.getAllByTestId('link')[link].querySelectorAll('polyline')[half];
  fireEvent.mouseMove(polyline, { clientX: 100, clientY: 150 });
  const border = emotionStyle(screen.getByTestId('weathermap-link-tooltip')).border;
  fireEvent.mouseOut(polyline);
  return border;
};

const legacyMap = (): Weathermap => {
  const file = path.join(__dirname, '..', 'testing', 'grafana', 'dashboards', 'all_dashboards.json');
  const legacy = JSON.parse(fs.readFileSync(file, 'utf8')).panels[0].options.weathermap;
  return handleVersionedStateUpdates(legacy, theme);
};

type Side = { query?: string; bandwidth?: number; portLabel?: string };
const bind = (wm: Weathermap, linkIndex: number, a: Side, z: Side) => {
  const link = wm.links[linkIndex];
  link.id = `control-link-${linkIndex}`;
  link.sides.A = { ...link.sides.A, ...a };
  link.sides.Z = { ...link.sides.Z, ...z };
  return link;
};

// The testData map with two links between Node A and Node B.
const twoLinkMap = () => handleVersionedStateUpdates(getData2(theme), theme);

const percentScale = (): Threshold[] => [
  { percent: 0, color: '#111111' },
  { percent: 25, color: '#222222' },
  { percent: 50, color: '#333333' },
  { percent: 75, color: '#444444' },
];

const P = { purple: '#9900ff', orange: '#ff9900', red: '#ff0000', green: '#00ff00' };
// Optical thresholds as a hand-edited map might save them: out of order.
const opticalScale = (): Threshold[] => [
  { percent: 0, color: P.purple },
  { percent: -41, color: P.orange },
  { percent: -100, color: P.red },
  { percent: -36, color: P.green },
];

const signedMap = () => {
  const wm = twoLinkMap();
  wm.settings.link.signedValues = true;
  wm.settings.colorScaleMode = 'value';
  wm.settings.scale.scaleUnit = 'dBm';
  wm.settings.scale.title = 'Rx power';
  wm.scale = opticalScale();
  wm.links.forEach((l) => (l.units = 'dBm'));
  return wm;
};

describe('render control: existing maps render exactly as before (#469, #470)', () => {
  test('the legacy all_dashboards.json map', () => {
    // The oldest saved map in the repo: no version, an object-keyed scale,
    // a dark background, zoomed out and panned.
    const wm = legacyMap();
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    // 489 kb/s of 1 Mb/s = 48.9 % -> the 40 % band; 700 kb/s = 70 % -> the 50 % band.
    expect(scaleFacts(container)).toEqual({
      links: [{ strokes: ['#F2495C', '#C4162A'], arrows: ['#F2495C', '#C4162A'] }],
      labels: ['489  kb/s', '700  kb/s'],
      legend: {
        title: 'Traffic Load',
        rows: [
          ['10% - 20%', '#73BF69'],
          ['20% - 30%', '#FADE2A'],
          ['30% - 40%', '#FF9830'],
          ['40% - 50%', '#F2495C'],
          ['50% - 75%', '#C4162A'],
          ['75% - 100%', '#B877D9'],
        ],
      },
      dots: [],
      downMarkers: 0,
    });
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('the testData map, percent mode: labels, port labels, percentage labels and n/a', () => {
    const wm = twoLinkMap();
    wm.scale = percentScale();
    bind(
      wm,
      0,
      { query: 'traffic-60', bandwidth: 100, portLabel: 'xe-0/0/1' },
      { query: 'traffic-10', bandwidth: 100, portLabel: 'xe-0/0/2' }
    );
    // A missing series reads n/a; on a throughput map it still colors as 0 %.
    bind(
      wm,
      1,
      { query: 'missing', bandwidth: 100 },
      { query: 'traffic-90', bandwidth: 100 }
    ).showThroughputPercentage = true;
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    expect(scaleFacts(container)).toEqual({
      links: [
        { strokes: ['#333333', '#111111'], arrows: ['#333333', '#111111'] },
        { strokes: ['#111111', '#444444'], arrows: ['#111111', '#444444'] },
      ],
      // All A-side labels, then all Z-side labels.
      labels: ['60  b/s', 'n/a', '10  b/s', '90.00%'],
      legend: {
        title: 'Traffic Load',
        rows: [
          ['0% - 25%', '#111111'],
          ['25% - 50%', '#222222'],
          ['50% - 75%', '#333333'],
          ['75% - 100%', '#444444'],
        ],
      },
      dots: [],
      downMarkers: 0,
    });
    expect(screen.getByText('xe-0/0/1')).toBeInTheDocument();
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('the testData map, percent mode with a scale saved out of order', () => {
    // Without signed values the saved order is used as is, and the LAST
    // threshold at or under the value wins: 60 % takes the 25 % band, not
    // the 50 % one. Odd, but it is what such a saved map shows today.
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    wm.scale = [
      { percent: 50, color: '#333333' },
      { percent: 0, color: '#111111' },
      { percent: 25, color: '#222222' },
    ];
    bind(wm, 0, { query: 'traffic-60', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 });
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    expect(scaleFacts(container)).toEqual({
      links: [{ strokes: ['#222222', '#111111'], arrows: ['#222222', '#111111'] }],
      labels: ['60  b/s', '10  b/s'],
      legend: {
        title: 'Traffic Load',
        rows: [
          ['50% - 0%', '#333333'],
          ['0% - 25%', '#111111'],
          ['25% - 100%', '#222222'],
        ],
      },
      dots: [],
      downMarkers: 0,
    });
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('the testData map with gradients, animation and a down link', () => {
    const wm = twoLinkMap();
    wm.scale = percentScale();
    wm.settings.link.gradientColor = true;
    wm.settings.animation = { enabled: true };
    bind(wm, 0, { query: 'traffic-60', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 }).statusQuery =
      'status-up';
    // Down with animation on: DOWN labels, dashed down-color halves, ✕ markers.
    bind(wm, 1, { query: 'traffic-90', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 }).statusQuery =
      'status-down';
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    const gradient = (id: string) =>
      Array.from(container.querySelectorAll(`[id$="-${id}"] stop`)).map((s) => s.getAttribute('stop-color'));
    expect(gradient('grad-a-control-link-0')).toEqual(['#333333', '#111111']);
    expect(gradient('grad-z-control-link-0')).toEqual(['#333333', '#111111']);
    expect(gradient('grad-a-control-link-1')).toEqual(['#444444', '#111111']);
    expect(scaleFacts(container)).toEqual({
      links: [
        {
          strokes: ['url(#grad-a-control-link-0)', 'url(#grad-z-control-link-0)'],
          arrows: ['url(#grad-a-control-link-0)', 'url(#grad-z-control-link-0)'],
        },
        { strokes: ['#d32f2f', '#d32f2f'], arrows: ['#d32f2f', '#d32f2f'] },
      ],
      labels: ['60  b/s', 'DOWN', '10  b/s', 'DOWN'],
      legend: expect.objectContaining({ title: 'Traffic Load' }),
      // Dots take the scale color of their direction: five at 60 % A->Z, two at 10 % Z->A.
      dots: ['#333333', '#333333', '#333333', '#333333', '#333333', '#111111', '#111111'],
      downMarkers: 3,
    });
    expect(screen.getByTestId('animation-legend')).toBeInTheDocument();
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('the testData map, Absolute Value mode with a scale saved out of order', () => {
    const wm = twoLinkMap();
    wm.settings.colorScaleMode = 'value';
    wm.settings.scale.scaleUnit = 'bps';
    wm.scale = [
      { percent: 0, color: '#111111' },
      { percent: 1000, color: '#333333' },
      { percent: 500, color: '#222222' },
    ];
    // 1200 passes 0, 1000 and 500 in saved order: the last one, 500, wins.
    // A negative reading clamps to 0 without signed values.
    bind(wm, 0, { query: 'value-1200' }, { query: 'value-negative' });
    bind(wm, 1, { query: 'traffic-60' }, { query: 'missing' });
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    expect(scaleFacts(container)).toEqual({
      links: [
        { strokes: ['#222222', '#111111'], arrows: ['#222222', '#111111'] },
        { strokes: ['#111111', '#111111'], arrows: ['#111111', '#111111'] },
      ],
      labels: ['1.20  kb/s', '60  b/s', '0  b/s', 'n/a'],
      legend: {
        title: 'Traffic Load',
        rows: [
          ['0 b/s – 1 kb/s', '#111111'],
          ['1 kb/s – 500 b/s', '#333333'],
          ['500 b/s+', '#222222'],
        ],
      },
      dots: [],
      downMarkers: 0,
    });
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('Absolute Value mode with "Toggle all as Percentage" on', () => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    wm.settings.colorScaleMode = 'value';
    wm.settings.link.showAllWithPercentage = true;
    wm.scale = [
      { percent: 0, color: '#111111' },
      { percent: 50, color: '#222222' },
    ];
    // Percentages need a bandwidth: without one the label reads n/a.
    bind(wm, 0, { query: 'traffic-60', bandwidth: 0 }, { query: 'traffic-10', bandwidth: 40 });
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    expect(scaleFacts(container)).toEqual({
      links: [{ strokes: ['#222222', '#111111'], arrows: ['#222222', '#111111'] }],
      labels: ['n/a', '25.00%'],
      legend: {
        title: 'Traffic Load',
        rows: [
          ['0 – 50', '#111111'],
          ['50+', '#222222'],
        ],
      },
      dots: [],
      downMarkers: 0,
    });
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('a signed dBm map: signs, sorted thresholds, legend unit and n/a', () => {
    const wm = signedMap();
    bind(wm, 0, { query: 'rx-green' }, { query: 'rx-red' });
    // A real 0 dBm takes the 0 band; no reading is n/a in the plain color.
    bind(wm, 1, { query: 'rx-zero' }, { query: 'missing' });
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    expect(scaleFacts(container)).toEqual({
      links: [
        { strokes: [P.green, P.red], arrows: [P.green, P.red] },
        { strokes: [P.purple, plainColor(wm)], arrows: [P.purple, plainColor(wm)] },
      ],
      labels: ['-23  dBm', '0  dBm', '-45  dBm', 'n/a'],
      legend: {
        title: 'Rx power',
        rows: [
          ['-100 dBm to -41 dBm', P.red],
          ['-41 dBm to -36 dBm', P.orange],
          ['-36 dBm to 0 dBm', P.green],
          ['≥ 0 dBm', P.purple],
        ],
      },
      dots: [],
      downMarkers: 0,
    });
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('a signed dBm map scrubbed back on the timeline', () => {
    const wm = signedMap();
    wm.settings.link.timeline = { enabled: true };
    bind(wm, 0, { query: 'rx-a' }, { query: 'rx-z' });
    bind(wm, 1, { query: 'rx-z' }, { query: 'rx-a' });
    const data = [
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'Time', values: [1200, 2000] },
          { name: 'Value', values: [-38, -23], config: { displayNameFromDS: 'rx-a' } },
        ],
      }),
      toDataFrame({
        refId: 'B',
        fields: [
          { name: 'Time', values: [1200, 2000] },
          { name: 'Value', values: [null, -20], config: { displayNameFromDS: 'rx-z' } },
        ],
      }),
    ];
    const { container } = render(<WeathermapPanel {...panelProps(wm, data)} />);
    expect(scaleFacts(container).labels).toEqual(['-23  dBm', '-20  dBm', '-20  dBm', '-23  dBm']);
    const timeLabel = () => screen.getByTestId('weathermap-timeline').firstElementChild!.textContent;
    expect(timeLabel()).toBe('Live (latest)');
    expect(screen.getByRole('button', { name: 'Live' })).toBeDisabled();

    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft', keyCode: 37 });
    expect(timeLabel()).toBe('1970-01-01 00:00:01');
    expect(screen.getByRole('button', { name: 'Live' })).toBeEnabled();

    // At the scrubbed time rx-a reads -38 dBm and rx-z has no sample yet.
    expect(scaleFacts(container)).toEqual({
      links: [
        { strokes: [P.orange, plainColor(wm)], arrows: [P.orange, plainColor(wm)] },
        { strokes: [plainColor(wm), P.orange], arrows: [plainColor(wm), P.orange] },
      ],
      labels: ['-38  dBm', 'n/a', 'n/a', '-38  dBm'],
      legend: expect.objectContaining({ title: 'Rx power' }),
      dots: [],
      downMarkers: 0,
    });
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('percent mode, a side with no bandwidth: the plain link color', () => {
    // A percentage needs a bandwidth. Without one (0, or not saved at all on a
    // hand-edited map) the side keeps the plain link color, not the first stop.
    const wm = twoLinkMap();
    wm.scale = percentScale();
    const link = bind(wm, 0, { query: 'traffic-60', bandwidth: 0 }, { query: 'traffic-90' });
    delete (link.sides.Z as Partial<LinkSide>).bandwidth;
    bind(wm, 1, { query: 'traffic-90', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 });
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    const plain = plainColor(wm);
    expect(percentScale().map((t) => t.color)).not.toContain(plain);
    expect(scaleFacts(container)).toEqual({
      links: [
        { strokes: [plain, plain], arrows: [plain, plain] },
        { strokes: ['#444444', '#111111'], arrows: ['#444444', '#111111'] },
      ],
      // Without a bandwidth the label is the plain reading.
      labels: ['60  b/s', '90  b/s', '90  b/s', '10  b/s'],
      legend: expect.objectContaining({ title: 'Traffic Load' }),
      dots: [],
      downMarkers: 0,
    });
    expect(tooltipBorder(0, 0)).toBe(`1px solid ${plain}`);
    expect(tooltipBorder(0, 1)).toBe(`1px solid ${plain}`);
    expect(tooltipBorder(1, 0)).toBe('1px solid #444444');
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('the legacy map, a side below the lowest threshold: the plain link color', () => {
    // 50 kb/s of 1 Mb/s = 5 %, under the legacy scale's first stop at 10 %.
    const wm = legacyMap();
    wm.links[0].sides.A.query = 'below-first-stop';
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    const plain = plainColor(wm);
    expect(wm.scale.map((t) => t.color)).not.toContain(plain);
    expect(scaleFacts(container)).toEqual({
      links: [{ strokes: [plain, '#C4162A'], arrows: [plain, '#C4162A'] }],
      labels: ['50  kb/s', '700  kb/s'],
      legend: expect.objectContaining({ title: 'Traffic Load' }),
      dots: [],
      downMarkers: 0,
    });
    expect(tooltipBorder(0, 0)).toBe(`1px solid ${plain}`);
    expect(tooltipBorder(0, 1)).toBe('1px solid #C4162A');
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('a link through a connection (VIA) node', () => {
    // Node A -> C0 (connection) -> Node B. The segment into C0 draws only its
    // A half, with no arrow and no Z label. The segment out of C0 shows the
    // incoming link's A side (60 %, not its own 90 %), starts with a junction
    // dot in that color, and carries the Z side of the whole run.
    //
    // Recorded again on purpose (#722): the two labels of the segment out of
    // C0 were laid out on that segment's own arrowheads, and are each laid
    // out 3.3 units back, clear of them. Nothing else in the snapshot moved.
    const wm = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    wm.scale = percentScale();
    bind(wm, 0, { query: 'traffic-60', bandwidth: 100 }, { query: 'traffic-90', bandwidth: 100 });
    bind(wm, 1, { query: 'traffic-90', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 });
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    expect(scaleFacts(container)).toEqual({
      links: [
        { strokes: ['#333333'], arrows: [] },
        { strokes: ['#333333', '#111111'], arrows: ['#333333', '#111111'] },
      ],
      labels: ['60  b/s', '60  b/s', '10  b/s'],
      legend: expect.objectContaining({ title: 'Traffic Load' }),
      dots: [],
      downMarkers: 0,
    });
    const segments = screen.getAllByTestId('link');
    expect(segments[0].querySelectorAll('circle')).toHaveLength(0);
    expect(Array.from(segments[1].querySelectorAll('circle')).map((c) => c.getAttribute('fill'))).toEqual(['#333333']);
    expect(tooltipBorder(1, 0)).toBe('1px solid #333333');
    expect(tooltipBorder(1, 1)).toBe('1px solid #111111');
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('a single-direction link, with animation', () => {
    // No Z half, no Z arrow, no Z label and no Z->A dots.
    const wm = twoLinkMap();
    wm.scale = percentScale();
    wm.settings.animation = { enabled: true };
    bind(wm, 0, { query: 'traffic-60', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 });
    bind(wm, 1, { query: 'traffic-90', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 }).singleDirection =
      true;
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    expect(scaleFacts(container)).toEqual({
      links: [
        { strokes: ['#333333', '#111111'], arrows: ['#333333', '#111111'] },
        { strokes: ['#444444'], arrows: ['#444444'] },
      ],
      labels: ['60  b/s', '90  b/s', '10  b/s'],
      legend: expect.objectContaining({ title: 'Traffic Load' }),
      // Five A->Z dots at 60 % and two Z->A at 10 % on the first link; seven
      // A->Z dots at 90 % and none back on the single-direction one.
      dots: [...Array(5).fill('#333333'), ...Array(2).fill('#111111'), ...Array(7).fill('#444444')],
      downMarkers: 0,
    });
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('a bent link (waypoints) with a gradient', () => {
    // The gradient stops are placed by arc length along the drawn path, so
    // they come from the waypoints, not the straight A->Z line.
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    wm.scale = percentScale();
    wm.settings.link.gradientColor = true;
    bind(wm, 0, { query: 'traffic-60', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 }).waypoints = [
      { x: 240, y: 200 },
    ];
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    const stops = (id: string) =>
      Array.from(container.querySelectorAll(`[id$="-${id}"] stop`)).map((s) => [
        s.getAttribute('offset'),
        s.getAttribute('stop-color'),
      ]);
    // A straight link has two stops; the bend adds one where the path turns,
    // in the color part way between the two sides.
    const bent = [
      ['0%', 'rgb(51,51,51)'],
      ['17.032967032967033%', 'rgb(39,39,39)'],
      ['100%', 'rgb(17,17,17)'],
    ];
    expect(stops('grad-a-control-link-0')).toEqual(bent);
    expect(stops('grad-z-control-link-0')).toEqual(bent);
    expect(container.querySelector('[data-testid="link"] polyline')!.getAttribute('points')).toContain('240,200');
    expect(scaleFacts(container)).toEqual({
      links: [
        {
          strokes: ['url(#grad-a-control-link-0)', 'url(#grad-z-control-link-0)'],
          arrows: ['url(#grad-a-control-link-0)', 'url(#grad-z-control-link-0)'],
        },
      ],
      labels: ['60  b/s', '10  b/s'],
      legend: expect.objectContaining({ title: 'Traffic Load' }),
      dots: [],
      downMarkers: 0,
    });
    expect(panelSnapshot(container)).toMatchSnapshot();
  });
});

describe('render control: the hover tooltip border follows the side color (#469)', () => {
  test('percent mode', () => {
    const wm = twoLinkMap();
    wm.scale = percentScale();
    bind(wm, 0, { query: 'traffic-60', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 });
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(tooltipBorder(0, 0)).toBe('1px solid #333333');
    expect(tooltipBorder(0, 1)).toBe('1px solid #111111');
  });

  test('a signed map: a side with no reading has the plain link color', () => {
    const wm = signedMap();
    bind(wm, 0, { query: 'rx-green' }, { query: 'missing' });
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(tooltipBorder(0, 0)).toBe(`1px solid ${P.green}`);
    expect(tooltipBorder(0, 1)).toBe(`1px solid ${plainColor(wm)}`);
  });
});
