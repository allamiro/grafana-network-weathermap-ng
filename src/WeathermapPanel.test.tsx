import React from 'react';
import {
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { BackendSrv, config, locationService, setBackendSrv } from '@grafana/runtime';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { SimpleOptions, Weathermap } from 'types';
import { addViaToLink, handleVersionedStateUpdates } from 'utils';
import { getConnectedLinkData, getData, theme } from 'testData';
import { deepFreeze } from './test/deepFreeze';

const mPanelProps = {
  id: 1,
  data: {
    state: LoadingState.Done,
    series: [],
    timeRange: getDefaultRelativeTimeRange(),
  },
  timeRange: getDefaultRelativeTimeRange(),
  timeZone: getTimeZone(),
  options: {
    weathermap: null as unknown as SimpleOptions['weathermap'],
  },
  transparent: false,
  width: 600,
  height: 400,
  fieldConfig: {},
  renderCounter: 1,
  title: 'Test Panel Title',
  eventBus: {},
  onOptionsChange: (options: SimpleOptions) => {
    console.log('OPTION CHANGE CALLED');
  },
} as unknown as PanelProps<SimpleOptions>;

// Annoying wrapper to support movementX/Y in mouse events for testing
class MouseMoveEvent extends MouseEvent {
  readonly movementX = 0 as number;
  readonly movementY = 0 as number;
  constructor(init?: MouseEventInit) {
    super('mousemove', init);
    if (init?.movementX) {
      this.movementX = init.movementX ?? 0;
    }
    if (init?.movementY) {
      this.movementY = init.movementY ?? 0;
    }
  }
}

// Restore the editPanel location spy after every test — even if an assertion
// throws mid-test — so `editPanel=1` never leaks into subsequent tests. Scoped
// to this spy only so global scaffolding mocks (e.g. canvas measureText) stay
// intact.
let getSearchSpy: jest.SpyInstance | undefined;
afterEach(() => {
  getSearchSpy?.mockRestore();
  getSearchSpy = undefined;
});

test('Creating a weathermap', () => {
  let testProps = { ...mPanelProps };
  testProps.options.weathermap = handleVersionedStateUpdates(getData(theme), theme);
  testProps.onOptionsChange = (options: SimpleOptions) => {
    testProps.options = options;
  };

  // Render the panel
  const { container } = render(<WeathermapPanel {...testProps} />);

  // Check the SVG exists
  let wmRendered = container.querySelector('#nw-testing')!;
  expect(wmRendered).toHaveProperty('tagName', 'svg');

  // Check for each node
  testProps.options.weathermap.nodes.forEach((n) => {
    expect(screen.queryByText(n.label!)).not.toBeNull();
  });

  // Check that we have a link
  expect(screen.getAllByTestId('link')).toHaveLength(1);

  // Check that link hover works
  fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
  fireEvent.mouseLeave(screen.getByTestId('link').firstChild!);

  // Check link labels
  expect(screen.getAllByText('n/a')).toHaveLength(2);

  // Check we can drag the viewport
  const prevTranslation = container.querySelector('g')!.getAttribute('transform');
  fireEvent.mouseDown(container.querySelector('#nw-testing')!);
  const event: MouseEvent = new MouseMoveEvent({ movementX: 10, movementY: 10, buttons: 4, bubbles: true });
  fireEvent(container.querySelector('#nw-testing')!, event);
  fireEvent.mouseUp(container.querySelector('#nw-testing')!);
  const newTranslation = container.querySelector('g')!.getAttribute('transform');
  expect(prevTranslation).not.toEqual(newTranslation);

  // TODO: find a working way to check node dragging
});

test('wide frame: link sides bound to separate value fields both resolve (#260)', () => {
  // A single wide frame carries both directions as named value fields —
  // before #260 only the first one was bindable and the other showed n/a.
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.query = 'core-a out';
  weathermap.links[0].sides.Z.query = 'core-a in';
  testProps.options = { weathermap };
  testProps.data = {
    ...mPanelProps.data,
    series: [
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'Time', type: FieldType.time, values: [1000, 2000] },
          { name: 'core-a in', type: FieldType.number, values: [10, 20] },
          { name: 'core-a out', type: FieldType.number, values: [30, 40] },
        ],
      }),
    ],
  };
  testProps.onOptionsChange = (options: SimpleOptions) => {
    testProps.options = options;
  };

  render(<WeathermapPanel {...testProps} />);

  // Both link value labels resolve — nothing is left at n/a.
  expect(screen.queryAllByText('n/a')).toHaveLength(0);

  // The tooltip graph extracts each bound value field from the wide frame.
  fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
  fireEvent.mouseLeave(screen.getByTestId('link').firstChild!);
});

test('link hover survives a frame whose time column is a plain number field (#364)', () => {
  // Infinity's table parser (JSONata/UQL) returns epoch-ms time as a
  // number-typed field. Grafana's <TimeSeries> requires a time-typed x field
  // and crashed on hover ("Cannot read properties of undefined (reading
  // 'name')") when the tooltip frames carried none.
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.query = 'A_TX_D';
  weathermap.links[0].sides.Z.query = 'A_RX_D';
  testProps.options = { weathermap };
  testProps.data = {
    ...mPanelProps.data,
    series: [
      toDataFrame({
        refId: 'A',
        // Two rows: a number column is a time axis only when it holds two or
        // more epoch-ms timestamps in order (#707).
        fields: [
          { name: 'Time', type: FieldType.number, values: [1784835810000, 1784835820000] },
          { name: 'A_TX_D', type: FieldType.number, values: [29000000000, 31000000000] },
          { name: 'A_RX_D', type: FieldType.number, values: [76000000000, 74000000000] },
        ],
      }),
    ],
  };
  testProps.onOptionsChange = (options: SimpleOptions) => {
    testProps.options = options;
  };

  render(<WeathermapPanel {...testProps} />);

  // Hovering the link must render the tooltip — graph included: the retyped
  // epoch-ms field satisfies <TimeSeries>' time-field matcher, so uPlot mounts.
  fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
  expect(document.body.textContent).toContain('Usage -');
  expect(document.querySelector('[data-testid="tooltip-graph-outbound-key"]')).not.toBeNull();
  fireEvent.mouseLeave(screen.getByTestId('link').firstChild!);
});

test('link hover skips the tooltip graph when no time axis exists at all (#364)', () => {
  // A single-column table frame has no time axis to graph against: the text
  // tooltip must still open, and nothing may be passed to <TimeSeries>.
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.query = 'A_TX_D';
  testProps.options = { weathermap };
  testProps.data = {
    ...mPanelProps.data,
    series: [
      toDataFrame({
        refId: 'A',
        fields: [{ name: 'A_TX_D', type: FieldType.number, values: [29000000000] }],
      }),
    ],
  };
  testProps.onOptionsChange = (options: SimpleOptions) => {
    testProps.options = options;
  };

  render(<WeathermapPanel {...testProps} />);

  // The text tooltip opens, but no frame reaches <TimeSeries> — no uPlot canvas.
  fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
  expect(document.body.textContent).toContain('Usage -');
  expect(document.querySelector('[data-testid="tooltip-graph-outbound-key"]')).toBeNull();
  fireEvent.mouseLeave(screen.getByTestId('link').firstChild!);
});

test('link hover skips the tooltip graph when the first column is a string (#364)', () => {
  // A table frame led by a label column: getTimeField finds neither a
  // time-typed field nor a numeric first field, so the tooltip graph must be
  // skipped — before the fix the value field was graphed alone and crashed
  // Grafana's <TimeSeries> the same way.
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.query = 'A_TX_D';
  testProps.options = { weathermap };
  testProps.data = {
    ...mPanelProps.data,
    series: [
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'interface', type: FieldType.string, values: ['ge-0/0/1'] },
          { name: 'A_TX_D', type: FieldType.number, values: [29000000000] },
        ],
      }),
    ],
  };
  testProps.onOptionsChange = (options: SimpleOptions) => {
    testProps.options = options;
  };

  render(<WeathermapPanel {...testProps} />);

  // The text tooltip opens, but no frame reaches <TimeSeries> — no uPlot canvas.
  fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
  expect(document.body.textContent).toContain('Usage -');
  expect(document.querySelector('[data-testid="tooltip-graph-outbound-key"]')).toBeNull();
  fireEvent.mouseLeave(screen.getByTestId('link').firstChild!);
});

// #707: getTimeField's #364 fallback takes a number first column for the time
// axis only when it holds epoch-ms timestamps in order. A table led by an ID
// column, such as `SELECT ifIndex, in, out` or an SNMP table indexed by
// ifIndex, was graphed against interface 1, 2, 3, a few milliseconds into
// 1970. It has no time axis now: the text tooltip opens and the graph is
// skipped, as for a table led by a label. Timestamps sorted newest first are
// still graphed (Grafana's join sorts the frame by time, LinkTooltipGraph's
// tests check that). A single value has no history to graph, and cannot be
// told from a counter (#670).
describe('link hover graphs against a number first column only when it holds times (#707)', () => {
  const T = 1_784_835_810_000;
  const hoverGraphs = (first: number[]) => {
    let testProps = { ...mPanelProps };
    const weathermap = handleVersionedStateUpdates(getData(theme), theme);
    weathermap.links[0].sides.A.query = 'A_TX_D';
    weathermap.links[0].sides.Z.query = 'A_RX_D';
    testProps.options = { weathermap };
    testProps.data = {
      ...mPanelProps.data,
      series: [
        toDataFrame({
          refId: 'A',
          fields: [
            { name: 'first', type: FieldType.number, values: first },
            { name: 'A_TX_D', type: FieldType.number, values: first.map((_, i) => 29e9 + i * 1e9) },
            { name: 'A_RX_D', type: FieldType.number, values: first.map((_, i) => 76e9 - i * 1e9) },
          ],
        }),
      ],
    };
    testProps.onOptionsChange = (options: SimpleOptions) => {
      testProps.options = options;
    };

    render(<WeathermapPanel {...testProps} />);

    fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
    expect(document.body.textContent).toContain('Usage -');
    const graphed = document.querySelector('[data-testid="tooltip-graph-outbound-key"]') !== null;
    fireEvent.mouseLeave(screen.getByTestId('link').firstChild!);
    return graphed;
  };

  test.each<[string, number[], boolean]>([
    ['an ifIndex column', [1, 2, 3], false],
    ['a 32-bit ifIndex column', [1, 1_000_001, 2_147_483_647], false],
    ['a single epoch-ms value', [T], false],
    ['epoch ms oldest first', [T, T + 10_000, T + 20_000], true],
    ['epoch ms newest first', [T + 20_000, T + 10_000, T], true],
  ])('%s: graphed %p', (_, first, graphed) => {
    expect(hoverGraphs(first)).toBe(graphed);
  });
});

