// #570: a query that matches nothing comes back from Prometheus as a frame
// with no fields. The link tooltip graph re-renders on every hover, and it
// logged "No value field found" for each such frame each time. Frames with
// nothing to graph are skipped quietly, as the panel's other readers of the
// query data skip them; a frame that can't be read for another reason is
// reported once, naming its query.
import React from 'react';
import {
  dateTime,
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelData,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { act, fireEvent, render, RenderResult, screen } from '@testing-library/react';
import { LinkTooltipGraph } from './LinkTooltipGraph';
import { WeathermapPanel } from '../WeathermapPanel';
import { SimpleOptions } from '../types';
import { getValueSeries, handleVersionedStateUpdates } from '../utils';
import { getData, theme } from '../testData';

// The real getValueSeries, replaceable per test for a frame that fails to read.
jest.mock('../utils', () => {
  const actual = jest.requireActual('../utils');
  return { ...actual, getValueSeries: jest.fn(actual.getValueSeries) };
});
const getValueSeriesMock = getValueSeries as jest.Mock;
const realGetValueSeries = jest.requireActual('../utils').getValueSeries;

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

// The link's two series, in one frame.
const traffic = () =>
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'in', type: FieldType.number, values: [10, 20] },
      { name: 'out', type: FieldType.number, values: [30, 40] },
    ],
  });
// What Prometheus returns for a query that matches nothing.
const noSeries = (refId: string) => toDataFrame({ refId, fields: [] });
// A time column with no values beside it.
const timeOnly = (refId: string) =>
  toDataFrame({ refId, fields: [{ name: 'Time', type: FieldType.time, values: [1000, 2000] }] });
// Each test uses its own query ids: the once-only diagnostic remembers them
// for the whole page.

const graph = (series: PanelData['series']) => (
  <LinkTooltipGraph
    data={{ state: LoadingState.Done, series, timeRange }}
    queryA="out"
    queryZ="in"
    timeRange={timeRange}
    timeZone={getTimeZone()}
    settings={{ inboundColor: '#00ff00', outboundColor: '#0000ff', fontSize: 12, scaleToBandwidth: false } as any}
    bandwidth={1000}
    units="bps"
    inboundLabel="Inbound"
    outboundLabel="Outbound"
  />
);

// The graph's uPlot TooltipPlugin sets its state in a microtask after each
// render, so a render is awaited inside an async act() for that update to
// land within it (#577).
const renderGraph = async (series: PanelData['series']) => {
  let view!: RenderResult;
  await act(async () => {
    view = render(graph(series));
  });
  return view;
};
const rerenderGraph = (view: RenderResult, series: PanelData['series']) =>
  act(async () => {
    view.rerender(graph(series));
  });

// Only console.warn is spied on: act() warnings and other console.errors
// still reach the console guard.
let warn: jest.SpyInstance;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  getValueSeriesMock.mockImplementation(realGetValueSeries);
});
afterEach(() => {
  warn.mockRestore();
});

describe('the link tooltip graph with queries that returned nothing (#570)', () => {
  test('a frame with no fields beside the link’s series: the graph draws, and nothing is logged on any render', async () => {
    const series = [noSeries('B'), traffic(), noSeries('C')];
    const view = await renderGraph(series);
    // Hovering renders the tooltip again and again.
    for (let i = 0; i < 3; i++) {
      await rerenderGraph(view, [...series]);
    }
    expect(view.container.querySelector('[data-testid="tooltip-graph-outbound-key"]')).not.toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  test('only empty frames: no graph, and nothing logged', () => {
    const { container } = render(graph([noSeries('D'), noSeries('E')]));
    expect(container.querySelector('[data-testid="tooltip-graph-outbound-key"]')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  test('a frame with a time column alone: nothing logged', async () => {
    const { container } = await renderGraph([timeOnly('F'), traffic()]);
    expect(container.querySelector('[data-testid="tooltip-graph-outbound-key"]')).not.toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  test('a frame that fails to read for another reason is reported once, naming its query', async () => {
    getValueSeriesMock.mockImplementation((frame, all) => {
      if (frame.refId === 'Broken') {
        throw new Error('unreadable field');
      }
      return realGetValueSeries(frame, all);
    });
    const broken = toDataFrame({
      refId: 'Broken',
      fields: [
        { name: 'Time', type: FieldType.time, values: [1000] },
        { name: 'v', type: FieldType.number, values: [1] },
      ],
    });
    const series = [broken, traffic()];
    const first = await renderGraph(series);
    await rerenderGraph(first, [...series]);
    first.unmount();
    // Hovered again later: a new tooltip, still with the link's graph.
    const { container } = await renderGraph([...series]);
    expect(container.querySelector('[data-testid="tooltip-graph-outbound-key"]')).not.toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('query Broken');
    expect(warn.mock.calls[0][1]).toEqual(new Error('unreadable field'));
  });
});

// The same through the panel: hover a link of a map with one empty query.
describe('hovering a link (#570)', () => {
  const props = () => {
    const weathermap = handleVersionedStateUpdates(getData(theme), theme);
    weathermap.links[0].sides.A.query = 'out';
    weathermap.links[0].sides.Z.query = 'in';
    return {
      id: 1,
      data: { state: LoadingState.Done, series: [traffic(), noSeries('G')], timeRange: getDefaultRelativeTimeRange() },
      timeRange: getDefaultRelativeTimeRange(),
      timeZone: getTimeZone(),
      options: { weathermap },
      width: 600,
      height: 400,
      fieldConfig: {},
      renderCounter: 1,
      title: 'Test Panel Title',
      eventBus: {},
      onOptionsChange: jest.fn(),
    } as unknown as PanelProps<SimpleOptions>;
  };

  test('with one query that matched nothing, the tooltip and its graph show and nothing is logged', () => {
    render(<WeathermapPanel {...props()} />);
    const line = screen.getAllByTestId('link')[0].firstChild!;
    for (let i = 0; i < 3; i++) {
      fireEvent.mouseMove(line);
    }
    expect(document.body.textContent).toContain('Usage -');
    expect(document.querySelector('[data-testid="tooltip-graph-outbound-key"]')).not.toBeNull();
    expect(warn).not.toHaveBeenCalled();
    fireEvent.mouseLeave(line);
  });
});
