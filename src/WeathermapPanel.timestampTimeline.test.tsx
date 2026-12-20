import React from 'react';
import { dateTime, FieldType, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

// The corner timestamp and the Timeline Slider bar both sit on the panel's
// bottom edge. The bar used to be drawn straight over the timestamp, hiding
// it. With the bar shown, the timestamp must sit above the bar; with the bar
// off, it stays in the corner exactly as before.

const T = Date.UTC(2026, 2, 1, 12, 0, 0);
const FROM = T - 60 * 60_000;

const panelProps = (
  opts: {
    timeline?: boolean;
    showTimestamp?: boolean;
    from?: number;
    to?: number;
    rawTo?: unknown;
    requestedAt?: number;
  } = {}
): PanelProps<SimpleOptions> => {
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  if (opts.timeline) {
    weathermap.settings.link.timeline = { enabled: true };
  }
  weathermap.settings.panel.showTimestamp = opts.showTimestamp ?? true;
  const from = opts.from ?? FROM;
  const to = opts.to ?? T;
  const timeRange = { from: dateTime(from), to: dateTime(to), raw: { from: 'now-1h', to: opts.rawTo ?? 'now' } };
  return {
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', type: FieldType.time, values: [from, to] },
            { name: 'value', type: FieldType.number, values: [1, 2] },
          ],
        }),
      ],
      timeRange,
      ...(opts.requestedAt === undefined ? {} : { request: { startTime: opts.requestedAt } }),
    },
    timeRange,
    timeZone: 'utc',
    options: { weathermap },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
};

// The corner timestamp: Grafana's date format, YYYY-MM-DD HH:mm:ss.
const STAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const timestamp = () => screen.getByText(STAMP);

// The timestamp is laid over the map's bottom-right corner. It is a label, so
// it must let the pointer through: a node or link under it is hovered and
// clicked as anywhere else on the map (#657). The same goes for the empty box
// left there when the timestamp is turned off, which is still padded.
describe('the corner timestamp never takes the pointer (#657)', () => {
  // The panel's children pinned to its bottom-right corner, other than the map.
  const cornerBoxes = (container: HTMLElement) =>
    Array.from(container.firstElementChild!.children).filter((el) => {
      const style = getComputedStyle(el);
      return el.tagName !== 'svg' && style.position === 'absolute' && style.right === '0px' && style.bottom === '0px';
    });

  test('in the corner, without the timeline', () => {
    render(<WeathermapPanel {...panelProps()} />);
    expect(getComputedStyle(timestamp()).pointerEvents).toBe('none');
  });

  test('above the timeline bar', () => {
    render(<WeathermapPanel {...panelProps({ timeline: true })} />);
    expect(screen.getByTestId('weathermap-timeline').contains(timestamp())).toBe(true);
    expect(getComputedStyle(timestamp()).pointerEvents).toBe('none');
  });

  test('turned off: the empty box left in the corner lets the pointer through too', () => {
    const { container } = render(<WeathermapPanel {...panelProps({ showTimestamp: false })} />);
    const boxes = cornerBoxes(container);
    // Guard against passing vacuously: the empty box is there.
    expect(boxes).toHaveLength(1);
    expect(boxes[0].textContent).toBe('');
    expect(getComputedStyle(boxes[0]).pointerEvents).toBe('none');
  });

  test('the timeline bar itself still takes the pointer: its slider and buttons work', () => {
    render(<WeathermapPanel {...panelProps({ timeline: true })} />);
    expect(getComputedStyle(screen.getByTestId('weathermap-timeline')).pointerEvents).not.toBe('none');
  });
});

describe('corner timestamp with the Timeline Slider', () => {
  test('sits above the timeline bar instead of under it', () => {
    render(<WeathermapPanel {...panelProps({ timeline: true })} />);
    const bar = screen.getByTestId('weathermap-timeline');
    const ts = timestamp();
    // Positioned against the bar and lifted by the bar's full height, so the
    // bar can never cover it, whatever height the bar renders at.
    expect(bar.contains(ts)).toBe(true);
    const style = getComputedStyle(ts);
    expect(style.position).toBe('absolute');
    expect(style.right).toBe('0px');
    expect(style.bottom).toBe('100%');
    // The bar's own time label and controls are still there.
    expect(bar.textContent).toContain('Live (latest)');
  });

  test('stays in the bottom corner when the timeline is off', () => {
    const { container } = render(<WeathermapPanel {...panelProps()} />);
    expect(screen.queryByTestId('weathermap-timeline')).toBeNull();
    const ts = timestamp();
    expect(ts.parentElement).toBe(container.firstElementChild);
    const style = getComputedStyle(ts);
    expect(style.position).toBe('absolute');
    expect(style.right).toBe('0px');
    expect(style.bottom).toBe('0px');
  });

  test('stays in the corner when the timeline cannot be drawn (empty range)', () => {
    render(<WeathermapPanel {...panelProps({ timeline: true, from: T })} />);
    expect(screen.queryByTestId('weathermap-timeline')).toBeNull();
    expect(getComputedStyle(timestamp()).bottom).toBe('0px');
  });

  test('is shown once, and not at all when turned off', () => {
    const { unmount } = render(<WeathermapPanel {...panelProps({ timeline: true })} />);
    expect(screen.getAllByText(STAMP)).toHaveLength(1);
    unmount();
    render(<WeathermapPanel {...panelProps({ timeline: true, showTimestamp: false })} />);
    expect(screen.queryByText(STAMP)).toBeNull();
  });
});

