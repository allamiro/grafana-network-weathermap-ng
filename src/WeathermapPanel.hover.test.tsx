import React from 'react';
import {
  createTheme,
  dateTime,
  FieldType,
  formattedValueToString,
  getTimeZone,
  getValueFormat,
  LoadingState,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { PanelRenderer } from '@grafana/runtime';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  PanelRenderer: jest.fn(() => null),
}));

const chart = jest.mocked(PanelRenderer);
const chartProps = () => chart.mock.calls[chart.mock.calls.length - 1][0];

const panelProps = (): PanelProps<SimpleOptions> => {
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.query = 'out';
  weathermap.links[0].sides.Z.query = 'in';
  weathermap.nodes[0].tooltipMetrics = [{ label: 'Traffic', query: 'out' }];
  const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
  return {
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', type: FieldType.time, values: [1000, 2000] },
            { name: 'out', type: FieldType.number, values: [10, 20] },
            { name: 'in', type: FieldType.number, values: [30, 40] },
          ],
        }),
      ],
      timeRange,
    },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
};

beforeEach(() => chart.mockClear());

test('moving over the same link repositions its tooltip without rendering the chart again', () => {
  render(<WeathermapPanel {...panelProps()} />);
  const link = screen.getByTestId('link').firstChild!;
  fireEvent.mouseMove(link, { clientX: 100, clientY: 150 });
  expect(chart).toHaveBeenCalledTimes(1);
  const tooltip = screen.getByText(/Usage -/).parentElement!;
  const className = tooltip.className;
  const position = getComputedStyle(tooltip).left;

  for (let x = 101; x <= 120; x++) {
    fireEvent.mouseMove(link, { clientX: x, clientY: 150 });
  }

  expect(getComputedStyle(tooltip).left).not.toBe(position);
  expect(chart).toHaveBeenCalledTimes(1);
  expect(tooltip.className).toBe(className);
  fireEvent.mouseMove(link, { clientX: 500, clientY: 50 });
  expect(tooltip.style.transform).toBe('translate(-100%, 0%)');
  expect(tooltip.className).toBe(className);
  expect(chart).toHaveBeenCalledTimes(1);
  fireEvent.mouseLeave(link);
  expect(screen.queryByText(/Usage -/)).not.toBeInTheDocument();
});

test('the visible graph receives fresh series and time ranges without pointer movement', () => {
  const props = panelProps();
  const { rerender } = render(<WeathermapPanel {...props} />);
  fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
  const previousFrames = chartProps().data!.series;
  const frame = toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [3000, 4000] },
      { name: 'out', type: FieldType.number, values: [50, 60] },
      { name: 'in', type: FieldType.number, values: [70, 80] },
    ],
  });
  const original = structuredClone(frame);
  const updated = { ...props, data: { ...props.data, series: [frame] } };
  rerender(<WeathermapPanel {...updated} />);

  expect(chartProps().data!.series).not.toBe(previousFrames);
  expect(chartProps().data!.series.map((f) => f.fields[1].values)).toEqual([
    [50, 60],
    [70, 80],
  ]);
  // Grafana caches display names in field.state; chart styling must leave
  // the source configuration, field types, and samples untouched.
  expect(frame.fields.map(({ config, type, values }) => ({ config, type, values }))).toEqual(
    original.fields.map(({ config, type, values }) => ({ config, type, values }))
  );

  const timeRange = { from: dateTime(3000), to: dateTime(4000), raw: { from: 'now-30m', to: 'now' } };
  rerender(<WeathermapPanel {...updated} timeRange={timeRange} />);
  expect(chartProps().data!.timeRange).toBe(timeRange);
});

test('a new data snapshot refreshes the graph even when its series array is reused', () => {
  const props = panelProps();
  const { rerender } = render(<WeathermapPanel {...props} />);
  fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
  const previousFrames = chartProps().data!.series;
  const previousRenderCount = chart.mock.calls.length;

  props.data.series[0].fields[1].values = [90, 100];
  rerender(<WeathermapPanel {...props} data={{ ...props.data }} />);

  expect(chart.mock.calls.length).toBeGreaterThan(previousRenderCount);
  expect(chartProps().data!.series).not.toBe(previousFrames);
  expect(chartProps().data!.series[0].fields[1].values).toEqual([90, 100]);
});