test('Port label offset slides the label along the link axis (#309)', () => {
  const build = (offset?: number) => {
    let testProps = { ...mPanelProps };
    const weathermap = handleVersionedStateUpdates(getData(theme), theme);
    weathermap.links[0].sides.A.portLabel = 'GE-0/0/1';
    if (offset !== undefined) {
      weathermap.links[0].sides.A.portLabelOffset = offset;
    }
    testProps.options = { weathermap };
    testProps.onOptionsChange = () => {};
    return testProps;
  };
  // The port label <text> sits inside a `translate(x,y) rotate(...)` group.
  const translateX = (): number => {
    const g = screen.getByText('GE-0/0/1').closest('g');
    const m = /translate\(\s*([-0-9.]+)/.exec(g?.getAttribute('transform') || '');
    return m ? parseFloat(m[1]) : NaN;
  };

  const view = render(<WeathermapPanel {...build()} />);
  const defaultX = translateX();
  view.unmount();

  // Unset offset behaves exactly like offset 0 — no change to old maps.
  render(<WeathermapPanel {...build(0)} />);
  expect(translateX()).toBeCloseTo(defaultX, 5);
  cleanup();

  // A non-zero offset moves the label along the link axis.
  render(<WeathermapPanel {...build(40)} />);
  expect(translateX()).not.toBeCloseTo(defaultX, 1);
});

test('Port label distance moves the label perpendicular to the link (#309)', () => {
  const build = (distance?: number) => {
    let testProps = { ...mPanelProps };
    const weathermap = handleVersionedStateUpdates(getData(theme), theme);
    weathermap.links[0].sides.A.portLabel = 'GE-0/0/1';
    if (distance !== undefined) {
      weathermap.links[0].sides.A.portLabelDistance = distance;
    }
    testProps.options = { weathermap };
    testProps.onOptionsChange = () => {};
    return testProps;
  };
  // The perpendicular distance changes the <text> y within its rotated group.
  const textY = (): number => parseFloat(screen.getByText('GE-0/0/1').getAttribute('y') || 'NaN');

  const view = render(<WeathermapPanel {...build()} />);
  const defaultY = textY();
  view.unmount();

  // Unset behaves exactly like 0.
  render(<WeathermapPanel {...build(0)} />);
  expect(textY()).toBeCloseTo(defaultY, 5);
  cleanup();

  // Positive distance pushes the A-side label further from the line (more negative y).
  render(<WeathermapPanel {...build(20)} />);
  expect(textY()).toBeCloseTo(defaultY - 20, 5);
});

// #370: tooltip extra metrics are signed readings (RSSI in dBm). Throughput
// on the link itself still clamps negatives to 0.
test('Renders negative tooltip extra metrics without clamping throughput', () => {
  const testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.query = 'rssi';
  weathermap.links[0].tooltipMetrics = [{ label: 'RSSI', queryA: 'rssi', queryZ: 'rssi-z', units: 'dbm' }];
  weathermap.nodes[0].tooltipMetrics = [{ label: 'RSSI', query: 'rssi', units: 'dbm' }];
  testProps.options = { weathermap };
  testProps.data = {
    state: LoadingState.Done,
    series: [
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'Time', values: [1, 2] },
          { name: 'Value', values: [-51, -53], config: { displayNameFromDS: 'rssi' } },
        ],
      }),
      toDataFrame({
        refId: 'B',
        fields: [
          { name: 'Time', values: [1, 2] },
          { name: 'Value', values: [-40, -42], config: { displayNameFromDS: 'rssi-z' } },
        ],
      }),
    ],
    timeRange: getDefaultRelativeTimeRange(),
  } as unknown as PanelProps<SimpleOptions>['data'];
  testProps.onOptionsChange = jest.fn();

  const { container } = render(<WeathermapPanel {...testProps} />);

  // Link throughput uses the clamped map: -53 must not paint on the link.
  expect(container.textContent).not.toContain('-53');
  expect(container.textContent).not.toContain('-51');

  fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
  const metricRow = screen.getByText(/RSSI/).textContent || '';
  expect(metricRow).toContain('-53');
  expect(metricRow).toContain('-42');
  expect(metricRow).not.toContain('0 dbm');
  fireEvent.mouseLeave(screen.getByTestId('link').firstChild!);

  const nodeGroup = screen.getByText(weathermap.nodes[0].label!).closest('g')!;
  fireEvent.mouseMove(nodeGroup);
  expect(screen.getByTestId('weathermap-node-tooltip').textContent).toContain('-53');
});

// #370: 0 is a real extra-metric reading (SINR at the boundary, a zero delta).
// A truthiness check would render it as n/a.
test.each([
  [-100, '-100'],
  [-67.5, '-67.5'],
  [-1, '-1'],
  [-0.01, '-0.01'],
  [0, '0'],
  [0.01, '0.01'],
  [1, '1'],
  [67.5, '67.5'],
  [100, '100'],
])('Renders finite tooltip extra metric %s', (sample, shown) => {
  const testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.nodes[0].tooltipMetrics = [{ label: 'Reading', query: 'signed', units: 'none' }];
  testProps.options = { weathermap };
  testProps.data = {
    state: LoadingState.Done,
    series: [
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'Time', values: [1] },
          { name: 'Value', values: [sample], config: { displayNameFromDS: 'signed' } },
        ],
      }),
    ],
    timeRange: getDefaultRelativeTimeRange(),
  } as unknown as PanelProps<SimpleOptions>['data'];
  testProps.onOptionsChange = jest.fn();

  render(<WeathermapPanel {...testProps} />);
  fireEvent.mouseMove(screen.getByText(weathermap.nodes[0].label!).closest('g')!);
  const text = screen.getByTestId('weathermap-node-tooltip').textContent || '';
  expect(text).toContain(shown);
  expect(text).not.toContain('n/a');
  cleanup();
});

test('Uses explicit per-side direction labels in the link tooltip when set', () => {
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.directionLabel = 'TX-UPLINK';
  weathermap.links[0].sides.Z.directionLabel = 'RX-DOWNLINK';
  // A custom tooltip metric row must use the same per-side labels, not the
  // generic Inbound/Outbound wording.
  weathermap.links[0].tooltipMetrics = [{ label: 'Errors', queryA: 'a-series', queryZ: 'z-series' }];
  testProps.options.weathermap = weathermap;
  testProps.onOptionsChange = (options: SimpleOptions) => {
    testProps.options = options;
  };

  render(<WeathermapPanel {...testProps} />);

  // Hover the link to open its tooltip.
  fireEvent.mouseMove(screen.getByTestId('link').firstChild!);

  // Both explicit labels replace the generic Inbound/Outbound wording.
  expect(screen.getAllByText(/TX-UPLINK/).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/RX-DOWNLINK/).length).toBeGreaterThan(0);
  // The custom metric row uses the direction labels and not "Inbound"/"Outbound".
  const metricRow = screen.getByText(/Errors/).textContent || '';
  expect(metricRow).toContain('TX-UPLINK');
  expect(metricRow).toContain('RX-DOWNLINK');
  expect(metricRow).not.toContain('Inbound');
  expect(metricRow).not.toContain('Outbound');

  fireEvent.mouseLeave(screen.getByTestId('link').firstChild!);
});

test('Renders a link with a custom arrow meeting point without breaking geometry', () => {
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].arrowMeetPercent = 90;
  // Fresh options object so we don't mutate the shared mock props.
  testProps.options = { weathermap };
  testProps.onOptionsChange = (options: SimpleOptions) => {
    testProps.options = options;
  };

  render(<WeathermapPanel {...testProps} />);

  const link = screen.getByTestId('link');
  expect(link).not.toBeNull();
  // A shifted meeting point must still produce finite coordinates
  // (no divide-by-zero / NaN in the arrow geometry).
  expect(link.innerHTML).not.toContain('NaN');
});

test('Draws the background image inside the canvas when Move With Map is enabled', () => {
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.settings.panel.backgroundImage = {
    url: 'https://example.com/bg.png',
    fit: 'contain',
    attachToCanvas: true,
  };
  testProps.options = { weathermap };
  testProps.onOptionsChange = (options: SimpleOptions) => {
    testProps.options = options;
  };

  const { container } = render(<WeathermapPanel {...testProps} />);

  const images = Array.from(container.querySelectorAll('image'));
  expect(images.some((im) => im.getAttribute('href') === 'https://example.com/bg.png')).toBe(true);
});

test('Keeps the background image static (no in-canvas image) when Move With Map is off', () => {
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.settings.panel.backgroundImage = {
    url: 'https://example.com/bg.png',
    fit: 'contain',
  };
  testProps.options = { weathermap };
  testProps.onOptionsChange = (options: SimpleOptions) => {
    testProps.options = options;
  };

  const { container } = render(<WeathermapPanel {...testProps} />);

  const images = Array.from(container.querySelectorAll('image'));
  expect(images.some((im) => im.getAttribute('href') === 'https://example.com/bg.png')).toBe(false);
});

test('Double-clicking a link in edit mode inserts a VIA', () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  let captured: SimpleOptions | null = null;
  let testProps = { ...mPanelProps };
  testProps.options = { weathermap: handleVersionedStateUpdates(getData(theme), theme) };
  testProps.onOptionsChange = (o: SimpleOptions) => {
    captured = o;
  };

  render(<WeathermapPanel {...testProps} />);
  fireEvent.doubleClick(screen.getByTestId('link'));

  expect(captured).not.toBeNull();
  expect(captured!.weathermap.nodes.length).toBe(3); // A, B, and the new VIA
  expect(captured!.weathermap.nodes.some((n) => n.isConnection)).toBe(true);
  expect(captured!.weathermap.links.length).toBe(2);
});

test('Right-clicking a VIA in edit mode removes it', () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  let captured: SimpleOptions | null = null;
  let testProps = { ...mPanelProps };
  testProps.options = { weathermap: handleVersionedStateUpdates(getConnectedLinkData(theme), theme) };
  testProps.onOptionsChange = (o: SimpleOptions) => {
    captured = o;
  };

  render(<WeathermapPanel {...testProps} />);
  // Connection nodes render their label in edit mode.
  const viaGroup = screen.getByText('C0').closest('g')!;
  fireEvent.contextMenu(viaGroup);

  expect(captured).not.toBeNull();
  expect(captured!.weathermap.nodes.some((n) => n.isConnection)).toBe(false);
  expect(captured!.weathermap.nodes.length).toBe(2);
  expect(captured!.weathermap.links.length).toBe(1);
});

// #636: the issue's repro. The segment from the VIA to Node B has its own
// Link Units; removing the VIA must leave Node B's reading formatted in them,
// exactly as the same link drawn without a VIA formats it.
test('Removing a VIA keeps the far side’s Link Units (#636)', () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  const series = [
    toDataFrame({
      refId: 'B',
      fields: [
        { name: 'Time', type: FieldType.time, values: [1000, 2000] },
        { name: 'Value', type: FieldType.number, values: [40, 42], config: { displayNameFromDS: 'b-temp' } },
      ],
    }),
  ];
  const props = (weathermap: SimpleOptions['weathermap']) =>
    ({ ...mPanelProps, data: { ...mPanelProps.data, series }, options: { weathermap } }) as PanelProps<SimpleOptions>;
  const labels = () => screen.getAllByTestId('link-value-label').map((g) => g.textContent);

  // The link as it would be with the units set on it directly.
  const plain = handleVersionedStateUpdates(getData(theme), theme);
  plain.links[0].units = 'celsius';
  plain.links[0].sides.Z.query = 'b-temp';
  render(<WeathermapPanel {...props(plain)} />);
  const want = labels()[1];
  expect(want).toMatch(/42.*°C/);
  cleanup();

  // A -> C0 -> B with no Link Units, then the C0 -> B segment set to °C.
  const wm = addViaToLink(handleVersionedStateUpdates(getData(theme), theme), plain.links[0].id, theme);
  const outgoing = wm.links.find((l) => l.nodes[0].label === 'C0')!;
  wm.links.forEach((l) => (l.units = undefined));
  outgoing.units = 'celsius';
  outgoing.sides.Z.query = 'b-temp';
  let captured: SimpleOptions | null = null;
  const { rerender } = render(
    <WeathermapPanel
      {...props(wm)}
      onOptionsChange={(o: SimpleOptions) => {
        captured = o;
      }}
    />
  );
  expect(labels()).toContain(want);

  fireEvent.contextMenu(screen.getByText('C0').closest('g')!);
  expect(captured!.weathermap.links).toHaveLength(1);
  rerender(<WeathermapPanel {...props(captured!.weathermap)} />);
  expect(labels()[1]).toBe(want);
});

test('Panning the viewport works with the Cmd key (macOS)', () => {
  let testProps = { ...mPanelProps };
  testProps.options = { weathermap: handleVersionedStateUpdates(getData(theme), theme) };
  testProps.onOptionsChange = (o: SimpleOptions) => {
    testProps.options = o;
  };

  const { container } = render(<WeathermapPanel {...testProps} />);
  const svg = container.querySelector('#nw-testing')!;
  const prev = container.querySelector('g')!.getAttribute('transform');

  // Cmd (metaKey) + drag should pan just like Ctrl/middle-mouse on other OSes.
  fireEvent.mouseDown(svg);
  fireEvent(svg, new MouseMoveEvent({ movementX: 10, movementY: 10, metaKey: true, bubbles: true }));
  fireEvent.mouseUp(svg);

  expect(container.querySelector('g')!.getAttribute('transform')).not.toEqual(prev);
});

test('Zoom responds to horizontal scroll (macOS Shift+scroll remap)', () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  let testProps = { ...mPanelProps };
  testProps.options = { weathermap: handleVersionedStateUpdates(getConnectedLinkData(theme), theme) };
  testProps.onOptionsChange = (o: SimpleOptions) => {
    testProps.options = o;
  };

  const { container } = render(<WeathermapPanel {...testProps} />);
  // macOS remaps Shift+scroll to the horizontal axis; only deltaX is set.
  fireEvent.wheel(container.querySelector('#nw-testing_')!, { deltaX: 1, deltaY: 0 });
  expect(testProps.options.weathermap.settings.panel.zoomScale).not.toEqual(0);
});

