// #722: the last-seen times must not grow with every series name the panel
// has ever been sent.
//
// For a map that can draw missing data as Unknown (#568), the panel keeps the
// time of the latest real sample of each series in any response so far, so a
// series that stops reporting still says "No data since 14:32" after the
// samples themselves are gone from the data. It kept a time for every series
// name it had ever seen and never dropped one: on a dashboard whose series
// names change (pods, containers, interfaces that come and go, a legend that
// carries a changing label) the list grew for as long as the tab was open.
//
// It now keeps a time only for a series that is in the data just received,
// that something on the map is bound to, or that the open tooltip is about.
// The tests read the times the panel holds from React's own record of the
// component, so nothing is exported for them, and check what the tooltip
// says for the series the map uses: that must be as it was.
import React from 'react';
import { DataFrame, dateTime, FieldType, LoadingState, PanelData, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

// A hovered link's tooltip draws its graph; its hover plugin updates after
// the render, outside act(). Nothing here reads it. The theme hook counts
// its calls: the panel and the components it draws each call it once every
// time they render.
const mockThemeHook = { calls: 0 };
jest.mock('@grafana/ui', () => {
  const actual = jest.requireActual('@grafana/ui');
  return {
    ...actual,
    TooltipPlugin: () => null,
    useTheme2: () => {
      mockThemeHook.calls++;
      return actual.useTheme2();
    },
  };
});

// 14:00 to 15:00 UTC on one day, a sample every 8 minutes.
const BASE = Date.UTC(2026, 11, 11, 14, 0);
const min = (m: number) => BASE + m * 60_000;
const timeRange = { from: dateTime(min(0)), to: dateTime(min(60)), raw: { from: 'now-1h', to: 'now' } };
const UNTIL_1432 = [min(0), min(8), min(16), min(24), min(32)];
const UNTIL_1456 = [...UNTIL_1432, min(40), min(48), min(56)];

// What the map is bound to: two node status series, and a status series and
// a traffic series per side for the one link.
const BOUND = ['core-status', 'edge-status', 'link-status', 'link-out', 'link-in'];

type Missing = 'unknown' | 'down';

const mapWith = (missing: Missing, edit?: (wm: Weathermap) => void): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const [core, edge] = wm.nodes;
  core.label = 'Core';
  core.statusQuery = 'core-status';
  edge.label = 'Edge';
  edge.statusQuery = 'edge-status';
  const link = wm.links[0];
  link.statusQuery = 'link-status';
  link.sides.A = { ...link.sides.A, query: 'link-out', bandwidth: 100, dashboardLink: '' };
  link.sides.Z = { ...link.sides.Z, query: 'link-in', bandwidth: 100, dashboardLink: '' };
  (wm.settings as { missingData?: Missing }).missingData = missing;
  edit?.(wm);
  return wm;
};

// One frame per series, the way Prometheus and most data sources return
// them: its own time field, named by its display name.
const frame = (name: string, times: number[], value: number | null = 1): DataFrame =>
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', type: FieldType.time, values: times },
      { name: 'Value', type: FieldType.number, values: times.map(() => value), config: { displayNameFromDS: name } },
    ],
  });

// Series whose names are new in every update: `count` of them in update `n`.
const passing = (n: number, count: number) =>
  Array.from({ length: count }, (_, k) => frame(`pod-${n}-${k}`, UNTIL_1456));

const props = (wm: Weathermap, series: DataFrame[], more?: Partial<PanelProps<SimpleOptions>>) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, timeRange, series } as PanelData,
    timeRange,
    timeZone: 'utc',
    options: { weathermap: wm },
    width: 600,
    height: 600,
    onOptionsChange: jest.fn(),
    ...more,
  }) as unknown as PanelProps<SimpleOptions>;