test('tooltip color, scale, and unit changes still reach the graph', () => {
  const props = panelProps();
  props.options.weathermap.links[0].sides.A.bandwidth = 1000;
  const { rerender } = render(<WeathermapPanel {...props} />);
  fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
  const settings = props.options.weathermap.settings;
  rerender(
    <WeathermapPanel
      {...props}
      options={{
        weathermap: {
          ...props.options.weathermap,
          settings: {
            ...settings,
            tooltip: { ...settings.tooltip, inboundColor: '#ff0000', outboundColor: '#0000ff', scaleToBandwidth: true },
            link: { ...settings.link, defaultUnits: 'Bps' },
          },
        },
      }}
    />
  );

  const graph = chartProps();
  expect(graph.data!.series.map((f) => f.fields[1].config.color?.fixedColor)).toEqual(['#0000ff', '#ff0000']);
  const field = graph.data!.series[0].fields[1];
  expect(field.config.custom.axisSoftMax).toBe(1000);
  expect(field.config.unit).toBe('Bps');
});

test('switching hover targets updates query bindings, bandwidth, units, and direction labels', () => {
  const props = panelProps();
  const firstLink = props.options.weathermap.links[0];
  props.options.weathermap.settings.tooltip.scaleToBandwidth = true;
  props.options.weathermap.links.push({
    ...firstLink,
    id: 'second-link',
    units: 'Bps',
    sides: {
      A: { ...firstLink.sides.A, query: 'in', bandwidth: 2000, directionLabel: 'Transmit' },
      Z: { ...firstLink.sides.Z, query: '', bandwidth: 3000, directionLabel: 'Receive' },
    },
  });
  render(<WeathermapPanel {...props} />);
  fireEvent.mouseMove(screen.getAllByTestId('link')[0].firstChild!);
  expect(chartProps().data!.series).toHaveLength(2);

  const secondLink = screen.getAllByTestId('link')[1];
  fireEvent.mouseMove(secondLink.firstChild!);
  let graph = chartProps();
  expect(graph.data!.series).toHaveLength(1);
  expect(graph.data!.series[0].fields[1].name).toBe('in');
  expect(graph.data!.series[0].fields[1].config.custom.axisSoftMax).toBe(2000);
  expect(graph.data!.series[0].fields[1].config.unit).toBe('Bps');
  expect(screen.getByText('Transmit')).toBeInTheDocument();
  expect(screen.getByText('Receive')).toBeInTheDocument();

  fireEvent.mouseMove(secondLink.querySelectorAll('polyline')[1]);
  graph = chartProps();
  expect(graph.data!.series[0].fields[1].config.custom.axisSoftMax).toBe(3000);
});

test('node tooltip movement and edge flipping reuse the same stylesheet rule', () => {
  const props = panelProps();
  render(<WeathermapPanel {...props} />);
  const node = screen.getByText(props.options.weathermap.nodes[0].label!).closest('g')!;
  fireEvent.mouseMove(node, { clientX: 100, clientY: 150 });
  const tooltip = screen.getByTestId('weathermap-node-tooltip');
  const className = tooltip.className;
  const position = getComputedStyle(tooltip).left;
  const transform = getComputedStyle(tooltip).transform;

  fireEvent.mouseMove(node, { clientX: 500, clientY: 50 });

  expect(getComputedStyle(tooltip).left).not.toBe(position);
  expect(getComputedStyle(tooltip).transform).not.toBe(transform);
  expect(tooltip.className).toBe(className);
  expect(tooltip).toHaveTextContent('Traffic');
});

// #380: the graph's y axis used its own formatter, which printed "undefined"
// for unit-less links and dropped currency symbols.
test.each(['none', 'currencyUSD', 'bps'])('passes unit %s to the value axis', (units) => {
  const props = panelProps();
  props.options.weathermap.links[0].units = units;
  render(<WeathermapPanel {...props} />);
  fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
  const graph = chartProps();
  expect(graph.data!.series[0].fields[1].config.unit).toBe(units);
});