test('Shows the timeline slider when enabled', () => {
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.settings.link.timeline = { enabled: true };
  testProps.options = { weathermap };
  // A valid (ascending) time range so the slider bounds are well-formed.
  testProps.timeRange = {
    from: { valueOf: () => 1_000_000 },
    to: { valueOf: () => 2_000_000, toLocaleString: () => '2M' },
  } as unknown as PanelProps<SimpleOptions>['timeRange'];
  testProps.onOptionsChange = (o: SimpleOptions) => {
    testProps.options = o;
  };

  render(<WeathermapPanel {...testProps} />);
  const timeline = screen.getByTestId('weathermap-timeline');
  expect(timeline).not.toBeNull();
  // Starts in the live state.
  expect(timeline.textContent).toContain('Live');

  // The slider is driven by a small 0..500 position index, so its numeric box
  // never shows a raw 13-digit epoch timestamp that would be cut off (#277).
  const sliderInput = timeline.querySelector('input') as HTMLInputElement | null;
  expect(sliderInput).not.toBeNull();
  const shown = Number(sliderInput!.value);
  expect(Number.isNaN(shown)).toBe(false);
  expect(shown).toBeLessThanOrEqual(500);
  // Must not be the raw time-range value (2_000_000 in this mock).
  expect(shown).toBeLessThan(1_000_000);
});

test('Hides the timeline slider when disabled', () => {
  let testProps = { ...mPanelProps };
  testProps.options = { weathermap: handleVersionedStateUpdates(getData(theme), theme) };
  testProps.onOptionsChange = (o: SimpleOptions) => {
    testProps.options = o;
  };

  render(<WeathermapPanel {...testProps} />);
  expect(screen.queryByTestId('weathermap-timeline')).toBeNull();
});

test('Gradient color applies to link arrow tips (issue #283)', () => {
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.settings.link.gradientColor = true;
  testProps.options = { weathermap };
  testProps.onOptionsChange = (o: SimpleOptions) => {
    testProps.options = o;
  };

  const { container } = render(<WeathermapPanel {...testProps} />);
  const arrows = Array.from(container.querySelectorAll('polygon'));
  expect(arrows.length).toBeGreaterThan(0);
  // Arrow heads must be painted with the gradient, not a solid color, so the
  // gradient continues smoothly to the tips.
  expect(arrows.every((p) => /^url\(#.+-grad-[az]-/.test(p.getAttribute('fill') || ''))).toBe(true);
});

test('Arrow tips use a solid color when gradient is off', () => {
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.settings.link.gradientColor = false;
  testProps.options = { weathermap };
  testProps.onOptionsChange = (o: SimpleOptions) => {
    testProps.options = o;
  };

  const { container } = render(<WeathermapPanel {...testProps} />);
  const arrows = Array.from(container.querySelectorAll('polygon'));
  expect(arrows.length).toBeGreaterThan(0);
  expect(arrows.some((p) => (p.getAttribute('fill') || '').startsWith('url(#'))).toBe(false);
});

// DOCUMENT_POSITION_FOLLOWING = 4 (avoids colliding with the imported `Node` type).
const FOLLOWS = 4;

test('Nodes paint in creation order by default (#280)', () => {
  let testProps = { ...mPanelProps };
  testProps.options = { weathermap: handleVersionedStateUpdates(getData(theme), theme) };
  testProps.onOptionsChange = (o: SimpleOptions) => {
    testProps.options = o;
  };

  render(<WeathermapPanel {...testProps} />);
  const aGroup = screen.getByText('Node A').closest('g')!;
  const bGroup = screen.getByText('Node B').closest('g')!;
  // Node B (created second) renders after Node A, so it sits on top.
  expect(aGroup.compareDocumentPosition(bGroup) & FOLLOWS).toBeTruthy();
});

test('A higher z-index node paints on top (#280)', () => {
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  // Give the first node (Node A) a high z-index so it should render last.
  weathermap.nodes.find((n) => n.label === 'Node A')!.zIndex = 10;
  testProps.options = { weathermap };
  testProps.onOptionsChange = (o: SimpleOptions) => {
    testProps.options = o;
  };

  render(<WeathermapPanel {...testProps} />);
  const aGroup = screen.getByText('Node A').closest('g')!;
  const bGroup = screen.getByText('Node B').closest('g')!;
  // Now Node A must render AFTER Node B (i.e. B is followed by A) → A on top.
  expect(bGroup.compareDocumentPosition(aGroup) & FOLLOWS).toBeTruthy();
});

// Tests plays badly with new deps
// test('Editing a weathermap', () => {
//   let testProps = { ...mPanelProps };
//   let weathermap = handleVersionedStateUpdates(getData2(theme), theme);

//   testProps.options.weathermap = weathermap;

//   testProps.onOptionsChange = (options: SimpleOptions) => {
//     testProps.options = options;
//   };

//   // Render the panel
//   const { rerender } = render(<WeathermapPanel {...testProps} />);

//   // Check for each node
//   testProps.options.weathermap.nodes.forEach((n) => {
//     expect(screen.queryByText(n.label!)).not.toBeNull();
//   });

//   // Check that icons are rendered
//   console.log(weathermap.nodes[0])
//   weathermap.nodes[0].label = '';
//   console.log(weathermap.nodes[0])
//   let testProps2 = { ...mPanelProps };
//   testProps2.options.weathermap = weathermap;
//   rerender(<WeathermapPanel {...testProps2} />);
//   expect(screen.queryByText('Node A')).toBeNull();

//   testProps.options.weathermap.nodes[0].nodeIcon!.drawInside = true;
//   testProps.options.weathermap.nodes[0].nodeIcon!.size = { width: 100, height: 100 };
//   testProps.options.weathermap.nodes[0].nodeIcon!.src = '/icons/test';
//   rerender(<WeathermapPanel {...testProps} />);
//   expect(screen.queryByText('Node A')).toBeNull();

//   testProps.options.weathermap.nodes[0].label = 'Node A';
//   rerender(<WeathermapPanel {...testProps} />);
//   expect(screen.queryByText('Node A')).not.toBeNull();

//   // Check that we have two links
//   expect(screen.getAllByTestId('link')).toHaveLength(2);
// });

test('Connected links', () => {
  let testProps = { ...mPanelProps };
  testProps.options.weathermap = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
  testProps.onOptionsChange = (options: SimpleOptions) => {
    testProps.options = options;
  };

  // Render the panel
  render(<WeathermapPanel {...testProps} />);

  // Check for each node
  testProps.options.weathermap.nodes.forEach((n) => {
    if (n.isConnection) {
      expect(screen.queryByText(n.label!)).toBeNull();
    } else {
      expect(screen.queryByText(n.label!)).not.toBeNull();
    }
  });

  // Check that we have two links (one is a connection)
  expect(screen.getAllByTestId('link')).toHaveLength(2);
});

test('Shows an error notice when a query fails', () => {
  let testProps = { ...mPanelProps };
  testProps.options.weathermap = handleVersionedStateUpdates(getData(theme), theme);
  testProps.data = {
    state: LoadingState.Error,
    series: [],
    error: { message: 'boom' },
    timeRange: getDefaultRelativeTimeRange(),
  } as unknown as PanelProps<SimpleOptions>['data'];

  render(<WeathermapPanel {...testProps} />);

  const notice = screen.getByTestId('weathermap-data-notice');
  expect(notice.textContent).toContain('Query error');
  expect(notice.textContent).toContain('boom');
});

test('Shows a no-data notice when queries are configured but return nothing', () => {
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.query = 'A-series';
  testProps.options.weathermap = weathermap;
  testProps.data = {
    state: LoadingState.Done,
    series: [],
    timeRange: getDefaultRelativeTimeRange(),
  } as unknown as PanelProps<SimpleOptions>['data'];

  render(<WeathermapPanel {...testProps} />);

  const notice = screen.getByTestId('weathermap-data-notice');
  expect(notice.textContent).toContain('No data');
});

test('Shows no notice for a topology-only map with no queries', () => {
  let testProps = { ...mPanelProps };
  testProps.options.weathermap = handleVersionedStateUpdates(getData(theme), theme);
  testProps.data = {
    state: LoadingState.Done,
    series: [],
    timeRange: getDefaultRelativeTimeRange(),
  } as unknown as PanelProps<SimpleOptions>['data'];

  render(<WeathermapPanel {...testProps} />);

  expect(screen.queryByTestId('weathermap-data-notice')).toBeNull();
});

test('Shows a node tooltip with configured metrics on hover', () => {
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.nodes[0].tooltipMetrics = [{ label: 'Latency', query: 'latency-series', units: 's' }];
  testProps.options.weathermap = weathermap;
  testProps.onOptionsChange = (options: SimpleOptions) => {
    testProps.options = options;
  };

  render(<WeathermapPanel {...testProps} />);

  // No tooltip until we hover.
  expect(screen.queryByTestId('weathermap-node-tooltip')).toBeNull();

  // Hover the node that has metrics configured.
  const nodeGroup = screen.getByText(weathermap.nodes[0].label!).closest('g')!;
  fireEvent.mouseMove(nodeGroup);

  const tooltip = screen.getByTestId('weathermap-node-tooltip');
  expect(tooltip.textContent).toContain('Latency');
  // With no matching series the value resolves to n/a rather than crashing.
  expect(tooltip.textContent).toContain('n/a');

  // Leaving the node hides the tooltip again.
  fireEvent.mouseLeave(nodeGroup);
  expect(screen.queryByTestId('weathermap-node-tooltip')).toBeNull();
});

test('Shows no node tooltip when the node has no configured metrics', () => {
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  testProps.options.weathermap = weathermap;
  testProps.onOptionsChange = (options: SimpleOptions) => {
    testProps.options = options;
  };

  render(<WeathermapPanel {...testProps} />);

  const nodeGroup = screen.getByText(weathermap.nodes[0].label!).closest('g')!;
  fireEvent.mouseMove(nodeGroup);

  expect(screen.queryByTestId('weathermap-node-tooltip')).toBeNull();
});

test('Check edit mode display', () => {
  let testProps = { ...mPanelProps };
  testProps.options.weathermap = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
  testProps.onOptionsChange = (options: SimpleOptions) => {
    testProps.options = options;
  };

  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));

  // Render the panel
  const { container, rerender } = render(<WeathermapPanel {...testProps} />);

  // Check for each node
  testProps.options.weathermap.nodes.forEach((n) => {
    expect(screen.queryByText(n.label!)).not.toBeNull();
  });

  // Check we can zoom the viewport (only possible in edit mode)
  fireEvent.wheel(container.querySelector('#nw-testing_')!, { deltaY: 1 });
  expect(testProps.options.weathermap.settings.panel.zoomScale).not.toEqual(0);

  // Re-render with updated options so the component sees the new zoomScale
  rerender(<WeathermapPanel {...testProps} />);
  fireEvent.wheel(container.querySelector('#nw-testing_')!, { deltaY: -1 });
  expect(testProps.options.weathermap.settings.panel.zoomScale).toEqual(0);

  getSearchSpy.mockReturnValue(new URLSearchParams(''));
  rerender(<WeathermapPanel {...testProps} />);
  fireEvent.wheel(container.querySelector('#nw-testing')!, { deltaY: -1 });
  expect(testProps.options.weathermap.settings.panel.zoomScale).toEqual(0);
});

describe('renders empty or missing weathermap without throwing (#198)', () => {
  const renderWith = (weathermap: unknown) => {
    const props = {
      ...mPanelProps,
      options: { weathermap: weathermap as SimpleOptions['weathermap'] },
      onOptionsChange: jest.fn(),
    };
    return render(<WeathermapPanel {...props} />);
  };

  test('missing weathermap renders the empty state', () => {
    const { container } = renderWith(undefined);
    expect(container).toBeInTheDocument();
    expect(screen.queryAllByTestId('link')).toHaveLength(0);
  });

  test('weathermap with missing nodes array renders', () => {
    const wm = handleVersionedStateUpdates(getData(theme), theme) as unknown as Record<string, unknown>;
    delete wm.nodes;
    wm.links = [];
    const { container } = renderWith(wm);
    expect(container).toBeInTheDocument();
  });

  test('weathermap with missing links array renders its nodes', () => {
    const wm = handleVersionedStateUpdates(getData(theme), theme) as unknown as Record<string, unknown>;
    delete wm.links;
    const { container } = renderWith(wm);
    expect(container.querySelector('#nw-testing')).toBeInTheDocument();
  });

  test('partially initialized unversioned weathermap is migrated for render', () => {
    // Only an id and one empty array: no version, no settings, no nodes.
    const { container } = renderWith({ id: 'partial', links: [] });
    expect(container).toBeInTheDocument();
  });

  // #224: a CURRENT-version map with missing nested settings must also repair
  // through migration instead of crashing on direct dereferences.
  test.each(['panel', 'tooltip', 'scale', 'link'])('current-version weathermap missing settings.%s renders', (key) => {
    const wm = handleVersionedStateUpdates(getData(theme), theme) as unknown as {
      settings: Record<string, unknown>;
    };
    delete wm.settings[key];
    const { container } = renderWith(wm);
    expect(container.querySelector('#nw-testing')).toBeInTheDocument();
  });
});

// #199: the panel must not call onOptionsChange during the render phase and
// must not mutate the saved options object; migrated options are persisted
// from an effect after commit, in the panel editor (#575).
describe('migration persistence is a commit-phase effect (#199)', () => {
  beforeEach(() => {
    getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  });

  test('old-version options persist migrated weathermap without mutating input', () => {
    const legacy = JSON.parse(JSON.stringify(getData(theme)));
    delete legacy.version;
    const snapshot = JSON.parse(JSON.stringify(legacy));
    const onOptionsChange = jest.fn();

    render(<WeathermapPanel {...{ ...mPanelProps, options: { weathermap: legacy }, onOptionsChange }} />);

    expect(legacy).toEqual(snapshot);
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    const persisted = onOptionsChange.mock.calls[0][0].weathermap;
    expect(persisted.version).toBeDefined();
    expect(persisted).not.toBe(legacy);
  });

  test('current-version options trigger no option writes', () => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    const onOptionsChange = jest.fn();

    render(<WeathermapPanel {...{ ...mPanelProps, options: { weathermap: wm }, onOptionsChange }} />);

    expect(onOptionsChange).not.toHaveBeenCalled();
  });
});