// The last-seen times the panel holds, by series name. Read from React's
// record of the mounted panel (its hooks' state), where the one shaped
// { readFrom, times } is them. Fails loudly if React or the panel stops keeping
// them that way, rather than passing on nothing.
type Hook = { memoizedState: unknown; next: Hook | null };
type Fiber = { type: unknown; memoizedState: Hook | null; child: Fiber | null; sibling: Fiber | null };
const storedTimes = (container: HTMLElement): Map<string, number> => {
  const key = Object.keys(container).find((k) => k.startsWith('__reactContainer$'));
  if (!key) {
    throw new Error('React root not found on the container');
  }
  const host = (container as unknown as Record<string, { stateNode: { current: Fiber } }>)[key];
  const pending: Fiber[] = [host.stateNode.current];
  while (pending.length > 0) {
    const fiber = pending.pop()!;
    if (fiber.type === WeathermapPanel) {
      for (let hook = fiber.memoizedState; hook; hook = hook.next) {
        const state = hook.memoizedState as { readFrom?: unknown; times?: unknown } | null;
        if (state && typeof state === 'object' && 'readFrom' in state && state.times instanceof Map) {
          return state.times;
        }
      }
      throw new Error("the panel's last-seen times were not found in its state");
    }
    if (fiber.sibling) {
      pending.push(fiber.sibling);
    }
    if (fiber.child) {
      pending.push(fiber.child);
    }
  }
  throw new Error('WeathermapPanel is not mounted');
};
const storedNames = (container: HTMLElement) => Array.from(storedTimes(container).keys()).sort();

const halves = () => Array.from(screen.getAllByTestId('link')[0].querySelectorAll('polyline'));
const nodeGroup = (label: string) =>
  Array.from(document.querySelectorAll('svg[id^="nw-"] text'))
    .find((t) => t.textContent === label)!
    .closest('g')!;
const hoverLink = () => fireEvent.mouseMove(halves()[0], { clientX: 100, clientY: 150 });
const hoverNode = (label: string) => fireEvent.mouseMove(nodeGroup(label), { clientX: 100, clientY: 150 });
const rows = () => screen.getAllByTestId('weathermap-tooltip-no-data').map((r) => r.textContent);
const pills = () => screen.getAllByTestId('link-value-label').map((g) => g.textContent!.replace(/\s+/g, ' ').trim());

describe('series names that keep changing', () => {
  test('the stored times stay as many as the data and the map need, however many updates pass', () => {
    const wm = mapWith('unknown');
    const bound = BOUND.map((name) => frame(name, UNTIL_1456, 50));
    const { container, rerender } = render(<WeathermapPanel {...props(wm, [...bound, ...passing(0, 20)])} />);
    for (let n = 1; n <= 50; n++) {
      rerender(<WeathermapPanel {...props(wm, [...bound, ...passing(n, 20)])} />);
      // After every update, not only the last: the 5 bound and its own 20.
      expect(storedTimes(container).size).toBe(25);
    }
    // The last update is drawn: the guard against a test that renders nothing.
    expect(pills()).toEqual(['50 b/s', '50 b/s']);
    // 1,025 before: the 5 bound series and 20 new names from each of 51 updates.
    const expected = [...BOUND, ...Array.from({ length: 20 }, (_, k) => `pod-50-${k}`)].sort();
    expect(storedNames(container)).toEqual(expected);
    expect(storedTimes(container).get('pod-50-0')).toBe(min(56));
  });

  test('a series the map stopped using is forgotten once it has left the data too', () => {
    const { container, rerender } = render(
      <WeathermapPanel
        {...props(
          mapWith('unknown'),
          BOUND.map((name) => frame(name, UNTIL_1432))
        )}
      />
    );
    expect(storedNames(container)).toEqual([...BOUND].sort());
    // The link's status series is unbound and gone from the next response.
    const unbound = mapWith('unknown', (wm) => {
      delete wm.links[0].statusQuery;
    });
    const rest = BOUND.filter((name) => name !== 'link-status');
    rerender(
      <WeathermapPanel
        {...props(
          unbound,
          rest.map((name) => frame(name, UNTIL_1456))
        )}
      />
    );
    expect(storedNames(container)).toEqual([...rest].sort());
  });

  test('a map that shows missing data as Down keeps no times at all, as before', () => {
    const wm = mapWith('down');
    const { container, rerender } = render(<WeathermapPanel {...props(wm, passing(0, 5))} />);
    rerender(<WeathermapPanel {...props(wm, passing(1, 5))} />);
    expect(storedTimes(container).size).toBe(0);
  });
});

