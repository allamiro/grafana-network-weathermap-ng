// Moving the cursor over a link or node renders the panel once per move. The
// hover tooltips are measured after they render and kept inside the panel
// (#572); that measurement may cost one more render, and only when the
// tooltip's size changed. Every extra render runs the whole panel body
// again, on every mouse move, on maps of any size.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates, isLayerVisible } from './utils';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TimeSeries: jest.fn(() => null),
}));

// The panel body asks once per render whether value labels are visible, so
// the number of isLayerVisible(wm, 'valueLabels') calls is the number of
// panel renders. A wrapped module export, as in the perf test, because
// jest.spyOn on an ES export is unreliable under @swc/jest.
jest.mock('utils', () => {
  const actual = jest.requireActual('utils');
  return { ...actual, isLayerVisible: jest.fn(actual.isLayerVisible) };
});
const isLayerVisibleMock = isLayerVisible as jest.Mock;
const panelRenders = () => isLayerVisibleMock.mock.calls.filter((c) => c[1] === 'valueLabels').length;

// jsdom has no layout: the tooltips measure tipSize, everything else 0 x 0.
let tipSize = { width: 0, height: 0 };
const isTooltip = (el: HTMLElement) => /^weathermap-(link|node)-tooltip$/.test(el.dataset?.testid ?? '');
beforeAll(() => {
  jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return isTooltip(this) ? tipSize.width : 0;
  });
  jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return isTooltip(this) ? tipSize.height : 0;
  });
});
afterAll(() => jest.restoreAllMocks());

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

// Renders of the panel for ten moves over `target`, with its tooltip open.
// Then the cursor leaves it.
const rendersForTenMoves = (target: Node) => {
  isLayerVisibleMock.mockClear();
  for (let i = 0; i < 10; i++) {
    fireEvent.mouseMove(target, { clientX: 100 + i, clientY: 150 });
  }
  const renders = panelRenders();
  expect(screen.getByTestId(/^weathermap-(link|node)-tooltip$/)).toBeInTheDocument();
  fireEvent.mouseOut(target);
  fireEvent.mouseLeave(target);
  return renders;
};

describe('a hover renders the panel once per move (#572)', () => {
  test('over a link whose tooltip keeps its size: 10 moves, 10 renders', () => {
    tipSize = { width: 0, height: 0 };
    render(<WeathermapPanel {...panelProps()} />);
    expect(rendersForTenMoves(screen.getByTestId('link').firstChild!)).toBe(10);
  });

  test('over a node: 10 moves, 10 renders', () => {
    tipSize = { width: 0, height: 0 };
    const props = panelProps();
    render(<WeathermapPanel {...props} />);
    const node = screen.getByText(props.options.weathermap.nodes[0].label!).closest('g')!;
    expect(rendersForTenMoves(node)).toBe(10);
  });

  test('a tooltip whose size changed costs one more render, once', () => {
    tipSize = { width: 200, height: 100 };
    render(<WeathermapPanel {...panelProps()} />);
    // The first move measures 200 x 100 where 0 x 0 was stored: one extra
    // render. The other nine measure the same size: none.
    expect(rendersForTenMoves(screen.getByTestId('link').firstChild!)).toBe(11);
  });

  test('a tooltip that only grows taller is measured again and moved', () => {
    tipSize = { width: 200, height: 100 };
    render(<WeathermapPanel {...panelProps()} />);
    const link = screen.getByTestId('link').firstChild!;
    fireEvent.mouseMove(link, { clientX: 100, clientY: 150 });
    // Above the cursor: 140 - 100 = 40, inside.
    expect(screen.getByTestId('weathermap-link-tooltip').style.transform).toBe('translate(0%, -100%)');
    // Same width, taller: above would be 140 - 250 = -110, so it opens below.
    tipSize = { width: 200, height: 250 };
    fireEvent.mouseMove(link, { clientX: 100, clientY: 150 });
    expect(screen.getByTestId('weathermap-link-tooltip').style.transform).toBe(
      'translate(0%, -100%) translate(0px, 250px)'
    );
  });

  test('new data while a tooltip is open measures it again, with no mouse move', () => {
    tipSize = { width: 200, height: 100 };
    const props = panelProps();
    const { rerender } = render(<WeathermapPanel {...props} />);
    fireEvent.mouseMove(screen.getByTestId('link').firstChild!, { clientX: 100, clientY: 150 });
    expect(screen.getByTestId('weathermap-link-tooltip').style.transform).toBe('translate(0%, -100%)');
    // A query refresh: new values, and the tooltip grows with them. The cursor
    // hasn't moved, so only the new data can trigger the measurement.
    tipSize = { width: 200, height: 250 };
    const series = props.data.series.map((frame) =>
      toDataFrame({ fields: frame.fields.map((f) => ({ ...f, values: f.values.map((v: number) => v + 1) })) })
    );
    rerender(<WeathermapPanel {...props} data={{ ...props.data, series }} />);
    expect(screen.getByTestId('weathermap-link-tooltip').style.transform).toBe(
      'translate(0%, -100%) translate(0px, 250px)'
    );
  });
});

// The legends are measured for the zone labels (#534) whenever the panel is
// resized, zoomed, panned or scrubbed, on maps without zones too. A
// measurement that finds the same boxes must not render the panel again:
// stored through a state updater it did, once per measurement, and the
// bail-out it left behind cost the next hover sequence one more render too.
describe('measuring the legends for zone labels costs no render when nothing moved (#534)', () => {
  test('a resize renders the panel once', () => {
    tipSize = { width: 0, height: 0 };
    const props = panelProps();
    const { rerender } = render(<WeathermapPanel {...props} />);
    isLayerVisibleMock.mockClear();
    rerender(<WeathermapPanel {...props} width={500} height={300} />);
    expect(panelRenders()).toBe(1);
  });
});
