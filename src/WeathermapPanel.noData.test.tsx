// The "No data" notice (#569). It shows exactly when none of the series the
// map is bound to has a reading, and never on a healthy map. Prometheus (and
// any data source that answers an empty result with an empty frame) returns
// one frame with no fields per query, so an empty `data.series` array is not
// the only shape "no data" takes.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame, DataFrame } from '@grafana/data';
import { render, screen } from '@testing-library/react';
import { locationService } from '@grafana/runtime';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { CURRENT_VERSION, handleVersionedStateUpdates } from './utils';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

// A map whose link reads `tx` and `rx` and whose first node's status is `status`.
const boundMap = (mutate?: (wm: Weathermap) => void): Weathermap => {
  const wm = getData(theme);
  wm.links[0].sides.A.query = 'tx';
  wm.links[0].sides.Z.query = 'rx';
  wm.nodes[0].statusQuery = 'status';
  mutate?.(wm);
  return handleVersionedStateUpdates(wm, theme);
};

// What Prometheus returns for a query that matches nothing.
const emptyPrometheusFrame = (refId: string): DataFrame =>
  ({
    refId,
    meta: { executedQueryString: 'Expr: wm_nonexistent_metric\nStep: 15s' },
    fields: [],
    length: 0,
  }) as DataFrame;

const series = (name: string, values: Array<number | null>): DataFrame =>
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', type: FieldType.time, values: values.map((_, i) => 1000 + i * 100) },
      { name, type: FieldType.number, values },
    ],
  });

const renderWith = (
  wm: Weathermap,
  frames: DataFrame[],
  state = LoadingState.Done,
  extra: Partial<PanelProps<SimpleOptions>> = {}
) =>
  render(
    <WeathermapPanel
      {...({
        id: 1,
        data: { state, series: frames, timeRange },
        timeRange,
        timeZone: getTimeZone(),
        options: { weathermap: wm },
        width: 600,
        height: 400,
        onOptionsChange: jest.fn(),
        ...extra,
      } as unknown as PanelProps<SimpleOptions>)}
    />
  );

const notice = () => screen.queryByTestId('weathermap-data-notice');
const NO_DATA = 'No data returned by the panel’s queries.';
const NOT_THIS_MAP = 'Data returned, but none for this map’s series.';