describe('a series the map is bound to keeps its time while it is gone', () => {
  test('one that disappears says since when through every update without it, and again after it came back', () => {
    const wm = mapWith('unknown');
    const { container, rerender } = render(
      <WeathermapPanel
        {...props(
          wm,
          BOUND.map((name) => frame(name, UNTIL_1432))
        )}
      />
    );
    // Gone from ten responses in a row, each with other series passing by.
    for (let n = 1; n <= 10; n++) {
      rerender(<WeathermapPanel {...props(wm, passing(n, 3))} />);
    }
    hoverLink();
    expect(rows()).toEqual([
      'Status: No data since 14:32',
      'at Core: No data since 14:32',
      'at Edge: No data since 14:32',
    ]);
    fireEvent.mouseOut(halves()[0]);
    hoverNode('Edge');
    expect(rows()).toEqual(['Status: No data since 14:32']);
    fireEvent.mouseOut(nodeGroup('Edge'));
    expect(BOUND.map((name) => storedTimes(container).get(name))).toEqual(BOUND.map(() => min(32)));

    // Back, with samples up to 14:56: nothing is unknown.
    rerender(
      <WeathermapPanel
        {...props(
          wm,
          BOUND.map((name) => frame(name, UNTIL_1456, 50))
        )}
      />
    );
    expect(pills()).toEqual(['50 b/s', '50 b/s']);
    hoverLink();
    expect(screen.queryAllByTestId('weathermap-tooltip-no-data')).toEqual([]);
    fireEvent.mouseOut(halves()[0]);

    // Gone again: since the later sample now.
    for (let n = 11; n <= 15; n++) {
      rerender(<WeathermapPanel {...props(wm, passing(n, 3))} />);
    }
    hoverLink();
    expect(rows()).toEqual([
      'Status: No data since 14:56',
      'at Core: No data since 14:56',
      'at Edge: No data since 14:56',
    ]);
  });

  test('a data source that is down for many refreshes: still since its last sample', () => {
    const wm = mapWith('unknown');
    const { rerender } = render(
      <WeathermapPanel
        {...props(
          wm,
          BOUND.map((name) => frame(name, UNTIL_1432))
        )}
      />
    );
    for (let n = 1; n <= 10; n++) {
      rerender(
        <WeathermapPanel
          {...props(wm, [], {
            data: {
              state: LoadingState.Error,
              errors: [{ refId: 'A', message: 'dial tcp: connection refused' }],
              series: [],
              timeRange,
            } as unknown as PanelData,
          })}
        />
      );
    }
    hoverLink();
    expect(rows()).toEqual([
      'Status: No data since 14:32',
      'at Core: No data since 14:32',
      'at Edge: No data since 14:32',
    ]);
  });

  test('every kind of binding keeps its time, with template variables resolved as the map resolves them', () => {
    // Node status (one through a variable) and a node tooltip metric; link
    // status, and per side the traffic, second reading and bandwidth series;
    // a link tooltip metric with a series per side.
    const wm = mapWith('unknown', (m) => {
      m.nodes[1].statusQuery = '$site-status';
      m.nodes[0].tooltipMetrics = [{ label: 'CPU', query: 'core-cpu' }];
      const link = m.links[0];
      link.sides.A = { ...link.sides.A, secondaryQuery: 'out-power', bandwidthQuery: 'out-capacity' };
      link.sides.Z = { ...link.sides.Z, secondaryQuery: 'in-power', bandwidthQuery: '$site-capacity' };
      link.tooltipMetrics = [{ label: 'Errors', queryA: 'errors-out', queryZ: 'errors-in' }];
    });
    const all = [
      ...BOUND,
      'core-cpu',
      'out-power',
      'out-capacity',
      'in-power',
      'edge-capacity',
      'errors-out',
      'errors-in',
    ].sort();
    const replaceVariables = (s: string) => s.replace('$site', 'edge');
    const { container, rerender } = render(
      <WeathermapPanel
        {...props(
          wm,
          all.map((name) => frame(name, UNTIL_1432)),
          { replaceVariables }
        )}
      />
    );
    for (let n = 1; n <= 5; n++) {
      rerender(<WeathermapPanel {...props(wm, passing(n, 2), { replaceVariables })} />);
    }
    expect(storedNames(container)).toEqual([...all, 'pod-5-0', 'pod-5-1'].sort());
    expect(all.map((name) => storedTimes(container).get(name))).toEqual(all.map(() => min(32)));
  });

  test('a series in the data that nothing is bound to keeps its time while its samples are empty', () => {
    // "spare" reports up to 14:32, then comes back empty, and only then does
    // the map bind a node's status to it: the map saw 14:32.
    const wm = mapWith('unknown');
    const bound = BOUND.map((name) => frame(name, UNTIL_1456));
    const { rerender } = render(<WeathermapPanel {...props(wm, [...bound, frame('spare', UNTIL_1432)])} />);
    for (let n = 1; n <= 5; n++) {
      rerender(<WeathermapPanel {...props(wm, [...bound, frame('spare', UNTIL_1456, null)])} />);
    }
    const rebound = mapWith('unknown', (m) => {
      m.nodes[1].statusQuery = 'spare';
    });
    rerender(<WeathermapPanel {...props(rebound, [...bound, frame('spare', UNTIL_1456, null)])} />);
    hoverNode('Edge');
    expect(rows()).toEqual(['Status: No data since 14:32']);
  });
});

