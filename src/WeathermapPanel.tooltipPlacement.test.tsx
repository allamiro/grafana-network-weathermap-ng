import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { PanelRenderer } from '@grafana/runtime';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  PanelRenderer: jest.fn(() => null),
}));
const PanelRendererMock = PanelRenderer as unknown as jest.Mock;

// #572: the panel measures a tooltip once it renders and keeps it inside the
// panel (600 x 400 here). jsdom has no layout, so the tooltip's rendered size is
// stubbed: every other element measures 0 x 0.
let tipSize = { width: 300, height: 250 };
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

const linkTooltipAt = (clientX: number, clientY: number) => {
  render(<WeathermapPanel {...panelProps()} />);
  fireEvent.mouseMove(screen.getByTestId('link').firstChild!, { clientX, clientY });
  return screen.getByTestId('weathermap-link-tooltip');
};

describe('hover tooltips stay inside the panel (#572)', () => {
  beforeEach(() => {
    tipSize = { width: 300, height: 250 };
  });

  test('a tooltip that fits keeps its placement', () => {
    tipSize = { width: 200, height: 100 };
    const tip = linkTooltipAt(100, 150);
    expect(tip.style.left).toBe('114px');
    expect(tip.style.top).toBe('140px');
    expect(tip.style.transform).toBe('translate(0%, -100%)');
  });

  test('near the top: a tall tooltip that would open upwards opens below the cursor', () => {
    // Above: 140 - 250 = -110, cut off. Below: 140 .. 390, inside.
    const tip = linkTooltipAt(100, 150);
    expect(tip.style.transform).toBe('translate(0%, -100%) translate(0px, 250px)');
  });

  test('near the bottom: a tooltip opening downwards is kept above the bottom edge', () => {
    tipSize = { width: 200, height: 350 };
    // Below: 90 .. 440, past 400. Above: -260. Clamped to 400 - 350 = 50.
    const tip = linkTooltipAt(100, 100);
    expect(tip.style.transform).toBe('translate(0%, 0%) translate(0px, -40px)');
  });

  test('near the right edge: a wide tooltip opens to the left of the cursor', () => {
    // Right: 364 .. 664, past 600. Left: 64 .. 364.
    const tip = linkTooltipAt(350, 50);
    expect(tip.style.transform).toBe('translate(0%, 0%) translate(-300px, 0px)');
  });

  test('near the left edge: a wide tooltip opening left is moved back inside', () => {
    tipSize = { width: 500, height: 100 };
    // Left of the cursor: 414 - 500 = -86. Right: 414 .. 914. Clamped to 0.
    const tip = linkTooltipAt(400, 50);
    expect(tip.style.transform).toBe('translate(-100%, 0%) translate(86px, 0px)');
  });

  test('the node tooltip is kept inside too', () => {
    const props = panelProps();
    render(<WeathermapPanel {...props} />);
    fireEvent.mouseMove(screen.getByText(props.options.weathermap.nodes[0].label!).closest('g')!, {
      clientX: 100,
      clientY: 150,
    });
    const tip = screen.getByTestId('weathermap-node-tooltip');
    expect(tip.style.transform).toBe('translate(0%, -100%) translate(0px, 250px)');
  });
});