describe('the no-data notice (#569)', () => {
  test('shows when every query returns an empty Prometheus frame', () => {
    renderWith(boundMap(), [emptyPrometheusFrame('A'), emptyPrometheusFrame('B')]);
    expect(notice()).toHaveTextContent(NO_DATA);
  });

  test('shows when the bound series exist but have no samples, or only nulls', () => {
    renderWith(boundMap(), [series('tx', []), series('rx', [null, null]), series('status', [])]);
    expect(notice()).toHaveTextContent(NO_DATA);
  });

  test('shows when the queries return data, but none for the series the map uses', () => {
    renderWith(boundMap(), [series('something-else', [1, 2])]);
    expect(notice()).toHaveTextContent(NOT_THIS_MAP);
  });

  // Every kind of binding is one of the map's series, on its own: a map bound
  // only through it gets the notice when that series has no reading, and not
  // when it has one.
  const bindings: Array<[string, (wm: Weathermap) => void]> = [
    ['link A side', (wm) => (wm.links[0].sides.A.query = 'bound')],
    ['link Z side', (wm) => (wm.links[0].sides.Z.query = 'bound')],
    ['link A side bandwidth', (wm) => (wm.links[0].sides.A.bandwidthQuery = 'bound')],
    ['link Z side bandwidth', (wm) => (wm.links[0].sides.Z.bandwidthQuery = 'bound')],
    ['link status', (wm) => (wm.links[0].statusQuery = 'bound')],
    // A second reading (#532) is a series the map shows, like the side's first.
    ['link A side second reading', (wm) => (wm.links[0].sides.A.secondaryQuery = 'bound')],
    ['link Z side second reading', (wm) => (wm.links[0].sides.Z.secondaryQuery = 'bound')],
    ['link tooltip metric, A side', (wm) => (wm.links[0].tooltipMetrics = [{ label: 'Errors', queryA: 'bound' }])],
    ['link tooltip metric, Z side', (wm) => (wm.links[0].tooltipMetrics = [{ label: 'Errors', queryZ: 'bound' }])],
    ['node status', (wm) => (wm.nodes[0].statusQuery = 'bound')],
    ['node tooltip metric', (wm) => (wm.nodes[0].tooltipMetrics = [{ label: 'Rx power', query: 'bound' }])],
  ];
  test.each(bindings)('a map bound only through a %s: its series is the one checked', (_, bind) => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    bind(wm);
    const { unmount } = renderWith(wm, [series('something-else', [1, 2])]);
    expect(notice()).toHaveTextContent(NOT_THIS_MAP);
    unmount();
    renderWith(wm, [series('bound', [1, 2])]);
    expect(notice()).toBeNull();
  });

  test('the notice is short: one line on a wide panel', () => {
    const { unmount } = renderWith(boundMap(), []);
    expect(notice()!.textContent).toBe(NO_DATA);
    unmount();
    renderWith(boundMap(), [series('something-else', [1, 2])]);
    expect(notice()!.textContent).toBe(NOT_THIS_MAP);
    expect(NO_DATA.length).toBeLessThanOrEqual(50);
    expect(NOT_THIS_MAP.length).toBeLessThanOrEqual(50);
  });

  // Every notice is a box at left: 50%, so it wraps at about half the panel's
  // width, as on main. A width of max-content would run a long query error
  // across the map in one line, and a short notice over a narrow panel's
  // legend title.
  const queryError = {
    data: {
      state: LoadingState.Error,
      series: [],
      error: {
        message:
          'Post "http://prometheus:9090/api/v1/query_range": dial tcp: lookup prometheus on 127.0.0.11:53: no such host',
      },
      timeRange,
    },
  } as unknown as Partial<PanelProps<SimpleOptions>>;
  const newerMap = () => {
    const wm = boundMap();
    wm.version = CURRENT_VERSION + 1;
    return wm;
  };
  test.each([
    ['a query error', 'Query error', () => renderWith(boundMap(), [], LoadingState.Error, queryError)],
    ['the newer-version notice', 'newer version of the plugin', () => renderWith(newerMap(), [series('tx', [1, 2])])],
    ['the no-data notice', NO_DATA, () => renderWith(boundMap(), [])],
    ['the not-this-map notice', NOT_THIS_MAP, () => renderWith(boundMap(), [series('something-else', [1, 2])])],
  ])('%s wraps as every notice does: no max-content width', (_, text, show) => {
    // In edit mode, where the newer-version notice shows.
    const search = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    try {
      show();
      expect(notice()).toHaveTextContent(text);
      expect(notice()).toHaveStyle({ maxWidth: '90%' });
      expect(notice()).not.toHaveStyle({ width: 'max-content' });
    } finally {
      search.mockRestore();
    }
  });

  test('still shows for an empty series array (control: shown before too)', () => {
    renderWith(boundMap(), []);
    expect(notice()).toHaveTextContent(NO_DATA);
  });

  test('never shows on a healthy map, even with one query empty and one series missing', () => {
    renderWith(boundMap(), [series('tx', [10, 20]), emptyPrometheusFrame('B')]);
    expect(notice()).toBeNull();
  });

  test('a node status reading alone is data', () => {
    renderWith(boundMap(), [series('status', [1, 1]), emptyPrometheusFrame('A')]);
    expect(notice()).toBeNull();
  });

  // A reading is what the panel can show: the same test as value resolution
  // (toReading), so the notice and the drawn values agree.
  test('samples that are not readings count as no data: infinities, empty or non-numeric strings, NaN', () => {
    const untyped = (name: string, values: unknown[]): DataFrame =>
      toDataFrame({
        refId: 'B',
        fields: [
          { name: 'Time', type: FieldType.time, values: values.map((_, i) => 1000 + i * 100) },
          { name, type: FieldType.other, values },
        ],
      });
    renderWith(boundMap(), [series('tx', [Infinity, -Infinity, NaN]), untyped('rx', ['', 'n/a', 'NaN', ' '])]);
    expect(notice()).toHaveTextContent(NO_DATA);
  });

  test('a numeric string or a boolean is a reading (control)', () => {
    const untyped = (name: string, values: unknown[]): DataFrame =>
      toDataFrame({
        refId: 'B',
        fields: [
          { name: 'Time', type: FieldType.time, values: values.map((_, i) => 1000 + i * 100) },
          { name, type: FieldType.other, values },
        ],
      });
    const { unmount } = renderWith(boundMap(), [untyped('tx', ['', '42'])]);
    expect(notice()).toBeNull();
    unmount();
    renderWith(boundMap(), [untyped('status', [null, true])]);
    expect(notice()).toBeNull();
  });

  test('a node status from a frame that holds only its value field is data', () => {
    const lone = toDataFrame({ refId: 'S', fields: [{ name: 'status', type: FieldType.number, values: [1] }] });
    renderWith(boundMap(), [lone, emptyPrometheusFrame('A')]);
    expect(notice()).toBeNull();
  });

  test('a reading of 0 is data', () => {
    renderWith(boundMap(), [series('tx', [0, 0])]);
    expect(notice()).toBeNull();
  });

  test('bindings with template variables are matched as the panel resolves them', () => {
    const wm = boundMap((m) => {
      m.links[0].sides.A.query = '$site tx';
    });
    renderWith(wm, [series('dfw tx', [10, 20])], LoadingState.Done, {
      replaceVariables: (s: string) => s.replace('$site', 'dfw'),
    } as Partial<PanelProps<SimpleOptions>>);
    expect(notice()).toBeNull();
  });

  test('follows a variable change that keeps the options, data and replaceVariables (#566)', () => {
    // Grafana 12.4 renders the panel again after a variable change that no
    // query uses with the same options, data and replaceVariables function:
    // only what replaceVariables returns, and renderCounter, are new.
    let site = 'atl';
    const replaceVariables = (s: string) => s.replace('$site', site);
    const options = {
      weathermap: boundMap((m) => {
        m.links[0].sides.A.query = '$site tx';
        m.links[0].sides.Z.query = '$site rx';
        m.nodes[0].statusQuery = '$site status';
      }),
    };
    const data = { state: LoadingState.Done, series: [series('dfw tx', [10, 20])], timeRange };
    const props = (renderCounter: number) =>
      ({
        id: 1,
        data,
        timeRange,
        timeZone: getTimeZone(),
        options,
        width: 600,
        height: 400,
        renderCounter,
        onOptionsChange: jest.fn(),
        replaceVariables,
      }) as unknown as PanelProps<SimpleOptions>;
    const { rerender } = render(<WeathermapPanel {...props(0)} />);
    expect(notice()).toHaveTextContent(NOT_THIS_MAP);
    site = 'dfw';
    rerender(<WeathermapPanel {...props(1)} />);
    expect(notice()).toBeNull();
    site = 'atl';
    rerender(<WeathermapPanel {...props(2)} />);
    expect(notice()).toHaveTextContent(NOT_THIS_MAP);
  });

  test('a map with no query bindings shows no notice (control)', () => {
    renderWith(handleVersionedStateUpdates(getData(theme), theme), [emptyPrometheusFrame('A')]);
    expect(notice()).toBeNull();
  });

  test('no notice while loading, and a query error still shows the error (control)', () => {
    const { unmount } = renderWith(boundMap(), [emptyPrometheusFrame('A')], LoadingState.Loading);
    expect(notice()).toBeNull();
    unmount();
    renderWith(boundMap(), [emptyPrometheusFrame('A')], LoadingState.Error, {
      data: {
        state: LoadingState.Error,
        series: [emptyPrometheusFrame('A')],
        error: { message: 'boom' },
        timeRange,
      },
    } as unknown as Partial<PanelProps<SimpleOptions>>);
    expect(notice()).toHaveTextContent('Query error: boom');
  });
});

