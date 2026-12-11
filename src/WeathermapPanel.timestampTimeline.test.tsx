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

const timestamp = () => screen.getByText(/GMT[+-]\d{4}$/);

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
    expect(screen.getAllByText(/GMT[+-]\d{4}$/)).toHaveLength(1);
    unmount();
    render(<WeathermapPanel {...panelProps({ timeline: true, showTimestamp: false })} />);
    expect(screen.queryByText(/GMT[+-]\d{4}$/)).toBeNull();
  });
});

// The bar's label and button said "Live" for any range, even one that ended
// in the past, where nothing on the map is live (#619). They say "Live" only
// when the range runs up to now. Each case renders the bar at rest (not
// scrubbing), which is where the label used to claim "Live (latest)".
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
