import React from 'react';
import {
  dateTime,
  FieldType,
  LoadingState,
  PanelProps,
  setTimeZoneResolver,
  TimeZone,
  toDataFrame,
} from '@grafana/data';
import { TimeSeries } from '@grafana/ui';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

// The time-zone fixes: the corner timestamp, the timeline label and the
// tooltip graph follow the dashboard's time zone (props.timeZone), like
// every other panel on the dashboard, not the viewer's profile or browser zone.

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TimeSeries: jest.fn(() => null),
}));

const chart = jest.mocked(TimeSeries);
const chartProps = () => chart.mock.calls[chart.mock.calls.length - 1][0];

// 2026-03-01 12:00:00 UTC: 04:00 in Los Angeles (PST), 21:00 in Tokyo.
const T = Date.UTC(2026, 2, 1, 12, 0, 0);
// 500 slider steps of one minute each, so one ArrowLeft is exactly 1 minute.
const FROM = T - 500 * 60_000;

// The viewer's profile zone. getTimeZone() without the panel's zone returns
// this, which is how the dashboard's zone was being ignored.
const PROFILE_ZONE = 'America/Los_Angeles';
beforeEach(() => {
  chart.mockClear();
  setTimeZoneResolver(() => PROFILE_ZONE);
});
afterAll(() => setTimeZoneResolver(() => 'browser'));

const panelProps = (timeZone: TimeZone | undefined, timeline = false): PanelProps<SimpleOptions> => {
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.query = 'out';
  weathermap.links[0].sides.Z.query = 'in';
  if (timeline) {
    weathermap.settings.link.timeline = { enabled: true };
  }
  // A browser-local moment, as the time picker hands out for relative ranges.
  const timeRange = { from: dateTime(FROM), to: dateTime(T), raw: { from: 'now-500m', to: 'now' } };
  return {
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', type: FieldType.time, values: [FROM, T] },
            { name: 'out', type: FieldType.number, values: [10, 20] },
            { name: 'in', type: FieldType.number, values: [30, 40] },
          ],
        }),
      ],
      timeRange,
    },
    timeRange,
    timeZone,
    options: { weathermap },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
};

describe('corner timestamp', () => {
  test.each([
    ['utc', 'Sun Mar 01 2026 12:00:00 GMT+0000'],
    ['Asia/Tokyo', 'Sun Mar 01 2026 21:00:00 GMT+0900'],
    ['America/Los_Angeles', 'Sun Mar 01 2026 04:00:00 GMT-0800'],
  ])('shows the end of the range in the dashboard zone %s', (zone, expected) => {
    render(<WeathermapPanel {...panelProps(zone)} />);
    expect(screen.getByText(/GMT[+-]\d{4}$/).textContent).toBe(expected);
  });
});

describe('timeline label', () => {
  test.each([
    ['utc', '2026-03-01 11:59:00'],
    ['Asia/Tokyo', '2026-03-01 20:59:00'],
  ])('shows the scrubbed time in the dashboard zone %s', (zone, expected) => {
    render(<WeathermapPanel {...panelProps(zone, true)} />);
    const timeline = screen.getByTestId('weathermap-timeline');
    expect(timeline.textContent).toContain('Live (latest)');

    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft', keyCode: 37 });

    expect(timeline.querySelector('span')!.textContent).toBe(expected);
  });
});

describe('tooltip graph', () => {
  test.each(['utc', 'Asia/Tokyo', 'browser'])('draws its time axis in the dashboard zone %s', (zone) => {
    render(<WeathermapPanel {...panelProps(zone)} />);
    fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
    expect(chartProps().timeZone).toBe(zone);
  });

  test('falls back to the profile zone when the panel is given none', () => {
    render(<WeathermapPanel {...panelProps(undefined)} />);
    fireEvent.mouseMove(screen.getByTestId('link').firstChild!);
    expect(chartProps().timeZone).toBe(PROFILE_ZONE);
  });
});