// #201: timeline and state synchronization.
describe('timeline and state synchronization (#201)', () => {
  const timelineProps = () => {
    const testProps = { ...mPanelProps };
    const weathermap = handleVersionedStateUpdates(getData(theme), theme);
    weathermap.settings.link.timeline = { enabled: true };
    weathermap.links[0].sides.A.query = 'link-series';
    weathermap.nodes[0].statusQuery = 'status-series';
    testProps.options = { weathermap };
    testProps.timeRange = {
      from: { valueOf: () => 1_000_000 },
      to: { valueOf: () => 2_000_000, toLocaleString: () => '2M' },
    } as unknown as PanelProps<SimpleOptions>['timeRange'];
    testProps.data = {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          refId: 'A',
          fields: [
            { name: 'Time', values: [1_200_000, 2_000_000] },
            { name: 'Value', values: [42, 87], config: { displayNameFromDS: 'link-series' } },
          ],
        }),
        toDataFrame({
          refId: 'B',
          fields: [
            { name: 'Time', values: [1_200_000, 2_000_000] },
            { name: 'Value', values: [1, 0], config: { displayNameFromDS: 'status-series' } },
          ],
        }),
      ],
      timeRange: getDefaultRelativeTimeRange(),
    } as unknown as PanelProps<SimpleOptions>['data'];
    testProps.onOptionsChange = jest.fn();
    return testProps;
  };

  const scrubBack = () => {
    // One ArrowLeft moves the slider one step below the live position, which
    // lands between the two samples: step-hold resolves to the first sample.
    const handle = screen.getByRole('slider');
    fireEvent.keyDown(handle, { key: 'ArrowLeft', keyCode: 37 });
  };

  test('timeline scrub updates link label value', () => {
    const { container } = render(<WeathermapPanel {...timelineProps()} />);

    // Live: the A-side label shows the most recent sample (87).
    expect(container.textContent).toContain('87');
    expect(container.textContent).not.toContain('42');

    scrubBack();

    // Scrubbed: the label replays the historical sample (42).
    expect(container.textContent).toContain('42');
  });

  test('timeline scrub replays node status', () => {
    const props = timelineProps();
    const statusDown = props.options.weathermap.nodes[0].colors.statusDown;
    render(<WeathermapPanel {...props} />);

    const nodeRect = () =>
      screen.getByText(props.options.weathermap.nodes[0].label!).closest('g')!.querySelector('rect')!;

    // Live: the last status sample is 0 -> node is down.
    expect(nodeRect().getAttribute('stroke')).toBe(statusDown);

    scrubBack();

    // Scrubbed into history: the status sample there is 1 -> node was up.
    expect(nodeRect().getAttribute('stroke')).not.toBe(statusDown);
  });

  test('pan offset resyncs from changed options', () => {
    const testProps = { ...mPanelProps };
    const weathermap = handleVersionedStateUpdates(getData(theme), theme);
    testProps.options = { weathermap };
    testProps.onOptionsChange = jest.fn();

    const { container, rerender } = render(<WeathermapPanel {...testProps} />);
    const before = container.querySelector('g')!.getAttribute('transform');

    // An external change to the saved offset (dashboard reload, other session).
    const changed = JSON.parse(JSON.stringify(weathermap));
    changed.settings.panel.offset = { x: 120, y: 80 };
    rerender(<WeathermapPanel {...{ ...testProps, options: { weathermap: changed } }} />);

    const after = container.querySelector('g')!.getAttribute('transform');
    expect(after).not.toEqual(before);
    expect(after).toContain('120');
    expect(after).toContain('80');
  });

  test('VIA chain labels and hover tooltip resolve chain data without mutation side effects', () => {
    const testProps = { ...mPanelProps };
    const weathermap = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    // Segment 1 (A -> C0) carries the chain's A-side data; segment 2
    // (C0 -> B) carries the chain's Z-side data.
    weathermap.links[0].sides.A.query = 'a1-series';
    weathermap.links[1].sides.Z.query = 'z2-series';
    testProps.options = { weathermap };
    const mkFrame = (name: string, v: number) =>
      toDataFrame({
        fields: [
          { name: 'Time', values: [1, 2] },
          { name: 'Value', values: [v, v], config: { displayNameFromDS: name } },
        ],
      });
    testProps.data = {
      state: LoadingState.Done,
      series: [mkFrame('a1-series', 331), mkFrame('z2-series', 222)],
      timeRange: getDefaultRelativeTimeRange(),
    } as unknown as PanelProps<SimpleOptions>['data'];
    testProps.onOptionsChange = jest.fn();

    const { container } = render(<WeathermapPanel {...testProps} />);

    // The A-side value propagates through the connection: both the origin
    // segment and the segment leaving the connection label with 331.
    const count331 = (container.textContent!.match(/331/g) || []).length;
    expect(count331).toBe(2);
    const renderedBefore = container.textContent;
    const optionsBefore = JSON.stringify(testProps.options.weathermap.links);

    // Hover segment 1: its target is the connection, so the tooltip resolves
    // the forward chain (segment 2's Z data) on the fly.
    const segment1 = screen.getAllByTestId('link')[0];
    fireEvent.mouseMove(segment1.firstChild!);
    const tooltip = Array.from(document.querySelectorAll('div')).map((el) => el.textContent || '');
    expect(tooltip.some((t) => t.includes('222'))).toBe(true);
    fireEvent.mouseLeave(segment1.firstChild!);

    // Hovering resolved chain data into the tooltip only: the rendered map
    // and the saved options are byte-identical afterwards.
    expect(container.textContent).toBe(renderedBefore);
    expect(JSON.stringify(testProps.options.weathermap.links)).toBe(optionsBefore);
  });

  test('port label on a VIA link renders once, not on every segment', () => {
    // withSideData copies the origin A-side (incl. portLabel) onto every
    // downstream VIA segment so value/color propagate — but the port label
    // must render only at the real node endpoint, never at a VIA bend.
    const testProps = { ...mPanelProps };
    const weathermap = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    weathermap.links[0].sides.A.portLabel = 'GE-9/9/9';
    testProps.options = { weathermap };
    testProps.onOptionsChange = () => {};

    render(<WeathermapPanel {...testProps} />);

    // Exactly one label, despite the A-side (with its portLabel) being copied
    // onto the C0 -> B segment for data propagation.
    expect(screen.getAllByText('GE-9/9/9')).toHaveLength(1);
  });

  test('multi-VIA chains show the origin data on every downstream segment', () => {
    // A -> C1 -> C2 -> B: three segments through two consecutive connection
    // nodes. Every segment's A-side label must resolve back to the origin
    // link's series, regardless of segment order in the links array.
    const testProps = { ...mPanelProps };
    const weathermap = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    const c2 = JSON.parse(JSON.stringify(weathermap.nodes[2]));
    c2.id = 'conn-2';
    c2.label = 'C1';
    c2.position = [350, 350];
    weathermap.nodes.push(c2);
    const seg3 = JSON.parse(JSON.stringify(weathermap.links[1]));
    // Rewire: seg2 now ends at C2; seg3 runs C2 -> B.
    weathermap.links[1].nodes[1] = c2;
    seg3.id = 'seg-3';
    seg3.nodes[0] = c2;
    weathermap.links.push(seg3);
    weathermap.links[0].sides.A.query = 'origin-series';
    testProps.options = { weathermap };
    testProps.data = {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', values: [1, 2] },
            { name: 'Value', values: [777, 777], config: { displayNameFromDS: 'origin-series' } },
          ],
        }),
      ],
      timeRange: getDefaultRelativeTimeRange(),
    } as unknown as PanelProps<SimpleOptions>['data'];
    testProps.onOptionsChange = jest.fn();

    const { container } = render(<WeathermapPanel {...testProps} />);

    // Three segments, each labeling its A side with the origin value.
    expect(screen.getAllByTestId('link')).toHaveLength(3);
    expect((container.textContent!.match(/777/g) || []).length).toBe(3);
  });

  test('scrubbed node status resolves raw negative values like live mode', () => {
    const props = timelineProps();
    const node = props.options.weathermap.nodes[0];
    // Two thresholds: raw -3 must match the -5 mapping (RED). A clamped
    // value of 0 would wrongly match the 0 mapping (GREEN) instead.
    node.statusValueMappings = [
      { value: -5, color: '#aa0000' },
      { value: 0, color: '#00aa00' },
    ];
    props.data.series[1] = toDataFrame({
      refId: 'B',
      fields: [
        { name: 'Time', values: [1_200_000, 2_000_000] },
        { name: 'Value', values: [-3, 7], config: { displayNameFromDS: 'status-series' } },
      ],
    });
    render(<WeathermapPanel {...props} />);

    const nodeRect = () => screen.getByText(node.label!).closest('g')!.querySelector('rect')!;

    // Live: last sample is 7 -> highest threshold <= 7 is 0 -> green.
    expect(nodeRect().getAttribute('stroke')).toBe('#00aa00');

    scrubBack();

    // Scrubbed to the -3 sample: threshold -5 applies -> red, not the
    // clamped-to-zero green.
    expect(nodeRect().getAttribute('stroke')).toBe('#aa0000');
  });
});

// #204: with two frames sharing a display name, the resolved link value must
// come from the FIRST frame — matching the dropdown's de-duplication — not
// from whichever duplicate happens to arrive last in data.series.
test('duplicate display names resolve deterministically to the first frame (#204)', () => {
  const testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.query = 'dup-series';
  testProps.options = { weathermap };
  const mkFrame = (refId: string, v: number) =>
    toDataFrame({
      refId,
      fields: [
        { name: 'Time', values: [1, 2] },
        { name: 'Value', values: [v, v], config: { displayNameFromDS: 'dup-series' } },
      ],
    });
  testProps.data = {
    state: LoadingState.Done,
    series: [mkFrame('A', 53), mkFrame('B', 97)],
    timeRange: getDefaultRelativeTimeRange(),
  } as unknown as PanelProps<SimpleOptions>['data'];
  testProps.onOptionsChange = jest.fn();

  const { container } = render(<WeathermapPanel {...testProps} />);

  // Only the map's own text: the corner timestamp below it renders this
  // fixture's time range end (epoch 0) as "Thu Jan 01 1970 ...", which
  // contains "97" too.
  const map = container.querySelector('svg')!;
  expect(map.textContent).toContain('53');
  expect(map.textContent).not.toContain('97');
});