// A link side's second reading (#532) is one of the series the map shows, so
// the notice counts it like the side's first reading. Before, it was left out:
// a link whose first reading had no data said "none for this map's series"
// while it showed its second readings, and a map bound only through second
// readings never said anything when nothing came back.
describe('the no-data notice counts second readings (#532)', () => {
  // A link reading `tx` and `rx`, with second readings `bps-a` and `bps-z`.
  const twoReadings = (mutate?: (wm: Weathermap) => void): Weathermap => {
    const wm = getData(theme);
    wm.links[0].sides.A.query = 'tx';
    wm.links[0].sides.Z.query = 'rx';
    wm.links[0].sides.A.secondaryQuery = 'bps-a';
    wm.links[0].sides.Z.secondaryQuery = 'bps-z';
    mutate?.(wm);
    return handleVersionedStateUpdates(wm, theme);
  };
  // A map bound only through its second readings.
  const secondReadingsOnly = (a: unknown = 'bps-a', z: unknown = 'bps-z'): Weathermap =>
    twoReadings((wm) => {
      delete wm.links[0].sides.A.query;
      delete wm.links[0].sides.Z.query;
      (wm.links[0].sides.A as unknown as Record<string, unknown>).secondaryQuery = a;
      (wm.links[0].sides.Z as unknown as Record<string, unknown>).secondaryQuery = z;
    });

  test('no notice when the first readings have no data but a second reading has', () => {
    renderWith(twoReadings(), [series('tx', [null, null]), series('rx', []), series('bps-a', [1e9, 4e9])]);
    expect(notice()).toBeNull();
  });

  test('a map bound only through second readings gets the notice when nothing comes back', () => {
    const { unmount } = renderWith(secondReadingsOnly(), []);
    expect(notice()).toHaveTextContent(NO_DATA);
    unmount();
    const second = renderWith(secondReadingsOnly(), [emptyPrometheusFrame('A'), series('bps-z', [null])]);
    expect(notice()).toHaveTextContent(NO_DATA);
    second.unmount();
    // Data, but not for its second readings.
    const third = renderWith(secondReadingsOnly(), [series('something-else', [1, 2])]);
    expect(notice()).toHaveTextContent(NOT_THIS_MAP);
    third.unmount();
    // One second reading with data is enough.
    renderWith(secondReadingsOnly(), [series('bps-z', [1, 2])]);
    expect(notice()).toBeNull();
  });

  test("a second reading's template variables are resolved as the panel resolves them", () => {
    const extra = { replaceVariables: (s: string) => s.replace('$site', 'dfw') } as Partial<PanelProps<SimpleOptions>>;
    const { unmount } = renderWith(
      secondReadingsOnly('$site bps'),
      [series('dfw bps', [1, 2])],
      LoadingState.Done,
      extra
    );
    expect(notice()).toBeNull();
    unmount();
    renderWith(secondReadingsOnly('$site bps'), [series('atl bps', [1, 2])], LoadingState.Done, extra);
    expect(notice()).toHaveTextContent(NOT_THIS_MAP);
  });

  // Saved JSON is hand-editable. As in the panel, anything but a non-empty
  // string is no second reading, so it binds nothing.
  test('a second reading that is not a non-empty string binds nothing', () => {
    renderWith(secondReadingsOnly('', 42), [emptyPrometheusFrame('A')]);
    expect(notice()).toBeNull();
  });

  test('a link with first readings only reads as before (control)', () => {
    const firstOnly = () =>
      twoReadings((wm) => {
        delete wm.links[0].sides.A.secondaryQuery;
        delete wm.links[0].sides.Z.secondaryQuery;
      });
    const { unmount } = renderWith(firstOnly(), [series('tx', [10, 20])]);
    expect(notice()).toBeNull();
    unmount();
    const second = renderWith(firstOnly(), [series('bps-a', [1e9, 4e9])]);
    expect(notice()).toHaveTextContent(NOT_THIS_MAP);
    second.unmount();
    renderWith(firstOnly(), []);
    expect(notice()).toHaveTextContent(NO_DATA);
  });
});