// The times are read once per data update. The panel knows the update it
// last read by holding it weakly, so that it is not kept in memory while the
// option is off (#722), and so still knows it when the option comes back on:
// the times must not be read again, and dropped for what is unbound at that
// moment, in the middle of a run of edits.
describe('edits in the panel editor, with no new data between them', () => {
  // The link's three series, unbound.
  const unbind = (wm: Weathermap) => {
    const link = wm.links[0];
    delete link.statusQuery;
    link.sides.A = { ...link.sides.A, query: undefined };
    link.sides.Z = { ...link.sides.Z, query: undefined };
  };
  const since = ['Status: No data since 14:32', 'at Core: No data since 14:32', 'at Edge: No data since 14:32'];
  // The response after the data source died: nothing of the map's in it. One
  // object, as the panel is given while the editor is open and nothing
  // refreshes.
  const died = (): Partial<PanelProps<SimpleOptions>> => ({
    data: { state: LoadingState.Done, timeRange, series: passing(1, 3) } as PanelData,
  });
  const seenUntil1432 = () =>
    render(
      <WeathermapPanel
        {...props(
          mapWith('unknown'),
          BOUND.map((name) => frame(name, UNTIL_1432))
        )}
      />
    );

  test('missing data set to Down, the link unbound, back to Unknown, the link bound again: still since when', () => {
    const { container, rerender } = seenUntil1432();
    const snapshot = died();
    const edits: Weathermap[] = [
      mapWith('unknown'),
      mapWith('down'),
      mapWith('down', unbind),
      mapWith('unknown', unbind),
      mapWith('unknown'),
    ];
    edits.forEach((wm) => rerender(<WeathermapPanel {...props(wm, [], snapshot)} />));
    hoverLink();
    expect(rows()).toEqual(since);
    expect(BOUND.map((name) => storedTimes(container).get(name))).toEqual(BOUND.map(() => min(32)));
  });

  test('the link unbound and bound again with the option on throughout: the same', () => {
    const { rerender } = seenUntil1432();
    const snapshot = died();
    [mapWith('unknown'), mapWith('unknown', unbind), mapWith('unknown')].forEach((wm) =>
      rerender(<WeathermapPanel {...props(wm, [], snapshot)} />)
    );
    hoverLink();
    expect(rows()).toEqual(since);
  });

  test('a refresh while the link is unbound and the option off: its times go, as with the option on', () => {
    // Only the same data update keeps them. With new data the times are read
    // again when the option comes back, and a series that is neither in the
    // data nor bound has none to say.
    const { container, rerender } = seenUntil1432();
    const snapshot = died();
    rerender(<WeathermapPanel {...props(mapWith('unknown'), [], snapshot)} />);
    rerender(<WeathermapPanel {...props(mapWith('down', unbind), [], snapshot)} />);
    const refreshed = died();
    rerender(<WeathermapPanel {...props(mapWith('down', unbind), [], refreshed)} />);
    rerender(<WeathermapPanel {...props(mapWith('unknown', unbind), [], refreshed)} />);
    rerender(<WeathermapPanel {...props(mapWith('unknown'), [], refreshed)} />);
    expect(storedNames(container)).toEqual(['core-status', 'edge-status', 'pod-1-0', 'pod-1-1', 'pod-1-2']);
    hoverLink();
    expect(rows()).toEqual([
      'Status: No data in the selected range',
      'at Core: No data in the selected range',
      'at Edge: No data in the selected range',
    ]);
  });
});

