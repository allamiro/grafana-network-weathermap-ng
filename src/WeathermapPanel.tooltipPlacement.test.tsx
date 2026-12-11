import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TimeSeries: jest.fn(() => null),
}));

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
// clamp above then kept that narrow width. The box is sized by its content
// instead, never wider than the panel. jsdom has no layout, so this checks the
// two properties that decide it; tests/tooltip.spec.ts measures the real width.
describe('a tooltip is as wide as its content wherever it opens (#631)', () => {
  test.each([
    ['in the middle of the panel', 300],
    ['near the right edge', 590],
  ])('the link tooltip %s', (_where, clientX) => {
    const tip = linkTooltipAt(clientX, 50);
    expect(tip.style.width).toBe('max-content');
    expect(tip.style.maxWidth).toBe('600px');
  });

  test('the node tooltip too', () => {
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
});