// #225: interaction persistence must not mutate the rendered options object.
// Deep-freeze makes any in-place write throw, and the persisted payload must
// be a new object carrying the change.
test('pan persistence delivers a new object without mutating options (#225)', () => {
  // Pan is saved in edit mode only; view mode keeps it local.
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  deepFreeze(weathermap);
  const spy = jest.fn();
  const testProps = { ...mPanelProps, options: { weathermap }, onOptionsChange: spy };

  const { container } = render(<WeathermapPanel {...testProps} />);
  fireEvent.mouseDown(container.querySelector('#nw-testing_')!);
  fireEvent(
    container.querySelector('#nw-testing_')!,
    new MouseMoveEvent({ movementX: 25, movementY: 10, buttons: 4, bubbles: true })
  );
  fireEvent.mouseUp(container.querySelector('#nw-testing_')!);

  expect(spy).toHaveBeenCalled();
  const persisted = spy.mock.calls[spy.mock.calls.length - 1][0].weathermap;
  expect(persisted).not.toBe(weathermap);
  expect(persisted.settings.panel.offset).not.toEqual({ x: 0, y: 0 });
  // The frozen original is untouched.
  expect(weathermap.settings.panel.offset).toEqual({ x: 0, y: 0 });
});

// #238: VIA insert/remove must not mutate the rendered options — the helpers
// mutate their argument by design, so the panel must hand them a clone.
// Deep-freezing makes any residual in-place write throw.
test('VIA insert and remove leave the rendered options untouched (#238)', () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  deepFreeze(weathermap);
  const spy = jest.fn();
  render(<WeathermapPanel {...{ ...mPanelProps, options: { weathermap }, onOptionsChange: spy }} />);

  // Insert a VIA by double-clicking the link.
  fireEvent.doubleClick(screen.getByTestId('link'));

  expect(spy).toHaveBeenCalled();
  const inserted = spy.mock.calls[spy.mock.calls.length - 1][0].weathermap;
  expect(inserted).not.toBe(weathermap);
  expect(inserted.nodes.filter((n: { isConnection?: boolean }) => n.isConnection)).toHaveLength(1);
  // The frozen original never gained the connection node.
  expect(weathermap.nodes.some((n) => n.isConnection)).toBe(false);
});

test('VIA remove leaves the rendered options untouched (#238)', () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  // Start from a map that already has a VIA (connection node between two links).
  const weathermap = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
  const viaCount = weathermap.nodes.filter((n) => n.isConnection).length;
  expect(viaCount).toBe(1);
  deepFreeze(weathermap);
  const spy = jest.fn();
  const { container } = render(
    <WeathermapPanel {...{ ...mPanelProps, options: { weathermap }, onOptionsChange: spy }} />
  );

  // Right-click the connection node to remove the VIA. Connection nodes render
  // as small transparent rects; find its group via the drawn node transform.
  const connection = container.querySelector('g[cursor="move"] rect[fill="transparent"]')!.closest('g')!;
  fireEvent.contextMenu(connection);

  expect(spy).toHaveBeenCalled();
  const removed = spy.mock.calls[spy.mock.calls.length - 1][0].weathermap;
  expect(removed).not.toBe(weathermap);
  expect(removed.nodes.filter((n: { isConnection?: boolean }) => n.isConnection)).toHaveLength(0);
  expect(removed.links).toHaveLength(1);
  // The frozen original still holds its VIA — nothing was written in place.
  expect(weathermap.nodes.filter((n) => n.isConnection)).toHaveLength(1);
  expect(weathermap.links).toHaveLength(2);
});

test('a node with padding far above the old 50 cap renders correctly (#279)', () => {
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.nodes[0].padding = { horizontal: 200, vertical: 200 };
  testProps.options = { weathermap };
  testProps.onOptionsChange = () => {};

  const { container } = render(<WeathermapPanel {...testProps} />);

  // Every node and the link still render; the enlarged node's rect grew to
  // cover its padding, and no SVG geometry became NaN.
  weathermap.nodes.forEach((n) => expect(screen.queryByText(n.label!)).not.toBeNull());
  expect(screen.getAllByTestId('link')).toHaveLength(1);
  const rects = Array.from(container.querySelectorAll('rect'));
  const widths = rects.map((r) => parseFloat(r.getAttribute('width') || '0'));
  expect(Math.max(...widths)).toBeGreaterThan(400);
  const svgNums = (container.querySelector('svg')!.innerHTML.match(/NaN/g) || []).length;
  expect(svgNums).toBe(0);
});

// Traffic-flow animation (#264/#273): opt-in at every level, dots derived
// from the already-resolved link values.
const animationSetup = (
  animation?: {
    enabled: boolean;
    respectReducedMotion?: boolean;
    maxAnimatedLinks?: number;
    pauseInEditMode?: boolean;
  },
  linkOverride?: 'inherit' | 'enabled' | 'disabled'
) => {
  let testProps = { ...mPanelProps };
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.query = 'anim a';
  weathermap.links[0].sides.A.bandwidth = 100;
  weathermap.links[0].sides.Z.query = 'anim z';
  weathermap.links[0].sides.Z.bandwidth = 100;
  if (animation) {
    weathermap.settings.animation = animation;
  }
  if (linkOverride) {
    weathermap.links[0].animation = linkOverride;
  }
  testProps.options = { weathermap };
  testProps.data = {
    ...mPanelProps.data,
    series: [
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'Time', values: [1000, 2000] },
          { name: 'Value', values: [50, 50], config: { displayNameFromDS: 'anim a' } },
        ],
      }),
    ],
  };
  testProps.onOptionsChange = () => {};
  return testProps;
};

// The viewer's reduced-motion setting always wins. A map saved with Respect
// Reduced Motion off used to keep moving for a viewer who had asked their
// system for less motion; the saved option is kept but no longer read.
describe('legacy animations respect reduced motion', () => {
  const originalMatchMedia = window.matchMedia;
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  test.each([
    ['blink', true, undefined, false],
    ['flow', true, undefined, false],
    ['blink', true, true, false],
    ['flow', true, true, false],
    ['blink', true, false, false],
    ['flow', true, false, false],
    ['blink', false, false, true],
    ['flow', false, false, true],
    ['blink', false, undefined, true],
    ['flow', false, undefined, true],
  ] as const)('%s: reduced motion %s, respect %s, animated %s', (kind, matches, respectReducedMotion, animated) => {
    window.matchMedia = jest.fn().mockReturnValue({ matches });
    // Legacy animation has its own switch; the particle master switch stays off.
    const testProps = animationSetup({ enabled: false, respectReducedMotion });
    const wm = testProps.options.weathermap;
    if (kind === 'blink') {
      wm.links[0].statusQuery = 'missing status';
      wm.links[0].statusBlink = true;
    } else {
      wm.settings.link.flowAnimation = { enabled: true, speed: 2 };
    }
    render(<WeathermapPanel {...testProps} />);

    const lines = screen.getByTestId('link').querySelectorAll('polyline');
    expect(lines).toHaveLength(2);
    lines.forEach((line) => {
      expect(Boolean(line.style.animation)).toBe(animated);
      if (kind === 'blink') {
        // Motion preferences never remove the static down indication.
        expect(line.getAttribute('stroke-dasharray')).toBe('8 4');
      }
    });
    expect(screen.queryAllByTestId('link-anim-dot')).toHaveLength(0);
  });
});

describe("traffic dots follow the viewer's reduced-motion setting, whatever the map saved", () => {
  const originalMatchMedia = window.matchMedia;
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  test.each([
    // [OS asks for reduced motion, saved respectReducedMotion, dots]
    [true, undefined, 0],
    [true, true, 0],
    [true, false, 0],
    [false, undefined, 5],
    [false, false, 5],
  ] as const)('reduced motion %s, saved respect %s: %s dots', (matches, respectReducedMotion, dots) => {
    window.matchMedia = jest.fn().mockReturnValue({ matches });
    render(<WeathermapPanel {...animationSetup({ enabled: true, respectReducedMotion })} />);
    expect(screen.queryAllByTestId('link-anim-dot')).toHaveLength(dots);
  });
});

test('animation is fully off by default (#264)', () => {
  render(<WeathermapPanel {...animationSetup()} />);
  expect(screen.queryAllByTestId('link-anim-dot')).toHaveLength(0);
});

test('enabling animation renders utilization-scaled dots for resolved sides only (#273)', () => {
  render(<WeathermapPanel {...animationSetup({ enabled: true })} />);
  // A side: 50 of 100 -> utilization 0.5 -> 1 + round(0.5 * 7) = 5 dots.
  // Z side: no series resolves -> no dots at all.
  expect(screen.getAllByTestId('link-anim-dot')).toHaveLength(5);
});

test('per-link disabled wins over the panel switch (#273)', () => {
  render(<WeathermapPanel {...animationSetup({ enabled: true }, 'disabled')} />);
  expect(screen.queryAllByTestId('link-anim-dot')).toHaveLength(0);
});

test('per-link enabled animates even when the panel switch is off (#273)', () => {
  render(<WeathermapPanel {...animationSetup(undefined, 'enabled')} />);
  expect(screen.getAllByTestId('link-anim-dot')).toHaveLength(5);
});

test('edit mode pauses animation by default (#264)', () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  render(<WeathermapPanel {...animationSetup({ enabled: true })} />);
  expect(screen.queryAllByTestId('link-anim-dot')).toHaveLength(0);
});

test('max animated links cap of zero disables all dots (#264)', () => {
  render(<WeathermapPanel {...animationSetup({ enabled: true, maxAnimatedLinks: 0 })} />);
  expect(screen.queryAllByTestId('link-anim-dot')).toHaveLength(0);
});

test('a down link shows static ✕ markers instead of dots when animation is on (#273)', () => {
  const testProps = animationSetup({ enabled: true });
  const weathermap = testProps.options.weathermap;
  weathermap.links[0].statusQuery = 'link status';
  (testProps.data.series as unknown[]).push(
    toDataFrame({
      refId: 'B',
      fields: [
        { name: 'Time', values: [1000, 2000] },
        { name: 'Value', values: [1, 0], config: { displayNameFromDS: 'link status' } },
      ],
    })
  );

  render(<WeathermapPanel {...testProps} />);

  // No moving dots on a down link — three static markers instead.
  expect(screen.queryAllByTestId('link-anim-dot')).toHaveLength(0);
  const markers = screen.getAllByTestId('link-down-marker');
  expect(markers).toHaveLength(3);
  // Static means static: no animateMotion inside the markers.
  markers.forEach((m) => expect(m.querySelector('animateMotion')).toBeNull());
});

test('down markers are static and also appear without animation', () => {
  const testProps = animationSetup(); // no animation block at all
  const weathermap = testProps.options.weathermap;
  weathermap.links[0].statusQuery = 'link status';
  (testProps.data.series as unknown[]).push(
    toDataFrame({
      refId: 'B',
      fields: [
        { name: 'Time', values: [1000, 2000] },
        { name: 'Value', values: [1, 0], config: { displayNameFromDS: 'link status' } },
      ],
    })
  );

  render(<WeathermapPanel {...testProps} />);
  // The down state no longer depends on animation: the same three static
  // markers, and no moving dots.
  expect(screen.getAllByTestId('link-down-marker')).toHaveLength(3);
  expect(screen.queryAllByTestId('link-anim-dot')).toHaveLength(0);
});

test('animation legend renders only while animation is active (#273)', () => {
  // No animation at all: no legend.
  const off = render(<WeathermapPanel {...animationSetup()} />);
  expect(off.queryByTestId('animation-legend')).toBeNull();
  off.unmount();

  // Panel switch on: legend appears.
  const on = render(<WeathermapPanel {...animationSetup({ enabled: true })} />);
  expect(on.getByTestId('animation-legend')).not.toBeNull();
  on.unmount();

  // Only a per-link override enabled: legend still appears.
  const perLink = render(<WeathermapPanel {...animationSetup(undefined, 'enabled')} />);
  expect(perLink.getByTestId('animation-legend')).not.toBeNull();
});

test('animation legend can be hidden via showLegend (#273)', () => {
  const props = animationSetup({ enabled: true });
  props.options.weathermap.settings.animation!.showLegend = false;
  render(<WeathermapPanel {...props} />);
  expect(screen.queryByTestId('animation-legend')).toBeNull();
  // The animation itself still runs.
  expect(screen.getAllByTestId('link-anim-dot').length).toBeGreaterThan(0);
});