describe('the tooltip that is open', () => {
  test('goes on saying since when, although the map it was opened on has changed and new data came', () => {
    const { rerender } = render(
      <WeathermapPanel
        {...props(
          mapWith('unknown'),
          BOUND.map((name) => frame(name, UNTIL_1432))
        )}
      />
    );
    rerender(<WeathermapPanel {...props(mapWith('unknown'), passing(1, 3))} />);
    hoverLink();
    const since = ['Status: No data since 14:32', 'at Core: No data since 14:32', 'at Edge: No data since 14:32'];
    expect(rows()).toEqual(since);
    // The link is bound to other series now, and two more responses come.
    const other = mapWith('unknown', (wm) => {
      const link = wm.links[0];
      link.statusQuery = 'other-status';
      link.sides.A = { ...link.sides.A, query: 'other-out' };
      link.sides.Z = { ...link.sides.Z, query: 'other-in' };
    });
    rerender(<WeathermapPanel {...props(other, passing(2, 3))} />);
    rerender(<WeathermapPanel {...props(other, passing(3, 3))} />);
    expect(rows()).toEqual(since);
  });

  test('of a node, the same', () => {
    const { rerender } = render(
      <WeathermapPanel
        {...props(
          mapWith('unknown'),
          BOUND.map((name) => frame(name, UNTIL_1432))
        )}
      />
    );
    rerender(<WeathermapPanel {...props(mapWith('unknown'), passing(1, 3))} />);
    hoverNode('Edge');
    expect(rows()).toEqual(['Status: No data since 14:32']);
    const other = mapWith('unknown', (wm) => {
      wm.nodes[1].statusQuery = 'other-status';
    });
    rerender(<WeathermapPanel {...props(other, passing(2, 3))} />);
    rerender(<WeathermapPanel {...props(other, passing(3, 3))} />);
    expect(rows()).toEqual(['Status: No data since 14:32']);
  });
});

describe('dropping times costs no render', () => {
  test('an update that drops names renders the panel as often as one that drops none', () => {
    const wm = mapWith('unknown');
    const bound = BOUND.map((name) => frame(name, UNTIL_1456, 50));
    const same = frame('pod-same', UNTIL_1456);
    const { container, rerender } = render(<WeathermapPanel {...props(wm, [...bound, same, ...passing(0, 20)])} />);
    const rendersFor = (series: DataFrame[]) => {
      const before = mockThemeHook.calls;
      rerender(<WeathermapPanel {...props(wm, series)} />);
      return mockThemeHook.calls - before;
    };
    // Twenty names leave and none comes: twenty times to drop.
    const dropping = rendersFor([...bound, same]);
    expect(storedNames(container)).toEqual([...BOUND, 'pod-same'].sort());
    // The same series again in a new response: nothing to drop.
    const keeping = rendersFor([...bound, same]);
    // The panel and each component it draws call the hook once a render:
    // twice at least, then. (The panel itself rendered twice for new data
    // before #722: it set the times as state while rendering, and React ran
    // it again. WeathermapPanel.singlePass.test.tsx counts its passes.)
    expect(keeping).toBeGreaterThanOrEqual(2);
    expect(dropping).toBe(keeping);
  });
});