// #631: an absolutely positioned box takes its width from the room between
// `left` and the panel's right edge, and the flip (a transform) doesn't change
// layout. Near the right edge a tooltip wrapped into a narrow column, and the
// clamp above then kept that narrow width. The width now comes from the
// content, never wider than the panel: a link tooltip with a graph is as wide
// as the graph (which has a fixed width; its text wraps), any other tooltip as
// wide as its longest line. jsdom has no layout, so this checks the two
// properties that decide it; tests/tooltip.spec.ts measures the real boxes.
describe('a tooltip is as wide as its content wherever it opens (#631)', () => {
  test.each([
    ['in the middle of the panel', 300],
    ['near the right edge', 590],
  ])('a link tooltip with a graph, %s, is as wide as the graph', (_where, clientX) => {
    const tip = linkTooltipAt(clientX, 50);
    expect(PanelRendererMock).toHaveBeenCalled();
    expect(tip.style.width).toBe('min-content');
    expect(tip.style.maxWidth).toBe('600px');
  });

  test('the node tooltip is as wide as its longest line', () => {
    const props = panelProps();
    render(<WeathermapPanel {...props} />);
    fireEvent.mouseMove(screen.getByText(props.options.weathermap.nodes[0].label!).closest('g')!, {
      clientX: 590,
      clientY: 50,
    });
    const tip = screen.getByTestId('weathermap-node-tooltip');
    expect(tip.style.width).toBe('max-content');
    expect(tip.style.maxWidth).toBe('600px');
  });

  // The width follows whether the graph renders, for every reason it might
  // not: the panel and the graph decide it with the same filter.
  // Epoch ms: a number column is a time axis only when it reads as one (#707).
  const timeValues = [1767225600000, 1767229200000];
  const shapes: Array<[string, (p: PanelProps<SimpleOptions>) => void, boolean]> = [
    ['both sides bound to series with a time column', () => {}, true],
    [
      'one side bound',
      (p) => {
        p.options.weathermap.links[0].sides.Z.query = undefined;
      },
      true,
    ],
    [
      'an epoch-ms number column as time (#364)',
      (p) => {
        p.data.series = [
          toDataFrame({
            fields: [
              { name: 'Time', type: FieldType.number, values: timeValues },
              { name: 'out', type: FieldType.number, values: [10, 20] },
            ],
          }),
        ];
      },
      true,
    ],
    [
      'no queries bound',
      (p) => {
        p.options.weathermap.links[0].sides.A.query = undefined;
        p.options.weathermap.links[0].sides.Z.query = undefined;
      },
      false,
    ],
    [
      'bound queries that match no series',
      (p) => {
        p.options.weathermap.links[0].sides.A.query = 'missing-a';
        p.options.weathermap.links[0].sides.Z.query = 'missing-z';
      },
      false,
    ],
    [
      'a series with no time column',
      (p) => {
        p.data.series = [
          toDataFrame({
            fields: [
              // A table: the first column is text, so not an epoch-ms time either.
              { name: 'host', type: FieldType.string, values: ['r1', 'r2'] },
              { name: 'out', type: FieldType.number, values: [10, 20] },
              { name: 'in', type: FieldType.number, values: [30, 40] },
            ],
          }),
        ];
      },
      false,
    ],
    [
      'a numeric ID column first and no time column (#707)',
      (p) => {
        p.data.series = [
          toDataFrame({
            fields: [
              { name: 'ifIndex', type: FieldType.number, values: [1, 2] },
              { name: 'out', type: FieldType.number, values: [10, 20] },
              { name: 'in', type: FieldType.number, values: [30, 40] },
            ],
          }),
        ];
      },
      false,
    ],
    [
      'queries that returned no fields (#570)',
      (p) => {
        p.data.series = [toDataFrame({ refId: 'out', fields: [] }), toDataFrame({ refId: 'in', fields: [] })];
      },
      false,
    ],
  ];
  test.each(shapes)('a link tooltip, %s: min-content exactly when the graph renders', (_shape, edit, graphed) => {
    PanelRendererMock.mockClear();
    const props = panelProps();
    edit(props);
    render(<WeathermapPanel {...props} />);
    fireEvent.mouseMove(screen.getByTestId('link').firstChild!, { clientX: 590, clientY: 50 });
    const tip = screen.getByTestId('weathermap-link-tooltip');
    expect(PanelRendererMock.mock.calls.length > 0).toBe(graphed);
    expect(tip.style.width).toBe(graphed ? 'min-content' : 'max-content');
    expect(tip.style.maxWidth).toBe('600px');
  });

  // Capped at the panel's width, a box can still be overflowed by a word
  // wider than the panel, such as a node label with no spaces. The centred
  // headers then cut off both of its ends. Such a word must break inside the
  // box, in every tooltip; tests/tooltip.spec.ts checks the rendered text.
  const LONG = 'EDGE_ROUTER_01_NYC1_DATACENTER_EAST_BACKBONE_EXAMPLECORP';
  const withLongLabels = (p: PanelProps<SimpleOptions>) => {
    p.options.weathermap.nodes[0].label = LONG;
    p.options.weathermap.links[0].nodes[0].label = LONG;
    return p;
  };
  test.each([
    ['with a graph', true],
    ['without a graph', false],
  ])('a link tooltip %s breaks a word wider than the panel', (_case, graphed) => {
    const props = withLongLabels(panelProps());
    if (!graphed) {
      props.options.weathermap.links[0].sides.A.query = undefined;
      props.options.weathermap.links[0].sides.Z.query = undefined;
    }
    render(<WeathermapPanel {...props} />);
    fireEvent.mouseMove(screen.getByTestId('link').firstChild!, { clientX: 590, clientY: 50 });
    const tip = screen.getByTestId('weathermap-link-tooltip');
    expect(tip).toHaveTextContent(LONG);
    expect(tip.style.width).toBe(graphed ? 'min-content' : 'max-content');
    expect(tip.style.overflowWrap).toBe('anywhere');
  });

  test('the node tooltip breaks a word wider than the panel', () => {
    render(<WeathermapPanel {...withLongLabels(panelProps())} />);
    fireEvent.mouseMove(screen.getByText(LONG).closest('g')!, { clientX: 590, clientY: 50 });
    const tip = screen.getByTestId('weathermap-node-tooltip');
    expect(tip).toHaveTextContent(LONG);
    expect(tip.style.overflowWrap).toBe('anywhere');
  });

  test('the first measurement already sees the width the graph sets', () => {
    // The tooltip is measured to keep it inside the panel (#572). Sized by
    // its text at first and by the graph only once the graph had drawn, its
    // first measurement, and so its first placement, would be wrong.
    const widthsWhenMeasured: string[] = [];
    const spy = jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.dataset?.testid === 'weathermap-link-tooltip') {
        widthsWhenMeasured.push(this.style.width);
      }
      return isTooltip(this) ? tipSize.width : 0;
    });
    linkTooltipAt(590, 50);
    spy.mockImplementation(function (this: HTMLElement) {
      return isTooltip(this) ? tipSize.width : 0;
    });
    expect(widthsWhenMeasured.length).toBeGreaterThan(0);
    expect(widthsWhenMeasured.every((w) => w === 'min-content')).toBe(true);
  });
});