describe('link tooltip regressions', () => {
  // #43 (6c7845c): the tooltip was anchored exactly on the cursor, so the
  // pointer covered its corner. It must sit 14px right of and 10px above the
  // pointer. (100, 150) is below the top-flip zone (y < 120) and left of the
  // right-flip zone (x > 65% of the width), so it grows up and to the right.
  test('the link tooltip is offset from the cursor', () => {
    render(<WeathermapPanel {...panelProps()} />);
    fireEvent.mouseMove(screen.getByTestId('link').firstChild!, { clientX: 100, clientY: 150 });
    const tooltip = screen.getByText(/Usage -/).parentElement!;
    expect(tooltip.style.left).toBe('114px');
    expect(tooltip.style.top).toBe('140px');
    expect(tooltip.style.transform).toBe('translate(0%, -100%)');
  });

  // #55 (7d2a000): tweakScale/tweakAxis applied to every field, so the time
  // (x) axis got softMin 0, softMax = bandwidth and the value formatter.
  // scaleToBandwidth with a bandwidth makes softMax observable.
  test('the graph scale and axis tweaks apply to the value axis only', () => {
    const props = panelProps();
    props.options.weathermap.links[0].sides.A.bandwidth = 1000;
    props.options.weathermap.settings.tooltip.scaleToBandwidth = true;
    render(<WeathermapPanel {...props} />);
    fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
    const g = chartProps();
    const [timeField, valueField] = g.data!.series[0].fields;
    expect(timeField.type).toBe(FieldType.time);
    expect(valueField.type).toBe(FieldType.number);

    expect(timeField.config.custom?.axisSoftMax).toBeUndefined();
    expect(valueField.config.custom).toMatchObject({ axisSoftMin: 0, axisSoftMax: 1000 });
  });

  // #357 (fbf3992): tooltips used literal z-index 10000 and a 4px radius
  // instead of Grafana's theme tokens, so they stacked above Grafana's own
  // portals and ignored the theme's corner radius.
  test('the link and node tooltips use the theme z-index and radius tokens', () => {
    const gt = createTheme();
    const props = panelProps();
    render(<WeathermapPanel {...props} />);
    const link = screen.getByTestId('link').firstChild!;
    fireEvent.mouseMove(link, { clientX: 100, clientY: 150 });
    const linkTooltip = screen.getByText(/Usage -/).parentElement!;
    expect(getComputedStyle(linkTooltip).zIndex).toBe(String(gt.zIndex.portal));
    expect(getComputedStyle(linkTooltip).borderRadius).toBe(gt.shape.radius.default);
    fireEvent.mouseLeave(link);

    const node = screen.getByText(props.options.weathermap.nodes[0].label!).closest('g')!;
    fireEvent.mouseMove(node, { clientX: 100, clientY: 150 });
    const nodeTooltip = screen.getByTestId('weathermap-node-tooltip');
    expect(getComputedStyle(nodeTooltip).zIndex).toBe(String(gt.zIndex.portal));
    expect(getComputedStyle(nodeTooltip).borderRadius).toBe(gt.shape.radius.default);
  });
});

// #466: the tooltip graph's value axis formats ticks with the link's unit.
// Grafana's dBm unit SI-scales, so a -0.5 dBm tick read "-500 mdBm". The
// ticks are drawn on a canvas, so read the formatter the panel hands to
// Grafana's axis instead.
test('the tooltip graph value axis formats dBm ticks without SI prefixes', () => {
  const props = panelProps();
  props.options.weathermap.links[0].units = 'dBm';
  render(<WeathermapPanel {...props} />);
  fireEvent.mouseMove(screen.getByTestId('link').firstChild!, { clientX: 100, clientY: 150 });

  const unit = chartProps().data!.series[0].fields[1].config.unit!;
  expect(formattedValueToString(getValueFormat(unit)(-0.5, 1))).toBe('-0.5 dBm');
  expect(formattedValueToString(getValueFormat(unit)(-1200, 0))).toBe('-1200 dBm');
});