test('a down link labels both sides DOWN instead of stale throughput (#273)', () => {
  const testProps = animationSetup({ enabled: true });
  const weathermap = testProps.options.weathermap;
  weathermap.links[0].statusQuery = 'link status';
  (testProps.data.series as unknown[]).push(
    toDataFrame({
      refId: 'B',
      fields: [
        { name: 'Time', values: [1000, 2000] },
        { name: 'Value', values: [1, 0], config: { displayNameFromDS: 'link status' } },
      ],
    })
  );

  render(<WeathermapPanel {...testProps} />);

  // Utilization is meaningless on a broken link: both side labels say DOWN
  // even though the A-side series still reports 50.
  expect(screen.getAllByText('DOWN')).toHaveLength(2);
});

test('a down link WITHOUT animation is also labelled DOWN', () => {
  // The DOWN relabel used to be part of the opt-in animation treatment
  // (#273), so a map with animation off showed a dashed down-color line with
  // the last stale throughput on it. A status query that reports down now
  // reads DOWN with or without animation.
  const testProps = animationSetup(); // no animation anywhere
  const weathermap = testProps.options.weathermap;
  weathermap.links[0].statusQuery = 'link status';
  (testProps.data.series as unknown[]).push(
    toDataFrame({
      refId: 'B',
      fields: [
        { name: 'Time', values: [1000, 2000] },
        { name: 'Value', values: [1, 0], config: { displayNameFromDS: 'link status' } },
      ],
    })
  );

  render(<WeathermapPanel {...testProps} />);

  expect(screen.getAllByText('DOWN')).toHaveLength(2);
  expect(screen.queryAllByText(/50 b\/s/)).toHaveLength(0);
});

test('per-link disabled still labels a down link DOWN when the panel switch is on', () => {
  // The per-link 'disabled' override turns off this link's animation only;
  // its down state is static and stays.
  const testProps = animationSetup({ enabled: true }, 'disabled');
  const weathermap = testProps.options.weathermap;
  weathermap.links[0].statusQuery = 'link status';
  (testProps.data.series as unknown[]).push(
    toDataFrame({
      refId: 'B',
      fields: [
        { name: 'Time', values: [1000, 2000] },
        { name: 'Value', values: [1, 0], config: { displayNameFromDS: 'link status' } },
      ],
    })
  );

  render(<WeathermapPanel {...testProps} />);

  expect(screen.getAllByText('DOWN')).toHaveLength(2);
  expect(screen.getAllByTestId('link-down-marker')).toHaveLength(3);
  expect(screen.queryAllByTestId('link-anim-dot')).toHaveLength(0);
});

test('hovering a down link still shows the real data in the tooltip (#273)', () => {
  // The map label says DOWN (utilization is meaningless on a broken link),
  // but the hover tooltip deliberately keeps the bound series' raw values
  // and graph so operators can see the traffic history and the moment of
  // collapse during an outage.
  const testProps = animationSetup({ enabled: true });
  const weathermap = testProps.options.weathermap;
  weathermap.links[0].statusQuery = 'link status';
  (testProps.data.series as unknown[]).push(
    toDataFrame({
      refId: 'B',
      fields: [
        { name: 'Time', values: [1000, 2000] },
        { name: 'Value', values: [1, 0], config: { displayNameFromDS: 'link status' } },
      ],
    })
  );

  render(<WeathermapPanel {...testProps} />);

  // Map labels: DOWN, and no raw throughput text anywhere on the map.
  expect(screen.getAllByText('DOWN')).toHaveLength(2);
  expect(screen.queryByText(/50 b\/s/)).toBeNull();

  // Hover: the tooltip shows the real A-side value even though the link is down.
  fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
  expect(screen.getAllByText(/50 b\/s/).length).toBeGreaterThan(0);
  fireEvent.mouseLeave(screen.getByTestId('link').firstChild!);
});

test('down behavior needs nothing but a status query — works on a fresh default link (#273)', () => {
  // A link created through the editor (generateBasicLink defaults) plus only
  // a status query gets the full down treatment: DOWN labels and, with
  // animation on, static markers instead of dots.
  const testProps = animationSetup({ enabled: true });
  const weathermap = testProps.options.weathermap;
  const link = weathermap.links[0];
  // Assert the editor-created shape: no demo-specific fields required.
  expect(link.statusDownColor).toBeUndefined();
  expect(link.statusBlink).toBeUndefined();
  link.statusQuery = 'link status';
  (testProps.data.series as unknown[]).push(
    toDataFrame({
      refId: 'B',
      fields: [
        { name: 'Time', values: [1000, 2000] },
        { name: 'Value', values: [1, 0], config: { displayNameFromDS: 'link status' } },
      ],
    })
  );

  render(<WeathermapPanel {...testProps} />);
  expect(screen.getAllByText('DOWN')).toHaveLength(2);
  expect(screen.queryAllByTestId('link-anim-dot')).toHaveLength(0);
  expect(screen.getAllByTestId('link-down-marker')).toHaveLength(3);
});

