import React, { createRef } from 'react';
import { dateTime } from '@grafana/data';
import { act, render, screen } from '@testing-library/react';
import { TooltipTimeAxis } from './TooltipTimeAxis';

// #450: the tooltip graph's own time axis, drawn against the plot inside
// Grafana's chart. jsdom has no layout, so the chart, its plot (uPlot's
// .u-over) and the label widths are given sizes here.
describe('TooltipTimeAxis', () => {
  const HOUR = 3_600_000;
  const START = Date.UTC(2026, 0, 1);
  const LABEL_WIDTH = 34;
  const rect = (left: number, top: number, width: number, height: number) =>
    ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

  let widths: jest.SpyInstance;
  beforeEach(() => {
    // The chart and the label row are 250 px wide; a label is 34.
    widths = jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'SPAN' ? LABEL_WIDTH : 250;
    });
  });
  afterEach(() => widths.mockRestore());

  // A chart at (100, 50) on the page whose plot starts 60 px in and is 190
  // wide, so it ends on the chart's right edge, as Grafana's does with its
  // time axis hidden.
  const Chart = ({ plot = true, to = START + HOUR }: { plot?: boolean; to?: number }) => {
    const chart = createRef<HTMLDivElement>();
    const timeRange = { from: dateTime(START), to: dateTime(to), raw: { from: '', to: '' } };
    return (
      <div
        ref={(el) => {
          (chart as { current: HTMLDivElement | null }).current = el;
          if (el) {
            el.getBoundingClientRect = () => rect(100, 50, 250, 99);
          }
        }}
      >
        {plot && (
          <div
            className="u-over"
            ref={(el) => {
              if (el) {
                el.getBoundingClientRect = () => rect(160, 55, 190, 70);
              }
            }}
          />
        )}
        <TooltipTimeAxis chart={chart} timeRange={timeRange} timeZone="utc" gridColor="rgb(1, 2, 3)" />
      </div>
    );
  };
  const labels = () => Array.from(screen.getByTestId('tooltip-graph-times').children) as HTMLElement[];
  const gridlines = () => screen.queryAllByTestId('tooltip-graph-gridline');

  test('a grid line stands on each tick of the plot, in the grid colour', () => {
    render(<Chart />);
    // 00:00, 00:30 and 01:00 across a plot from 60 to 250.
    expect(gridlines().map((g) => [g.style.left, g.style.top, g.style.height])).toEqual([
      ['60px', '5px', '70px'],
      ['155px', '5px', '70px'],
      ['250px', '5px', '70px'],
    ]);
    gridlines().forEach((g) => {
      expect(g.style.background).toBe('rgb(1, 2, 3)');
      expect(g.style.pointerEvents).toBe('none');
    });
  });

  test('each label is centred on its tick', () => {
    render(<Chart />);
    expect(labels().map((l) => l.textContent)).toEqual(['00:00', '00:30', '01:00']);
    expect(labels()[0].style.left).toBe(`${60 - LABEL_WIDTH / 2}px`);
    expect(labels()[1].style.left).toBe(`${155 - LABEL_WIDTH / 2}px`);
  });

  // The cut-off last label ("01:0") is why the axis is drawn here at all.
  test('the label of a tick on the right edge is moved in, whole', () => {
    render(<Chart />);
    const last = labels()[2];
    expect(last.style.left).toBe(`${250 - LABEL_WIDTH}px`);
    expect(last.style.visibility).toBe('visible');
    expect(screen.getByTestId('tooltip-graph-times').style.visibility).toBe('visible');
  });

  test('a label that would run into the one before it is left out', () => {
    // Labels as wide as a date and time: three no longer fit in 250 px.
    widths.mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'SPAN' ? 90 : 250;
    });
    render(<Chart />);
    // The middle one would start 5 px after the first ends; the last, moved
    // in from the edge, has room.
    expect(labels().map((l) => l.style.visibility)).toEqual(['visible', 'hidden', 'visible']);
    const [first, , last] = labels().map((l) => parseFloat(l.style.left));
    expect(last).toBeGreaterThanOrEqual(first + 90 + 6);
    expect(last).toBe(250 - 90);
  });

  test('without a chart to measure, the axis is not shown', () => {
    render(<Chart plot={false} />);
    expect(gridlines()).toHaveLength(0);
    expect(screen.getByTestId('tooltip-graph-times').style.visibility).toBe('hidden');
    // Its labels are in place for when the chart arrives.
    expect(labels().map((l) => l.textContent)).toEqual(['00:00', '00:30', '01:00']);
  });

  test('the axis appears when the chart draws after it', async () => {
    const { container } = render(<Chart plot={false} />);
    const plot = document.createElement('div');
    plot.className = 'u-over';
    plot.getBoundingClientRect = () => rect(160, 55, 190, 70);
    await act(async () => {
      container.firstElementChild!.prepend(plot);
      // A MutationObserver reports on the next microtask.
      await Promise.resolve();
    });
    expect(gridlines()).toHaveLength(3);
    expect(screen.getByTestId('tooltip-graph-times').style.visibility).toBe('visible');
  });

  test('a longer range moves the ticks', () => {
    render(<Chart to={START + 6 * HOUR} />);
    expect(labels().map((l) => l.textContent)).toEqual(['00:00', '03:00', '06:00']);
  });
});
