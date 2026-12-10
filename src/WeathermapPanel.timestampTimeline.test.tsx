import React from 'react';
import { dateTime, FieldType, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { render, screen } from '@testing-library/react';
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
  opts: { timeline?: boolean; showTimestamp?: boolean; from?: number } = {}
): PanelProps<SimpleOptions> => {
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  if (opts.timeline) {
    weathermap.settings.link.timeline = { enabled: true };
  }
  weathermap.settings.panel.showTimestamp = opts.showTimestamp ?? true;
  const from = opts.from ?? FROM;
  const timeRange = { from: dateTime(from), to: dateTime(T), raw: { from: 'now-1h', to: 'now' } };
  return {
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', type: FieldType.time, values: [from, T] },
            { name: 'value', type: FieldType.number, values: [1, 2] },
          ],
        }),
      ],
      timeRange,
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