// #450: the chart is Grafana's time series panel, which shows a readout of
// the values under the pointer. To reach it the pointer has to leave the link
// and enter the tooltip, so a tooltip with a chart takes the pointer and stays
// open while the pointer is on it. A tooltip without a chart has nothing to
// point at and is as it was: never in the pointer's way.
describe('the pointer can move from a link onto its tooltip chart (#450)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const hover = (props = panelProps()) => {
    const view = render(<WeathermapPanel {...props} />);
    const link = screen.getByTestId('link').firstChild as Element;
    fireEvent.mouseMove(link, { clientX: 100, clientY: 150 });
    return { ...view, link, tooltip: screen.getByTestId('weathermap-link-tooltip') };
  };
  const open = () => screen.queryByTestId('weathermap-link-tooltip') !== null;
  const wait = (ms: number) => act(() => void jest.advanceTimersByTime(ms));
  // A link whose queries match no series: its tooltip has rows but no chart.
  const withoutChart = () => {
    const props = panelProps();
    props.options.weathermap.links[0].sides.A.query = 'no such series';
    props.options.weathermap.links[0].sides.Z.query = 'nor this one';
    return props;
  };

  test('a tooltip with a chart takes the pointer', () => {
    const { tooltip } = hover();
    expect(chart).toHaveBeenCalled();
    expect(getComputedStyle(tooltip).pointerEvents).toBe('auto');
  });

  test('a tooltip without a chart never takes the pointer', () => {
    const { tooltip } = hover(withoutChart());
    expect(chart).not.toHaveBeenCalled();
    expect(getComputedStyle(tooltip).pointerEvents).toBe('none');
  });

  test('leaving the link for the map keeps the tooltip for 250 ms, then closes it', () => {
    const { link, container } = hover();
    fireEvent.mouseOut(link, { relatedTarget: container.querySelector('svg') });
    expect(open()).toBe(true);
    wait(249);
    expect(open()).toBe(true);
    wait(1);
    expect(open()).toBe(false);
  });

  test('reaching the tooltip within that time keeps it open, and leaving it closes it', () => {
    const { link, tooltip, container } = hover();
    fireEvent.mouseOut(link, { relatedTarget: container.querySelector('svg') });
    wait(200);
    fireEvent.mouseEnter(tooltip);
    wait(5000);
    expect(open()).toBe(true);
    expect(chart).toHaveBeenCalledTimes(1);
    fireEvent.mouseLeave(tooltip);
    expect(open()).toBe(false);
  });

  // Shift freezes a tooltip (it keeps the link's tooltip open when the
  // pointer leaves the link). A tooltip that takes the pointer must honour it
  // too, or crossing a frozen tooltip's chart would close it.
  test('with Shift held, leaving the tooltip keeps it open, as leaving the link does', () => {
    const { link, tooltip } = hover();
    fireEvent.mouseOut(link, { relatedTarget: tooltip.firstElementChild, shiftKey: true });
    fireEvent.mouseLeave(tooltip, { shiftKey: true });
    wait(5000);
    expect(open()).toBe(true);
    // Without Shift it closes, as before.
    fireEvent.mouseEnter(tooltip);
    fireEvent.mouseLeave(tooltip);
    expect(open()).toBe(false);
  });

  test('moving from the link straight onto the tooltip keeps it open', () => {
    const { link, tooltip } = hover();
    fireEvent.mouseOut(link, { relatedTarget: tooltip.firstElementChild });
    wait(5000);
    expect(open()).toBe(true);
  });

  test('coming back to the link within that time keeps the tooltip open', () => {
    const { link, container } = hover();
    fireEvent.mouseOut(link, { relatedTarget: container.querySelector('svg') });
    wait(200);
    fireEvent.mouseMove(link, { clientX: 110, clientY: 150 });
    wait(5000);
    expect(open()).toBe(true);
  });

  test('leaving the link twice closes the tooltip 250 ms after the second time, not the first', () => {
    const { link, container } = hover();
    const map = container.querySelector('svg');
    fireEvent.mouseOut(link, { relatedTarget: map });
    wait(200);
    fireEvent.mouseMove(link, { clientX: 110, clientY: 150 });
    fireEvent.mouseOut(link, { relatedTarget: map });
    wait(249);
    expect(open()).toBe(true);
    wait(1);
    expect(open()).toBe(false);
  });

  test('a tooltip without a chart closes as soon as the pointer leaves the link', () => {
    const { link, container } = hover(withoutChart());
    fireEvent.mouseOut(link, { relatedTarget: container.querySelector('svg') });
    expect(open()).toBe(false);
  });

  test('the pointer leaving the page closes the tooltip at once', () => {
    const { link } = hover();
    fireEvent.mouseOut(link);
    expect(open()).toBe(false);
  });

  test('a panel removed while its tooltip waits to close leaves no timer behind', () => {
    const { link, container, unmount } = hover();
    fireEvent.mouseOut(link, { relatedTarget: container.querySelector('svg') });
    expect(jest.getTimerCount()).toBeGreaterThan(0);
    const waiting = jest.getTimerCount();
    unmount();
    expect(jest.getTimerCount()).toBeLessThan(waiting);
  });
});

// T1: the saved tooltip font size was written without a unit
// (`font-size: 8 !important`), which is invalid CSS, so the tooltip box fell
// back to the map's inherited size.
test.each(['link', 'node'] as const)('the %s tooltip box uses the saved tooltip font size', (kind) => {
  const props = panelProps();
  props.options.weathermap.settings.tooltip.fontSize = 13;
  render(<WeathermapPanel {...props} />);
  if (kind === 'link') {
    fireEvent.mouseMove(screen.getByTestId('link').firstChild!, { clientX: 100, clientY: 150 });
  } else {
    fireEvent.mouseMove(screen.getByText(props.options.weathermap.nodes[0].label!).closest('g')!, {
      clientX: 100,
      clientY: 150,
    });
  }
  const tooltip = screen.getByTestId(`weathermap-${kind}-tooltip`);
  expect(getComputedStyle(tooltip).fontSize).toBe('13px');
  expect(getComputedStyle(tooltip).padding).toBe('13px');
});