// The bar's label and button said "Live" for any range, even one that ended
// in the past, where nothing on the map is live (#619). They say "Live" only
// when the range runs up to now. Each case renders the bar at rest (not
// scrubbing), which is where the label used to claim "Live (latest)".
// The corner timestamp said when the map's values are from, but it gave the
// end of the range even while the Timeline Slider was scrubbed to another time
// (#722): scrubbed back an hour, the bar said 11:00:00 and the map 12:00:00.
// It now gives the moment the map shows: the time picked while scrubbed, the
// end of the range otherwise.
describe('the corner timestamp gives the moment the map shows', () => {
  const stepBack = () => fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft', keyCode: 37 });
  const label = () => screen.getByTestId('weathermap-timeline').querySelector(':scope > span')!.textContent;

  test('live, the end of the range, as before', () => {
    render(<WeathermapPanel {...panelProps({ timeline: true })} />);
    expect(timestamp().textContent).toBe('2026-03-01 12:00:00');
  });

  test('scrubbed, the time picked, as the timeline label gives it', () => {
    render(<WeathermapPanel {...panelProps({ timeline: true })} />);
    const stamp = timestamp();
    stepBack();
    expect(label()).toBe('2026-03-01 11:59:52');
    expect(stamp.textContent).toBe('2026-03-01 11:59:52');
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home', keyCode: 36 });
    expect(stamp.textContent).toBe('2026-03-01 11:00:00');
  });

  test('Live gives the end of the range again', () => {
    render(<WeathermapPanel {...panelProps({ timeline: true })} />);
    const stamp = timestamp();
    stepBack();
    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(stamp.textContent).toBe('2026-03-01 12:00:00');
  });

  test('a new range that starts after the time picked gives its start, as the label does', () => {
    const { rerender } = render(<WeathermapPanel {...panelProps({ timeline: true })} />);
    const stamp = timestamp();
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home', keyCode: 36 });
    expect(stamp.textContent).toBe('2026-03-01 11:00:00');
    rerender(<WeathermapPanel {...panelProps({ timeline: true, from: FROM + 1_800_000, to: T + 1_800_000 })} />);
    expect(label()).toBe('2026-03-01 11:30:00');
    expect(stamp.textContent).toBe('2026-03-01 11:30:00');
  });

  test('turning the timeline off while scrubbed gives the end of the range again', () => {
    const { rerender } = render(<WeathermapPanel {...panelProps({ timeline: true })} />);
    stepBack();
    rerender(<WeathermapPanel {...panelProps()} />);
    expect(screen.queryByTestId('weathermap-timeline')).toBeNull();
    expect(timestamp().textContent).toBe('2026-03-01 12:00:00');
  });

  test('a refresh while scrubbed keeps the time picked; the range moves on', () => {
    const { rerender } = render(<WeathermapPanel {...panelProps({ timeline: true })} />);
    const stamp = timestamp();
    stepBack();
    rerender(<WeathermapPanel {...panelProps({ timeline: true, from: FROM + 30_000, to: T + 30_000 })} />);
    expect(stamp.textContent).toBe('2026-03-01 11:59:52');
    expect(label()).toBe('2026-03-01 11:59:52');
  });
});

describe('the timeline says live only when the range runs up to now (#619)', () => {
  const HOUR = 3_600_000;
  // "Now" is when the panel's data was requested.
  const REQUESTED = T;
  const label = () => screen.getByTestId('weathermap-timeline').firstElementChild!.textContent;
  const button = () => screen.getByTestId('weathermap-timeline').querySelector('button')!;
  const renderRange = (to: number, rawTo: unknown, requested = true) =>
    render(
      <WeathermapPanel
        {...panelProps({ timeline: true, from: to - HOUR, to, rawTo, requestedAt: requested ? REQUESTED : undefined })}
      />
    );

  test('an absolute range that ended an hour ago says "Latest in range", not "Live"', () => {
    renderRange(REQUESTED - HOUR, dateTime(REQUESTED - HOUR));
    expect(label()).toBe('Latest in range');
    expect(button().textContent).toBe('Latest');
    expect(button()).toBeDisabled();
    expect(screen.getByTestId('weathermap-timeline').textContent).not.toMatch(/live/i);
  });

  test('a relative range that ends in the past (now-2h to now-1h) is not live either', () => {
    renderRange(REQUESTED - HOUR, 'now-1h');
    expect(label()).toBe('Latest in range');
    expect(button().textContent).toBe('Latest');
  });

  test('after scrubbing a finished range, the button returns to "Latest in range"', () => {
    renderRange(REQUESTED - HOUR, dateTime(REQUESTED - HOUR));
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft', keyCode: 37 });
    expect(label()).not.toBe('Latest in range');
    expect(button()).toBeEnabled();
    expect(button().textContent).toBe('Latest');
    fireEvent.click(button());
    expect(label()).toBe('Latest in range');
  });

  // Controls: these passed before the fix and must keep passing.
  test.each(['now', 'now/d'])('a range ending at %j still says "Live (latest)"', (rawTo) => {
    // A "now" end resolves when the query is built, a moment before it is
    // sent.
    renderRange(REQUESTED - 5, rawTo);
    expect(label()).toBe('Live (latest)');
    expect(button().textContent).toBe('Live');
  });

  test('an absolute range that ends after the data was requested still says "Live (latest)"', () => {
    renderRange(REQUESTED + HOUR, dateTime(REQUESTED + HOUR));
    expect(label()).toBe('Live (latest)');
    expect(button().textContent).toBe('Live');
  });

  test('without a request time, an absolute range is judged at its own end: "Live (latest)", as before', () => {
    renderRange(REQUESTED - HOUR, dateTime(REQUESTED - HOUR), false);
    expect(label()).toBe('Live (latest)');
  });
});