// #373: both tooltip targets must distinguish missing, zero, and signed readings.
describe.each([false, true])('extra metric missing values (scrubbing=%s)', (scrubbing) => {
  test.each([
    ['empty', [], 'n/a'],
    ['non-finite', [null, undefined, NaN, Infinity, -Infinity], 'n/a'],
    ['zero', [null, 0], '0'],
    ['negative', [null, -53], '-53'],
    ['positive', [null, 42], '42'],
    ['future finite sample', [null, null, 42], scrubbing ? 'n/a' : '42'],
  ] as Array<[string, Array<number | null | undefined>, string]>)(
    '%s is rendered correctly for nodes and both link sides',
    (_name, samples, expected) => {
      const props = { ...mPanelProps };
      const weathermap = handleVersionedStateUpdates(getData(theme), theme);
      weathermap.settings.link.timeline = { enabled: true };
      weathermap.settings.animation = { enabled: true };
      const link = weathermap.links[0];
      link.sides.A.query = 'reading';
      link.sides.Z.query = 'reading';
      link.statusQuery = 'reading';
      link.sides.A.bandwidth = 100;
      link.sides.Z.bandwidth = 100;
      link.tooltipMetrics = [{ label: 'Extra', queryA: 'reading', queryZ: 'reading', units: 'none' }];
      weathermap.nodes[0].tooltipMetrics = [{ label: 'Extra', query: 'reading', units: 'none' }];
      props.options = { weathermap };
      props.timeRange = {
        from: { valueOf: () => 1_000_000 },
        to: { valueOf: () => 2_000_000, toLocaleString: () => '2M' },
      } as unknown as PanelProps<SimpleOptions>['timeRange'];
      // The final sample is after the scrub position; shorter series have
      // already reached their final sample when the slider steps left.
      const times = samples.map((_, i) => (i === 2 && samples.length === 3 ? 2_000_000 : 1_000_000 + i * 100_000));
      props.data = {
        ...props.data,
        series: [
          toDataFrame({
            fields: [
              { name: 'Time', type: FieldType.time, values: times },
              { name: 'Value', type: FieldType.number, values: samples, config: { displayNameFromDS: 'reading' } },
            ],
          }),
        ],
      };
      props.onOptionsChange = jest.fn();
      render(<WeathermapPanel {...props} />);
      if (scrubbing) {
        fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft', keyCode: 37 });
      }
      // Missing/negative/zero status still resolves down via the clamped map.
      // A response with no row at all is no data, not a link down: on this
      // map, saved before Missing Data shows as, it is unknown (#722).
      if (samples.length === 0) {
        expect(screen.getByTestId('link').querySelector('polyline')).not.toHaveAttribute('stroke', '#d32f2f');
      } else if (expected === 'n/a' || expected === '0' || expected === '-53') {
        expect(screen.getByTestId('link').querySelector('polyline')).toHaveAttribute('stroke', '#d32f2f');
      }
      const target = screen.getByTestId('link').firstChild!;
      fireEvent.mouseMove(target);
      const row = screen.getByText(/^Extra -/);
      expect(row).toHaveTextContent(`at Node A: ${expected}`);
      expect(row).toHaveTextContent(`at Node B: ${expected}`);
      if (expected !== 'n/a') {
        expect(row).not.toHaveTextContent('n/a');
      }
      const throughput = screen.getByText(/^Throughput \(/);
      if (samples.length === 0) {
        // Unknown, not down (#722): its throughput isn't known either.
        expect(throughput.textContent).toBe('Throughput (%) - at Node A: n/a, at Node B: n/a');
      } else if (expected === 'n/a' || expected === '0' || expected === '-53') {
        expect(throughput.textContent).not.toContain('-53');
        expect(throughput.textContent).toContain('0');
      }
      fireEvent.mouseLeave(target);
      fireEvent.mouseMove(screen.getByText(weathermap.nodes[0].label!).closest('g')!);
      expect(screen.getByTestId('weathermap-node-tooltip')).toHaveTextContent(`Extra: ${expected}`);
    }
  );
});

describe('link rendering regressions (audit)', () => {
  const firstPoint = (polyline: Element) => {
    const [x, y] = polyline.getAttribute('points')!.trim().split(/\s+/)[0].split(',').map(Number);
    return { x, y };
  };
  const gradientEnds = (container: HTMLElement, id: string) => {
    const g = container.querySelector(`[id$="-${id}"]`)!;
    expect(g).not.toBeNull();
    return {
      start: { x: Number(g.getAttribute('x1')), y: Number(g.getAttribute('y1')) },
      end: { x: Number(g.getAttribute('x2')), y: Number(g.getAttribute('y2')) },
    };
  };
  const valueFrame = (name: string, v: number) =>
    toDataFrame({
      fields: [
        { name: 'Time', values: [1, 2] },
        { name: 'Value', values: [v, v], config: { displayNameFromDS: name } },
      ],
    });

  test('both link gradients span the whole link from the A node to the Z node (#283)', () => {
    // #283 (207b00c): the A and Z halves (and both arrow heads) must sample one
    // continuous A->Z gradient. A gradient spanning only its own half put a
    // color break at the arrow tips.
    const testProps = { ...mPanelProps };
    const weathermap = handleVersionedStateUpdates(getData(theme), theme);
    weathermap.settings.link.gradientColor = true;
    testProps.options = { weathermap };
    testProps.onOptionsChange = () => {};

    const { container } = render(<WeathermapPanel {...testProps} />);

    const polylines = screen.getByTestId('link').querySelectorAll('polyline');
    // The A half starts at the A node; the Z half is drawn from the Z node.
    const a = firstPoint(polylines[0]);
    const z = firstPoint(polylines[1]);
    expect(a).not.toEqual(z);
    for (const id of ['grad-a-nw-link-0', 'grad-z-nw-link-0']) {
      const { start, end } = gradientEnds(container, id);
      expect(start).toEqual(a);
      expect(end).toEqual(z);
    }
  });

  test('a Z-side port label never renders at a VIA, only at the real Z node (#317, #318)', () => {
    // #317/#318 (ae4ebb7): segment 0 ends at the VIA C0, so its Z port label
    // would sit on the bend. Only the last segment's Z label (at node B) shows.
    const testProps = { ...mPanelProps };
    const weathermap = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    weathermap.links[0].sides.Z.portLabel = 'GE-Z-VIA';
    weathermap.links[1].sides.Z.portLabel = 'GE-Z-END';
    testProps.options = { weathermap };
    testProps.onOptionsChange = () => {};

    render(<WeathermapPanel {...testProps} />);

    expect(screen.queryAllByText('GE-Z-VIA')).toHaveLength(0);
    expect(screen.getAllByText('GE-Z-END')).toHaveLength(1);
  });

  test('a blinking down link uses scoped keyframes, not a global <style> (#357)', () => {
    // #357 (fbf3992): a global `@keyframes link-blink` in an inline <style>
    // leaked across panels and collided with other plugins. Emotion's
    // keyframes() yields a hashed `animation-<hash>` name instead.
    const testProps = { ...mPanelProps };
    const weathermap = handleVersionedStateUpdates(getData(theme), theme);
    // A status query with no matching series resolves the link as down, on
    // a map set to draw missing data as Down: with no data at all, one saved
    // before the option draws it unknown (#722).
    weathermap.links[0].statusQuery = 'STATUS';
    weathermap.links[0].statusBlink = true;
    weathermap.settings.missingData = 'down';
    testProps.options = { weathermap };
    testProps.data = {
      state: LoadingState.Done,
      series: [],
      timeRange: getDefaultRelativeTimeRange(),
    } as unknown as PanelProps<SimpleOptions>['data'];
    testProps.onOptionsChange = () => {};

    const { container } = render(<WeathermapPanel {...testProps} />);

    const polylines = Array.from(screen.getByTestId('link').querySelectorAll('polyline'));
    expect(polylines).toHaveLength(2);
    polylines.forEach((p) => expect(p.style.animation).toMatch(/^animation-\w+ 1s ease-in-out infinite$/));
    expect(container.querySelector('style')).toBeNull();
  });

  test('flow animation uses scoped keyframes, not a global <style> (#357)', () => {
    // #357 (fbf3992): same as the blink case, for `@keyframes link-flow-forward`.
    const testProps = { ...mPanelProps };
    const weathermap = handleVersionedStateUpdates(getData(theme), theme);
    weathermap.settings.link.flowAnimation = { enabled: true, speed: 2 };
    testProps.options = { weathermap };
    testProps.onOptionsChange = () => {};

    const { container } = render(<WeathermapPanel {...testProps} />);

    const polylines = Array.from(screen.getByTestId('link').querySelectorAll('polyline'));
    expect(polylines).toHaveLength(2);
    polylines.forEach((p) => expect(p.style.animation).toMatch(/^animation-\w+ 2s linear infinite$/));
    expect(container.querySelector('style')).toBeNull();
  });

  test('the data notice z-index comes from the theme tooltip token (#357)', () => {
    // #357 (fbf3992): the notice used a literal 9999, which sat above Grafana's
    // own overlays. theme.zIndex.tooltip (1040 in the default theme) keeps it
    // above the map but below portal tooltips.
    const { createTheme } = jest.requireActual<typeof import('@grafana/data')>('@grafana/data');
    const testProps = { ...mPanelProps };
    testProps.options = { weathermap: handleVersionedStateUpdates(getData(theme), theme) };
    testProps.data = {
      state: LoadingState.Error,
      series: [],
      error: { message: 'boom' },
      timeRange: getDefaultRelativeTimeRange(),
    } as unknown as PanelProps<SimpleOptions>['data'];
    testProps.onOptionsChange = () => {};

    render(<WeathermapPanel {...testProps} />);

    const zIndex = getComputedStyle(screen.getByTestId('weathermap-data-notice')).zIndex;
    expect(zIndex).toBe(String(createTheme().zIndex.tooltip));
  });

  test('hovering a VIA segment does not rewrite the drawn link gradient (#201)', () => {
    // #201 (0260441): the hover merge of the origin side onto a VIA segment
    // must build a new link, not write into the drawn link's sides. Segment 0
    // is bound on A (100) and segment 1 on Z (222); hovering segment 0 merges
    // the chain's Z side in. Written in place, the drawn segment 0 picks up
    // Z=222 and its gradient's Z-end stop turns red on the next render.
    // Value-mode thresholds black at 0 and red at 200: 100 and an unbound side
    // stay black, only the leaked 222 turns a stop red.
    const testProps = { ...mPanelProps };
    const weathermap = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    weathermap.links[0].sides.A.query = 'a1-series';
    weathermap.links[1].sides.Z.query = 'z2-series';
    weathermap.settings.link.gradientColor = true;
    weathermap.settings.colorScaleMode = 'value';
    weathermap.scale = [
      { percent: 0, color: '#000000' },
      { percent: 200, color: '#ff0000' },
    ];
    testProps.options = { weathermap };
    testProps.data = {
      state: LoadingState.Done,
      series: [valueFrame('a1-series', 100), valueFrame('z2-series', 222)],
      timeRange: getDefaultRelativeTimeRange(),
    } as unknown as PanelProps<SimpleOptions>['data'];
    testProps.onOptionsChange = jest.fn();

    const { container } = render(<WeathermapPanel {...testProps} />);
    const stops = () =>
      Array.from(container.querySelectorAll(`[id$="-grad-a-${weathermap.links[0].id}"] stop`)).map((s) =>
        s.getAttribute('stop-color')
      );
    const before = stops();
    // Segment 0 has no Z binding of its own, so its Z end is the scale's 0 color.
    expect(before[before.length - 1]).toBe('#000000');

    const segment = screen.getAllByTestId('link')[0].firstChild!;
    fireEvent.mouseMove(segment);
    fireEvent.mouseLeave(segment);

    expect(stops()).toEqual(before);
  });
});

describe('interaction and persistence regressions (audit)', () => {
  const editMode = () => {
    getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  };
  const lastWeathermap = (fn: jest.Mock) => fn.mock.calls[fn.mock.calls.length - 1][0].weathermap;

  // #224 (19c1eff): a map already at CURRENT_VERSION but missing settings.panel
  // is repaired for render; the repair must also be persisted. A version-only
  // check ("version !== CURRENT_VERSION") never writes it back.
  test('#224 persists the repair of an incomplete current-version map', () => {
    editMode();
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    delete (wm.settings as unknown as Record<string, unknown>).panel;
    const onOptionsChange = jest.fn();

    render(<WeathermapPanel {...{ ...mPanelProps, options: { weathermap: wm }, onOptionsChange }} />);

    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    expect(onOptionsChange.mock.calls[0][0].weathermap.settings.panel.panelSize).toEqual({ width: 600, height: 600 });
  });

  // #225 (d398da3): dropping a dragged node must persist a NEW weathermap with
  // the moved position, never write into the saved options. The input is
  // deep-frozen so an in-place write either throws or is caught below.
  test('#225 node drag persists a new weathermap without mutating options', () => {
    editMode();
    const weathermap = deepFreeze(handleVersionedStateUpdates(getData(theme), theme));
    const originalPosition = [...weathermap.nodes[0].position];
    const spy = jest.fn();

    render(<WeathermapPanel {...{ ...mPanelProps, options: { weathermap }, onOptionsChange: spy }} />);
    const nodeA = screen.getByText('Node A').closest('g')!;
    // The drag hook listens for move/up on the document once the drag starts.
    fireEvent.mouseDown(nodeA, { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 140, clientY: 130 });
    fireEvent.mouseUp(document, { clientX: 140, clientY: 130 });

    expect(spy).toHaveBeenCalled();
    const persisted = lastWeathermap(spy);
    expect(persisted).not.toBe(weathermap);
    expect(persisted.nodes[0].position).not.toEqual(originalPosition);
    expect(weathermap.nodes[0].position).toEqual(originalPosition);
  });

  // #553: while a node is dragged, its links follow it on every move, before
  // the drop commits the new position. The panel rebuilds the links when the
  // drawn nodes change; nothing else checked that during the drag itself.
  test('#553 links follow a dragged node during the drag, before the drop', () => {
    editMode();
    const weathermap = handleVersionedStateUpdates(getData(theme), theme);
    const spy = jest.fn();
    render(<WeathermapPanel {...{ ...mPanelProps, options: { weathermap }, onOptionsChange: spy }} />);
    const nodeA = screen.getByText('Node A').closest('g')!;
    const nodeX = () => Number(/translate\(\s*([-\d.]+)/.exec(nodeA.getAttribute('transform') ?? '')![1]);
    // The A half of the link starts at Node A.
    const linkX = () =>
      Number(
        screen
          .getAllByTestId('link')[0]
          .querySelector('polyline')!
          .getAttribute('points')!
          .trim()
          .split(/[\s,]+/)[0]
      );
    const [node0, link0] = [nodeX(), linkX()];

    fireEvent.mouseDown(nodeA, { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 140, clientY: 130 });

    // Not dropped yet: nothing persisted, but the node and its link moved together.
    expect(spy).not.toHaveBeenCalled();
    expect(nodeX() - node0).toBeGreaterThan(0);
    expect(linkX() - link0).toBeCloseTo(nodeX() - node0);

    fireEvent.mouseMove(document, { clientX: 180, clientY: 130 });
    expect(linkX() - link0).toBeCloseTo(nodeX() - node0);
    fireEvent.mouseUp(document, { clientX: 180, clientY: 130 });
  });

  // #225 (d398da3): ctrl-click selection must hand React a new array; mutating
  // and returning the same one makes React skip the re-render, so the node
  // never shows its selected (font-coloured) border.
  test('#225 ctrl-click toggles the selected node border', () => {
    editMode();
    const weathermap = handleVersionedStateUpdates(getData(theme), theme);

    render(<WeathermapPanel {...{ ...mPanelProps, options: { weathermap }, onOptionsChange: jest.fn() }} />);
    const nodeA = screen.getByText('Node A').closest('g')!;
    const rect = () => nodeA.querySelector('rect')!;
    // Unselected: node.colors.border; selected: node.colors.font.
    expect(rect()).toHaveAttribute('stroke', '#CCCCCC');

    fireEvent.click(nodeA, { ctrlKey: true });
    expect(rect()).toHaveAttribute('stroke', '#FFFFFF');

    fireEvent.click(nodeA, { ctrlKey: true });
    expect(rect()).toHaveAttribute('stroke', '#CCCCCC');
  });

  // Finding 35: a selected node differed only by its border colour, and not
  // at all when the border is already the font colour. Selection now also
  // draws a dashed ring around the node, in black or white, whichever stands
  // out on the map's background.
  describe('a selected node shows it by a dashed ring, not only by colour', () => {
    const renderEdit = (edit: (wm: Weathermap) => void = () => {}) => {
      editMode();
      const weathermap = handleVersionedStateUpdates(getData(theme), theme);
      edit(weathermap);
      render(<WeathermapPanel {...{ ...mPanelProps, options: { weathermap }, onOptionsChange: jest.fn() }} />);
      const group = (label: string) => screen.getByText(label).closest('g')!;
      return {
        box: (label: string) => group(label).querySelector('rect')!,
        ring: (label: string) => group(label).querySelector('[data-testid="node-selection-ring"]'),
        click: (label: string) => fireEvent.click(group(label), { ctrlKey: true }),
      };
    };
    const num = (el: Element, attr: string) => Number(el.getAttribute(attr));

    test('ctrl-click rings the node with a dashed line; a second ctrl-click removes it', () => {
      const { box, ring, click } = renderEdit();
      expect(ring('Node A')).toBeNull();
      click('Node A');
      const r = ring('Node A')!;
      expect(r).toHaveAttribute('stroke-dasharray', '4 3');
      expect(r).toHaveAttribute('fill', 'none');
      // Around the node's box, clear of its border.
      expect(num(r, 'x')).toBeLessThan(num(box('Node A'), 'x'));
      expect(num(r, 'y')).toBeLessThan(num(box('Node A'), 'y'));
      expect(num(r, 'width')).toBeGreaterThan(num(box('Node A'), 'width'));
      expect(num(r, 'height')).toBeGreaterThan(num(box('Node A'), 'height'));
      expect(ring('Node B')).toBeNull();
      click('Node A');
      expect(ring('Node A')).toBeNull();
    });

    test('a border already in the font colour still shows the selection', () => {
      const { ring, click } = renderEdit((wm) => wm.nodes.forEach((n) => (n.colors.border = n.colors.font)));
      click('Node A');
      expect(ring('Node A')).not.toBeNull();
    });

    // Grafana's default theme here is dark: a see-through map background
    // shows the dark panel background, so the ring is white on it. The ring
    // takes the same black or white as text on the map (contrastTextOn).
    test.each([
      ['a white', '#ffffff', '#000000'],
      ['a black', '#000000', '#ffffff'],
      ['a transparent', 'rgba(0, 0, 0, 0)', '#ffffff'],
      ['a faint white', 'rgba(255, 255, 255, 0.1)', '#ffffff'],
      ['an image (white fallback colour)', 'image|#ffffff|https://example.com/map.png', '#000000'],
      ['a named white', 'white', '#000000'],
      // Not a colour at all: counts as the panel's own (dark) background. It
      // threw in Grafana's colour parser while the selected node was drawn.
      ['a malformed', 'rgba 0 0 0', '#ffffff'],
    ])('on %s map background (%s) the ring is %s', (_, background, stroke) => {
      const { ring, click } = renderEdit((wm) => (wm.settings.panel.backgroundColor = background));
      click('Node A');
      expect(ring('Node A')).toHaveAttribute('stroke', stroke);
    });

    describe('a space-separated rgb() background is read as the colour it is', () => {
      // A browser's canvas reads CSS Color 4 rgb() (spaces); the test canvas
      // does not, so stand in for the browser here, as utils.savedColors does.
      const proto = Object.getPrototypeOf(document.createElement('canvas').getContext('2d')!);
      const fillStyle = Object.getOwnPropertyDescriptor(proto, 'fillStyle')!;
      beforeAll(() => {
        Object.defineProperty(proto, 'fillStyle', {
          ...fillStyle,
          set(value: string) {
            const m = /^rgb\((\d+) (\d+) (\d+)\)$/.exec(String(value));
            fillStyle.set!.call(this, m ? `rgb(${m[1]}, ${m[2]}, ${m[3]})` : value);
          },
        });
      });
      afterAll(() => {
        Object.defineProperty(proto, 'fillStyle', fillStyle);
      });

      // Grafana's parser read "rgb(255 255 255)" as NaN, and the ring came out
      // white on a white map.
      test.each([
        ['rgb(255 255 255)', '#000000'],
        ['rgb(0 0 0)', '#ffffff'],
      ])('on %s the ring is %s', (background, stroke) => {
        const { ring, click } = renderEdit((wm) => (wm.settings.panel.backgroundColor = background));
        click('Node A');
        expect(ring('Node A')).toHaveAttribute('stroke', stroke);
      });
    });
  });

  // #45/#50 (7519e0b): wheel zoom must persist a new zoomScale without
  // writing it into the saved options object.
  test('#45/#50 wheel zoom does not mutate the saved options', () => {
    editMode();
    const wm = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    const onOptionsChange = jest.fn();

    const { container } = render(
      <WeathermapPanel {...{ ...mPanelProps, options: { weathermap: wm }, onOptionsChange }} />
    );
    fireEvent.wheel(container.querySelector('#nw-testing_')!, { deltaY: 1 });

    expect(wm.settings.panel.zoomScale).toBe(0);
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    expect(onOptionsChange.mock.calls[0][0].weathermap.settings.panel.zoomScale).toBe(1);
  });

  // #331 (36b4b88): links saved against the legacy name of a table frame
  // (the first non-time field's display name) are rebound to the value
  // field's name in the panel, and the rebind is persisted only once the
  // query result is complete.
  describe('#331 legacy query-name rebind', () => {
    // 'Interface A' is the legacy name (first non-time field, a string);
    // 'Throughput A' is the value field the link should actually read.
    const frame = toDataFrame({
      refId: 'A',
      fields: [
        { name: 'Time', values: [1, 2] },
        { name: 'iface', type: FieldType.string, values: ['a', 'b'], config: { displayNameFromDS: 'Interface A' } },
        { name: 'bps', values: [777, 777], config: { displayNameFromDS: 'Throughput A' } },
      ],
    });
    // In the panel editor, where the rebind is written (#575).
    const renderLegacy = (state: LoadingState, extra: Record<string, unknown> = {}) => {
      editMode();
      const weathermap = handleVersionedStateUpdates(getData(theme), theme);
      weathermap.links[0].sides.A.query = 'Interface A';
      const onOptionsChange = jest.fn();
      const data = { state, series: [frame], timeRange: getDefaultRelativeTimeRange(), ...extra };
      const r = render(
        <WeathermapPanel
          {...({
            ...mPanelProps,
            options: { weathermap },
            onOptionsChange,
            data,
          } as unknown as PanelProps<SimpleOptions>)}
        />
      );
      return { ...r, onOptionsChange };
    };

    test('renders the value of the rebound series', () => {
      const { container } = renderLegacy(LoadingState.Done);
      expect(container.textContent).toContain('777');
    });

    test('persists the rebound query name', () => {
      const { onOptionsChange } = renderLegacy(LoadingState.Done);
      expect(onOptionsChange).toHaveBeenCalled();
      expect(lastWeathermap(onOptionsChange).links[0].sides.A.query).toBe('Throughput A');
    });

    // A partial result can make a colliding legacy alias look safe, so no
    // rebind may be written while loading or when the query reported errors.
    test.each([
      ['loading', LoadingState.Loading, {}],
      ['done with errors', LoadingState.Done, { errors: [{ message: 'x' }] }],
    ])('does not persist a rebind when %s', (_name, state, extra) => {
      const { onOptionsChange } = renderLegacy(state as LoadingState, extra);
      expect(onOptionsChange).not.toHaveBeenCalled();
    });
  });
});

// UX review: a panel with no saved map yet (added by API or provisioning, or
// saved before the editor opened) rendered nothing at all, only its title.
describe('a panel with no map yet', () => {
  const message = 'No map yet. Edit the panel to add nodes and links.';

  test.each([
    ['no options at all', {}],
    ['a null map', { weathermap: null }],
  ])('with %s it says what to do', (_, options) => {
    render(<WeathermapPanel {...mPanelProps} options={options as unknown as SimpleOptions} />);
    expect(screen.getByTestId('weathermap-empty')).toHaveTextContent(message);
  });

  test('a configured map shows the map, not the message (control)', () => {
    const weathermap = handleVersionedStateUpdates(getData(theme), theme);
    render(<WeathermapPanel {...mPanelProps} options={{ weathermap }} onOptionsChange={jest.fn()} />);
    expect(screen.queryByText(message)).toBeNull();
    expect(screen.getAllByTestId('link').length).toBeGreaterThan(0);
  });
});

// #550: the empty-state message named an action but gave no way to take it.
// Someone who can edit the dashboard now gets an Edit panel button that opens
// the panel editor; anyone else keeps the plain message. "Can edit" is the
// dashboard's own answer (meta.canEdit, and editable), read once from the
// dashboard API; the org role is only the fallback when that can't be read.
describe('the empty state Edit panel button (#550)', () => {
  const asUser = (user: Partial<typeof config.bootData.user>) => {
    const saved = config.bootData.user;
    config.bootData.user = { ...saved, ...user };
    return () => {
      config.bootData.user = saved;
    };
  };
  const UID = 'wan-core';
  // A saved dashboard: ${__dashboard.uid} resolves. Without replaceVariables
  // (and no template service in tests) it stays unresolved, as on a
  // dashboard that isn't saved yet.
  const savedDashboard = { replaceVariables: (s: string) => s.split('${__dashboard.uid}').join(UID) };
  const renderEmpty = (extra: Partial<PanelProps<SimpleOptions>> = {}) =>
    render(<WeathermapPanel {...mPanelProps} {...extra} options={{} as SimpleOptions} />);
  // Lets the dashboard request settle inside act().
  const settle = () => act(async () => {});
  const editButton = () => screen.queryByRole('button', { name: /Edit panel/ });

  let get: jest.Mock;
  const answer = (res: unknown) => {
    get = jest.fn(() => Promise.resolve(res));
    setBackendSrv({ get } as unknown as BackendSrv);
  };
  const fail = () => {
    get = jest.fn(() => Promise.reject({ status: 500 }));
    setBackendSrv({ get } as unknown as BackendSrv);
  };
  const dashboard = (canEdit: boolean, editable = true) => ({ dashboard: { uid: UID, editable }, meta: { canEdit } });

  describe('on a dashboard not saved yet, by org role', () => {
    beforeEach(() => fail());

    test.each([
      ['an org Admin', { orgRole: 'Admin', isGrafanaAdmin: false }],
      ['an Editor', { orgRole: 'Editor', isGrafanaAdmin: false }],
    ] as const)('%s gets it, and it opens this panel in the editor', (_, user) => {
      const restore = asUser(user as Partial<typeof config.bootData.user>);
      const partial = jest.spyOn(locationService, 'partial').mockImplementation(() => undefined);
      try {
        renderEmpty();
        fireEvent.click(screen.getByRole('button', { name: /Edit panel/ }));
        expect(partial).toHaveBeenCalledWith({ editPanel: mPanelProps.id });
        expect(get).not.toHaveBeenCalled();
      } finally {
        partial.mockRestore();
        restore();
      }
    });

    test.each([
      ['a viewer', { orgRole: 'Viewer', isGrafanaAdmin: false }],
      // A server admin is a Viewer in this org: Grafana won't let them edit it.
      ['a Grafana server admin who is a Viewer in this org', { orgRole: 'Viewer', isGrafanaAdmin: true }],
    ] as const)('%s keeps the plain message', (_, user) => {
      const restore = asUser(user as Partial<typeof config.bootData.user>);
      try {
        renderEmpty();
        expect(screen.getByTestId('weathermap-empty')).toHaveTextContent('No map yet.');
        expect(editButton()).toBeNull();
      } finally {
        restore();
      }
    });
  });

  describe("on a saved dashboard, by the dashboard's own permissions", () => {
    test('an Editor whose permission on this dashboard is View only gets no button', async () => {
      const restore = asUser({ orgRole: 'Editor', isGrafanaAdmin: false } as Partial<typeof config.bootData.user>);
      answer(dashboard(false));
      try {
        renderEmpty(savedDashboard);
        await settle();
        expect(get).toHaveBeenCalledWith(`/api/dashboards/uid/${UID}`, undefined, undefined, {
          showErrorAlert: false,
        });
        expect(editButton()).toBeNull();
      } finally {
        restore();
      }
    });

    test('an org Admin gets no button on a dashboard saved with editable: false', async () => {
      const restore = asUser({ orgRole: 'Admin', isGrafanaAdmin: false } as Partial<typeof config.bootData.user>);
      answer(dashboard(true, false));
      try {
        renderEmpty(savedDashboard);
        await settle();
        expect(editButton()).toBeNull();
      } finally {
        restore();
      }
    });

    test('a Viewer granted Edit on this dashboard gets it', async () => {
      const restore = asUser({ orgRole: 'Viewer', isGrafanaAdmin: false } as Partial<typeof config.bootData.user>);
      answer(dashboard(true));
      const partial = jest.spyOn(locationService, 'partial').mockImplementation(() => undefined);
      try {
        renderEmpty(savedDashboard);
        fireEvent.click(await screen.findByRole('button', { name: /Edit panel/ }));
        expect(partial).toHaveBeenCalledWith({ editPanel: mPanelProps.id });
      } finally {
        partial.mockRestore();
        restore();
      }
    });

    test('an Editor gets it once the dashboard says so, and not before', async () => {
      const restore = asUser({ orgRole: 'Editor', isGrafanaAdmin: false } as Partial<typeof config.bootData.user>);
      let reply: (res: unknown) => void = () => {};
      get = jest.fn(() => new Promise((resolve) => (reply = resolve)));
      setBackendSrv({ get } as unknown as BackendSrv);
      try {
        renderEmpty(savedDashboard);
        // No button while the answer is pending, so it never shows and then goes.
        expect(editButton()).toBeNull();
        await act(async () => reply(dashboard(true)));
        expect(editButton()).not.toBeNull();
      } finally {
        restore();
      }
    });

    test('the dashboard is read once, not on every render', async () => {
      const restore = asUser({ orgRole: 'Editor', isGrafanaAdmin: false } as Partial<typeof config.bootData.user>);
      answer(dashboard(true));
      try {
        const { rerender } = renderEmpty(savedDashboard);
        await settle();
        for (const width of [500, 640, 720]) {
          rerender(
            <WeathermapPanel {...mPanelProps} {...savedDashboard} width={width} options={{} as SimpleOptions} />
          );
        }
        await settle();
        expect(get).toHaveBeenCalledTimes(1);
        expect(editButton()).not.toBeNull();
      } finally {
        restore();
      }
    });

    test.each([
      ['an Editor gets it', 'Editor', true],
      ['a Viewer keeps the plain message', 'Viewer', false],
    ] as const)('when the request fails, the org role decides: %s', async (_, orgRole, shown) => {
      const restore = asUser({ orgRole, isGrafanaAdmin: false } as Partial<typeof config.bootData.user>);
      fail();
      try {
        renderEmpty(savedDashboard);
        await settle();
        expect(get).toHaveBeenCalledTimes(1);
        expect(editButton() !== null).toBe(shown);
      } finally {
        restore();
      }
    });
  });

  test('in the panel editor, where the editor is already open, there is no button', async () => {
    const restore = asUser({ orgRole: 'Admin', isGrafanaAdmin: false } as Partial<typeof config.bootData.user>);
    answer(dashboard(true));
    getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    try {
      renderEmpty(savedDashboard);
      await settle();
      expect(editButton()).toBeNull();
      expect(get).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });
});
