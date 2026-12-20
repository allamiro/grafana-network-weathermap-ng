// #722: a data refresh, and a move of a drag in the editor, run the panel
// once.
//
// The drawn nodes and links were state that the panel set while rendering,
// and so were the "last seen" times of a map that can show Unknown. React
// answers a state change made in a render by throwing that pass away and
// running the component again, so every refresh and every move of a drag ran
// the whole panel twice: the links were built once, but the zones were laid
// out, the down markers placed and the boxes the labels keep clear of
// measured two times. On a 500-node map with zones that was a quarter of the
// time of a refresh.
//
// They are worked out while rendering now (useMemo), and a drag is kept as
// the positions it has put nodes at, on top of the saved ones. The first
// describe counts the heavy steps and wants each exactly once; the others
// hold what a drag did before, and what a drag does when a refresh arrives in
// the middle of it.
import React, { StrictMode } from 'react';
import {
  DataFrame,
  dateTime,
  FieldType,
  getTimeZone,
  LoadingState,
  PanelData,
  PanelProps,
  TimeRange,
  toDataFrame,
} from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { Anchor, SimpleOptions, Weathermap } from 'types';
import { getData, theme } from 'testData';
import {
  generateBasicLink,
  generateBasicNode,
  handleVersionedStateUpdates,
  isLayerVisible,
  labelHitsBoxes,
} from 'utils';
import { layoutZones } from 'zones';
import { boxIndex } from 'labelGrowth';

// Each counter is a wrapped module export, as in the scale budgets
// (jest.spyOn on an ES export is unreliable under @swc/jest).
jest.mock('utils', () => {
  const actual = jest.requireActual('utils');
  return {
    ...actual,
    isLayerVisible: jest.fn(actual.isLayerVisible),
    labelHitsBoxes: jest.fn(actual.labelHitsBoxes),
  };
});
jest.mock('zones', () => {
  const actual = jest.requireActual('zones');
  return { ...actual, layoutZones: jest.fn(actual.layoutZones) };
});
jest.mock('labelGrowth', () => {
  const actual = jest.requireActual('labelGrowth');
  return { ...actual, boxIndex: jest.fn(actual.boxIndex) };
});
// The tooltip graph is Grafana's uPlot chart: not what is counted here.
jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TimeSeries: jest.fn(() => null),
}));

const HOUR: TimeRange = { from: dateTime(0), to: dateTime(3_600_000), raw: { from: 'now-1h', to: 'now' } };

// Three nodes, two links and a zone round two of the nodes. The first link
// is down (its status series reads 0), so it has ✕ badges to place.
const LINK_PROBE = 'https://example.com/link-probe';
const NODE_PROBE = 'https://example.com/node-probe';
const map = (edit?: (wm: Weathermap) => void): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const [a, b] = wm.nodes;
  a.id = 'a';
  b.id = 'b';
  const c = { ...generateBasicNode('Node C', [300, 450], theme), id: 'c' };
  b.anchors[Anchor.Right].numLinks = 1;
  c.anchors[Anchor.Left].numLinks = 1;
  wm.nodes.push(c);
  const [ab] = wm.links;
  ab.nodes = [a, b];
  ab.statusQuery = 'ab-status';
  ab.sides.A = { ...ab.sides.A, query: 'ab-out', bandwidth: 100, dashboardLink: LINK_PROBE };
  ab.sides.Z = { ...ab.sides.Z, query: 'ab-in', bandwidth: 100, dashboardLink: '' };
  const bc = { ...generateBasicLink([b, c]), id: 'nw-link-1' };
  bc.sides.A = { ...bc.sides.A, query: 'bc-out', bandwidth: 100 };
  bc.sides.Z = { ...bc.sides.Z, query: 'bc-in', bandwidth: 100 };
  wm.links.push(bc);
  a.dashboardLink = NODE_PROBE;
  wm.zones = [{ id: 'zone-1', label: 'Zone one', nodes: ['a', 'b'] }];
  edit?.(wm);
  return handleVersionedStateUpdates(wm, theme);
};

const frame = (name: string, values: number[]): DataFrame =>
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', type: FieldType.time, values: values.map((_, i) => 600_000 * (i + 1)) },
      { name: 'Value', type: FieldType.number, values, config: { displayNameFromDS: name } },
    ],
  });
// A data update: `tick` changes every traffic value, as a refresh does.
const update = (tick: number, without: string[] = []): PanelData =>
  ({
    state: LoadingState.Done,
    series: [
      frame('ab-status', [0, 0]),
      frame('ab-out', [10 + tick, 20 + tick]),
      frame('ab-in', [30 + tick, 40 + tick]),
      frame('bc-out', [50 + tick, 60 + tick]),
      frame('bc-in', [70 + tick, 80 + tick]),
    ].filter((f) => !without.includes(f.fields[1].config.displayNameFromDS!)),
    timeRange: HOUR,
  }) as unknown as PanelData;

// Template variables resolve through replaceVariables while a link or node
// is generated, so the calls for one link's and one node's drill-down link
// count the times all of them were built (as in #553's test).
const resolved: string[] = [];
let site = 'ams';
const replaceVariables = (s: string) => {
  resolved.push(s);
  return s.replace('$site', site);
};

// The panel's props for one options object: Grafana hands the panel the same
// options on every refresh, and a new object only when they change.
const propsOf = (options: SimpleOptions, data: PanelData, more?: Partial<PanelProps<SimpleOptions>>) =>
  ({
    id: 1,
    data,
    timeRange: HOUR,
    timeZone: getTimeZone(),
    options,
    width: 600,
    height: 400,
    replaceVariables,
    onOptionsChange: jest.fn(),
    ...more,
  }) as unknown as PanelProps<SimpleOptions>;

interface Work {
  /** Passes of the panel's body. */
  passes: number;
  linkBuilds: number;
  nodeBuilds: number;
  zoneLayouts: number;
  /** Times the down link's ✕ badges were placed. */
  downMarkers: number;
  /** Times the nodes' boxes, which every label keeps clear of, were indexed. */
  nodeBoxes: number;
}
const NODES = 3;
const counting = (run: () => void): Work => {
  resolved.length = 0;
  [isLayerVisible, labelHitsBoxes, layoutZones, boxIndex].forEach((fn) => (fn as jest.Mock).mockClear());
  run();
  // A ✕ badge is tested as a square, and each placement of a link's badges
  // makes the square it tests them with: one square, one placement.
  const badgeSquares = new Set(
    (labelHitsBoxes as jest.Mock).mock.calls.map((c) => c[1]).filter((half) => half.hw === half.hh)
  );
  return {
    // The panel body asks once per pass whether value labels are visible.
    passes: (isLayerVisible as jest.Mock).mock.calls.filter((c) => c[1] === 'valueLabels').length,
    linkBuilds: resolved.filter((s) => s === LINK_PROBE).length,
    nodeBuilds: resolved.filter((s) => s === NODE_PROBE).length,
    zoneLayouts: (layoutZones as jest.Mock).mock.calls.length,
    downMarkers: badgeSquares.size,
    // Each node is one box, and no other list of boxes here is three long
    // (four value labels, nine badges).
    nodeBoxes: (boxIndex as jest.Mock).mock.calls.filter((c) => c[0].length === NODES).length,
  };
};
const ONCE: Work = {
  passes: 1,
  linkBuilds: 1,
  nodeBuilds: 1,
  zoneLayouts: 1,
  downMarkers: 1,
  nodeBoxes: 1,
};

let getSearch: jest.SpyInstance | undefined;
const enterEditMode = () => {
  getSearch = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
};
afterEach(() => {
  getSearch?.mockRestore();
  getSearch = undefined;
  site = 'ams';
});

// jsdom's PointerEvent does not carry MouseEvent's fields, so pointer
// gestures are sent as MouseEvents (as in the polyline tests).
const firePointer = (el: Element, type: string, opts: MouseEventInit = {}) =>
  fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...opts }));

const nodeGroup = (label: string) => screen.getByText(label, { selector: 'svg[id^="nw-"] text' }).closest('g')!;
const nodeAt = (label: string): [number, number] => {
  const [, x, y] = /translate\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/.exec(nodeGroup(label).getAttribute('transform')!)!;
  return [Number(x), Number(y)];
};
// The points of each half of a link's line.
const linkLine = (index: number) =>
  Array.from(screen.getAllByTestId('link')[index].querySelectorAll('polyline')).map((p) => p.getAttribute('points'));
// The value labels of one link: at its A end and at its Z end. Every link's A
// label is drawn before any Z label.
const pills = (link = 0) => {
  const all = screen.getAllByTestId('link-value-label').map((g) => g.textContent!.replace(/\s+/g, ' ').trim());
  return [all[link], all[all.length / 2 + link]];
};
const savedBy = (onOptionsChange: unknown): Weathermap => {
  const calls = (onOptionsChange as jest.Mock).mock.calls;
  return calls[calls.length - 1][0].weathermap;
};

describe('the panel runs once, and each heavy step once (#722)', () => {
  test('the map the counts are of draws what is counted', () => {
    render(<WeathermapPanel {...propsOf({ weathermap: map() }, update(0))} />);
    expect(screen.getAllByTestId('link')).toHaveLength(2);
    expect(screen.getAllByTestId('zone')).toHaveLength(1);
    expect(screen.getAllByTestId('link-value-label')).toHaveLength(4);
    // The down link's badges: three ✕ on its line.
    expect(screen.getAllByTestId('link-down-marker').length).toBeGreaterThanOrEqual(3);
  });

  test('the first render', () => {
    const first = counting(() => {
      render(<WeathermapPanel {...propsOf({ weathermap: map() }, update(0))} />);
    });
    expect(first).toEqual(ONCE);
  });

  test('a data refresh', () => {
    const options = { weathermap: map() };
    const { rerender } = render(<WeathermapPanel {...propsOf(options, update(0))} />);
    for (let tick = 1; tick <= 3; tick++) {
      const refresh = counting(() => rerender(<WeathermapPanel {...propsOf(options, update(tick))} />));
      expect(refresh).toEqual(ONCE);
    }
    // The last update is drawn: the first link is down, the second reads it.
    expect(pills(0)).toEqual(['DOWN', 'DOWN']);
    expect(pills(1)).toEqual(['63 b/s', '83 b/s']);
  });

  test('a data refresh of a map that can show missing data as Unknown', () => {
    const options = {
      weathermap: map((wm) => {
        (wm.settings as { missingData?: string }).missingData = 'unknown';
      }),
    };
    const { rerender } = render(<WeathermapPanel {...propsOf(options, update(0))} />);
    // The second link's series stop coming: it is drawn as unknown from then
    // on, and the times they were last seen at are read from every update.
    for (let tick = 1; tick <= 3; tick++) {
      const refresh = counting(() =>
        rerender(<WeathermapPanel {...propsOf(options, update(tick, ['bc-out', 'bc-in']))} />)
      );
      expect(refresh).toEqual(ONCE);
    }
    expect(pills(1)).toEqual(['no data', 'no data']);
    // And the times read in those single passes are the ones the tooltip has.
    fireEvent.mouseMove(screen.getAllByTestId('link')[1].querySelector('polyline')!, { clientX: 100, clientY: 150 });
    expect(screen.getAllByTestId('weathermap-tooltip-no-data').map((r) => r.textContent)).toEqual([
      'at Node B: No data since 00:20',
      'at Node C: No data since 00:20',
    ]);
  });

  test('new options with the same data (an edit in the editor)', () => {
    const { rerender } = render(<WeathermapPanel {...propsOf({ weathermap: map() }, update(0))} />);
    const data = update(1);
    rerender(<WeathermapPanel {...propsOf({ weathermap: map() }, data)} />);
    const edit = counting(() =>
      rerender(
        <WeathermapPanel
          {...propsOf(
            {
              weathermap: map((wm) => {
                wm.nodes[2].position = [320, 470];
              }),
            },
            data
          )}
        />
      )
    );
    expect(edit).toEqual(ONCE);
    expect(nodeAt('Node C')).toEqual([320, 470]);
  });

  test('a template variable that changes, with the same options and data', () => {
    const options = {
      weathermap: map((wm) => {
        wm.nodes[2].label = 'Node $site';
      }),
    };
    const data = update(0);
    const { rerender } = render(<WeathermapPanel {...propsOf(options, data)} />);
    expect(nodeAt('Node ams')).toEqual([300, 450]);
    site = 'fra';
    const change = counting(() => rerender(<WeathermapPanel {...propsOf(options, data)} />));
    expect(change).toEqual(ONCE);
    expect(nodeAt('Node fra')).toEqual([300, 450]);
  });

  test('a step of the Timeline Slider', () => {
    const options = {
      weathermap: map((wm) => {
        wm.settings.link.timeline = { enabled: true };
      }),
    };
    render(<WeathermapPanel {...propsOf(options, update(0), { timeZone: 'utc' })} />);
    expect(pills(1)).toEqual(['60 b/s', '80 b/s']);
    const step = counting(() => {
      // Home: the start of the range, before the second sample.
      fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home', keyCode: 36 });
    });
    // The values of that moment are drawn; the nodes are not built again.
    expect(step).toEqual({ ...ONCE, nodeBuilds: 0 });
    expect(screen.getByRole('slider').getAttribute('aria-valuenow')).toBe('0');
    expect(pills(1)).toEqual(['50 b/s', '70 b/s']);
  });

  test('each move of a node drag in the editor', () => {
    enterEditMode();
    render(<WeathermapPanel {...propsOf({ weathermap: map() }, update(0))} />);
    fireEvent.mouseDown(nodeGroup('Node A'), { clientX: 100, clientY: 100 });
    for (let i = 1; i <= 4; i++) {
      const move = counting(() => {
        fireEvent.mouseMove(document, { clientX: 100 + 10 * i, clientY: 100 });
      });
      // The links are built again for the moved node; the nodes are not.
      expect(move).toEqual({ ...ONCE, nodeBuilds: 0 });
    }
    // 40 px, at 1.5 map units a pixel.
    expect(nodeAt('Node A')).toEqual([260, 300]);
    fireEvent.mouseUp(document, { clientX: 140, clientY: 100 });
  });

  test('each move of a waypoint drag in the editor', () => {
    enterEditMode();
    const { container } = render(
      <WeathermapPanel
        {...propsOf(
          {
            weathermap: map((wm) => {
              wm.links[1].waypoints = [{ x: 460, y: 380 }];
            }),
          },
          update(0)
        )}
      />
    );
    const handle = () => container.querySelector('[data-testid="waypoint-handle"]')!;
    firePointer(handle(), 'pointerdown', { clientX: 100, clientY: 100 });
    for (let i = 1; i <= 3; i++) {
      const move = counting(() => {
        firePointer(handle(), 'pointermove', { clientX: 100 + 10 * i, clientY: 100 });
      });
      expect(move).toEqual({ ...ONCE, nodeBuilds: 0 });
    }
    expect(handle().getAttribute('cx')).toBe('505');
    firePointer(handle(), 'pointerup', { clientX: 130, clientY: 100 });
  });
});

// The two-node map of the other panel tests, its link bound to traffic.
const twoNodes = (): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.links[0].sides.A = { ...wm.links[0].sides.A, query: 'ab-out', bandwidth: 100 };
  wm.links[0].sides.Z = { ...wm.links[0].sides.Z, query: 'ab-in', bandwidth: 100 };
  return wm;
};

describe('a node drag in the editor', () => {
  // The panel in the editor, on a two-node map, with what the editor does
  // with a drop: `arrive` hands the panel new options.
  const inEditor = (edit?: (wm: Weathermap) => void) => {
    enterEditMode();
    const weathermap = twoNodes();
    edit?.(weathermap);
    const onOptionsChange = jest.fn();
    let options: SimpleOptions = { weathermap };
    let data = update(0);
    const draw = () => <WeathermapPanel {...propsOf(options, data, { onOptionsChange })} />;
    const { rerender } = render(draw());
    return {
      onOptionsChange,
      refresh: (tick: number) => {
        data = update(tick);
        rerender(draw());
      },
      arrive: (next: SimpleOptions) => {
        options = next;
        rerender(draw());
      },
    };
  };
  // Where the first link's A half starts, next to Node A.
  const linkStart = () =>
    linkLine(0)[0]!
      .trim()
      .split(/[\s,]+/)
      .slice(0, 2)
      .map(Number);

  test('moves the node by each move, and its link with it', () => {
    inEditor();
    expect(nodeAt('Node A')).toEqual([200, 300]);
    const start = linkStart();
    fireEvent.mouseDown(nodeGroup('Node A'), { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 140, clientY: 130 });
    // The map is 600 units wide in a 600 px panel that is 400 high: 1.5 units a pixel.
    expect(nodeAt('Node A')).toEqual([260, 345]);
    fireEvent.mouseMove(document, { clientX: 150, clientY: 130 });
    expect(nodeAt('Node A')).toEqual([275, 345]);
    expect(linkStart()).toEqual([start[0] + 75, start[1] + 45]);
    expect(nodeAt('Node B')).toEqual([400, 300]);
    fireEvent.mouseUp(document, { clientX: 150, clientY: 130 });
  });

  test('a data refresh in the middle of it leaves the node under the pointer, and the drop saves the whole drag', () => {
    // Before, a refresh built the nodes again from the saved options: the
    // node jumped back to where it was saved, the drag went on from there,
    // and the drop saved only the moves made after the refresh ([215, 300]).
    const { onOptionsChange, refresh } = inEditor();
    fireEvent.mouseDown(nodeGroup('Node A'), { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 140, clientY: 130 });
    const line = linkLine(0);
    refresh(1);
    expect(nodeAt('Node A')).toEqual([260, 345]);
    expect(linkLine(0)).toEqual(line);
    // The refresh itself is drawn.
    expect(pills()).toEqual(['21 b/s', '41 b/s']);
    fireEvent.mouseMove(document, { clientX: 150, clientY: 130 });
    expect(nodeAt('Node A')).toEqual([275, 345]);
    refresh(2);
    fireEvent.mouseUp(document, { clientX: 150, clientY: 130 });
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    expect(savedBy(onOptionsChange).nodes[0].position).toEqual([275, 345]);
    // Dropped, and still there after one more refresh, until the options come.
    refresh(3);
    expect(nodeAt('Node A')).toEqual([275, 345]);
  });

  test('the options that arrive after the drop are drawn as they are, and the next drag starts from them', () => {
    const { onOptionsChange, arrive } = inEditor();
    fireEvent.mouseDown(nodeGroup('Node A'), { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 140, clientY: 130 });
    fireEvent.mouseUp(document, { clientX: 140, clientY: 130 });
    const dropped = savedBy(onOptionsChange);
    expect(dropped.nodes[0].position).toEqual([260, 345]);
    // The editor hands back what it saved, which need not be where the node
    // was dropped (another edit, a discard): the options are what is drawn.
    const elsewhere: Weathermap = {
      ...dropped,
      nodes: dropped.nodes.map((n, i) => (i === 0 ? { ...n, position: [120, 200] } : n)),
    };
    arrive({ weathermap: elsewhere });
    expect(nodeAt('Node A')).toEqual([120, 200]);
    fireEvent.mouseDown(nodeGroup('Node A'), { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 110, clientY: 100 });
    expect(nodeAt('Node A')).toEqual([135, 200]);
    fireEvent.mouseUp(document, { clientX: 110, clientY: 100 });
    expect(savedBy(onOptionsChange).nodes[0].position).toEqual([135, 200]);
  });

  test('new options in the middle of it are drawn at once, and the drag goes on from them', () => {
    const { onOptionsChange, arrive } = inEditor();
    fireEvent.mouseDown(nodeGroup('Node A'), { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 140, clientY: 130 });
    expect(nodeAt('Node A')).toEqual([260, 345]);
    const edited = twoNodes();
    edited.nodes[0].position = [100, 100];
    edited.nodes[1].position = [500, 500];
    arrive({ weathermap: edited });
    expect(nodeAt('Node A')).toEqual([100, 100]);
    expect(nodeAt('Node B')).toEqual([500, 500]);
    fireEvent.mouseMove(document, { clientX: 150, clientY: 130 });
    expect(nodeAt('Node A')).toEqual([115, 100]);
    fireEvent.mouseUp(document, { clientX: 150, clientY: 130 });
    expect(savedBy(onOptionsChange).nodes.map((n) => n.position)).toEqual([
      [115, 100],
      [500, 500],
    ]);
  });

  test('new options in the middle of it and then the drop, with no move between: what the options hold is saved', () => {
    const { onOptionsChange, arrive } = inEditor();
    fireEvent.mouseDown(nodeGroup('Node A'), { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 140, clientY: 130 });
    const edited = twoNodes();
    edited.nodes[0].position = [100, 100];
    arrive({ weathermap: edited });
    fireEvent.mouseUp(document, { clientX: 140, clientY: 130 });
    // Not where the drag had put the node on the options before.
    expect(savedBy(onOptionsChange).nodes[0].position).toEqual([100, 100]);
    expect(nodeAt('Node A')).toEqual([100, 100]);
  });

  test('a second drag before the options have changed goes on from where the first one left the node', () => {
    const { onOptionsChange } = inEditor();
    fireEvent.mouseDown(nodeGroup('Node A'), { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 140, clientY: 130 });
    fireEvent.mouseUp(document, { clientX: 140, clientY: 130 });
    expect(nodeAt('Node A')).toEqual([260, 345]);
    fireEvent.mouseDown(nodeGroup('Node B'), { clientX: 300, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: 120 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: 120 });
    // Both nodes are where they were dropped.
    expect(nodeAt('Node A')).toEqual([260, 345]);
    expect(nodeAt('Node B')).toEqual([400, 330]);
    fireEvent.mouseDown(nodeGroup('Node A'), { clientX: 140, clientY: 130 });
    fireEvent.mouseMove(document, { clientX: 150, clientY: 130 });
    fireEvent.mouseUp(document, { clientX: 150, clientY: 130 });
    expect(savedBy(onOptionsChange).nodes[0].position).toEqual([275, 345]);
  });

  test('moves and a drop that arrive before the panel has drawn the first of them are all saved', () => {
    // On a big map a render takes longer than the gap between two mouse
    // events, so several moves, and the drop, can be handled before the
    // panel renders again. The drop saved the position of the last render
    // then, less the moves since.
    const { onOptionsChange } = inEditor();
    fireEvent.mouseDown(nodeGroup('Node A'), { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 110, clientY: 100 });
    expect(nodeAt('Node A')).toEqual([215, 300]);
    act(() => {
      const mouse = (type: string, clientX: number) =>
        document.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY: 100 }));
      mouse('mousemove', 120);
      mouse('mousemove', 140);
      mouse('mouseup', 140);
    });
    expect(savedBy(onOptionsChange).nodes[0].position).toEqual([260, 300]);
    expect(nodeAt('Node A')).toEqual([260, 300]);
  });

  test('with the grid on: drawn and saved on the grid, and moved by all the moves so far', () => {
    const { onOptionsChange } = inEditor((wm) => {
      wm.settings.panel.grid = { ...wm.settings.panel.grid, enabled: true, size: 20 };
    });
    fireEvent.mouseDown(nodeGroup('Node A'), { clientX: 100, clientY: 100 });
    // 6 px is 9 map units. The node is drawn on the next grid line up from
    // where the pointer has it: 209, 218 and 227 are drawn at 220, 220, 240.
    // (Moved from where it is drawn each time, it would be at 260; from where
    // it is saved, at 220.)
    const drawn = [106, 112, 118].map((clientX) => {
      fireEvent.mouseMove(document, { clientX, clientY: 100 });
      return nodeAt('Node A');
    });
    expect(drawn).toEqual([
      [220, 300],
      [220, 300],
      [240, 300],
    ]);
    fireEvent.mouseUp(document, { clientX: 118, clientY: 100 });
    expect(savedBy(onOptionsChange).nodes[0].position).toEqual([240, 300]);
  });

  test('the selected nodes move with the dragged one, each from its own place', () => {
    const { onOptionsChange } = inEditor();
    fireEvent.click(nodeGroup('Node B'), { ctrlKey: true });
    fireEvent.mouseDown(nodeGroup('Node A'), { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 110, clientY: 110 });
    fireEvent.mouseMove(document, { clientX: 120, clientY: 110 });
    expect(nodeAt('Node A')).toEqual([230, 315]);
    expect(nodeAt('Node B')).toEqual([430, 315]);
    fireEvent.mouseUp(document, { clientX: 120, clientY: 110 });
    expect(savedBy(onOptionsChange).nodes.map((n) => n.position)).toEqual([
      [230, 315],
      [430, 315],
    ]);
  });

  test('under StrictMode a move moves the node once', () => {
    // StrictMode runs a render, and what it works out, twice: a drag that is
    // worked out in the render moves the node twice as far.
    enterEditMode();
    const weathermap = twoNodes();
    render(
      <StrictMode>
        <WeathermapPanel {...propsOf({ weathermap }, update(0))} />
      </StrictMode>
    );
    fireEvent.mouseDown(nodeGroup('Node A'), { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 110, clientY: 100 });
    expect(nodeAt('Node A')).toEqual([215, 300]);
    fireEvent.mouseMove(document, { clientX: 120, clientY: 100 });
    expect(nodeAt('Node A')).toEqual([230, 300]);
    fireEvent.mouseUp(document, { clientX: 120, clientY: 100 });
  });
});

describe('a waypoint drag in the editor', () => {
  const SAVED = { x: 260, y: 200 };
  const inEditor = (edit?: (wm: Weathermap) => void, without: string[] = []) => {
    enterEditMode();
    const weathermap = twoNodes();
    weathermap.links[0].waypoints = [SAVED];
    edit?.(weathermap);
    const onOptionsChange = jest.fn();
    let options: SimpleOptions = { weathermap };
    let data = update(0, without);
    const draw = () => <WeathermapPanel {...propsOf(options, data, { onOptionsChange })} />;
    const { container, rerender } = render(draw());
    return {
      onOptionsChange,
      handle: () => container.querySelector('[data-testid="waypoint-handle"]')!,
      refresh: (tick: number, gone: string[] = []) => {
        data = update(tick, gone);
        rerender(draw());
      },
      arrive: (next: SimpleOptions) => {
        options = next;
        rerender(draw());
      },
    };
  };
  const handleAt = (handle: Element) => [Number(handle.getAttribute('cx')), Number(handle.getAttribute('cy'))];
  // The link's line, and whether it bends at `p`: a waypoint is a point of
  // one of its halves.
  const through = () => linkLine(0).join(' | ');
  const bendsAt = (p: { x: number; y: number }) => through().includes(`${p.x},${p.y}`);

  test('draws the line through the waypoint as it is dragged, and saves it once, on release', () => {
    const { onOptionsChange, handle } = inEditor();
    expect(bendsAt(SAVED)).toBe(true);
    const saved = through();
    firePointer(handle(), 'pointerdown', { clientX: 100, clientY: 100 });
    firePointer(handle(), 'pointermove', { clientX: 120, clientY: 90 });
    expect(handleAt(handle())).toEqual([290, 185]);
    const dragged = through();
    expect(dragged).not.toBe(saved);
    expect(bendsAt(SAVED)).toBe(false);
    expect(onOptionsChange).not.toHaveBeenCalled();
    firePointer(handle(), 'pointerup', { clientX: 120, clientY: 90 });
    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    expect(savedBy(onOptionsChange).links[0].waypoints).toEqual([{ x: 290, y: 185 }]);
    // Until the saved options arrive the line stays where it was dropped.
    expect(through()).toBe(dragged);
    expect(handleAt(handle())).toEqual([290, 185]);
  });

  test('a data refresh in the middle of it leaves the line through the dragged waypoint', () => {
    // Before, a refresh drew the line through the saved waypoint again, with
    // the handle left where it was dragged to, until the next move.
    const { onOptionsChange, handle, refresh } = inEditor();
    firePointer(handle(), 'pointerdown', { clientX: 100, clientY: 100 });
    firePointer(handle(), 'pointermove', { clientX: 120, clientY: 90 });
    const dragged = through();
    refresh(1);
    expect(through()).toBe(dragged);
    expect(handleAt(handle())).toEqual([290, 185]);
    expect(pills()).toEqual(['21 b/s', '41 b/s']);
    firePointer(handle(), 'pointermove', { clientX: 130, clientY: 90 });
    expect(handleAt(handle())).toEqual([305, 185]);
    firePointer(handle(), 'pointerup', { clientX: 130, clientY: 90 });
    expect(savedBy(onOptionsChange).links[0].waypoints).toEqual([{ x: 305, y: 185 }]);
  });

  // The line drawn through a dragged waypoint is built with what has a
  // reading (hasReading), as the saved one is: with Missing Data Shows As on
  // Unknown, a series with no reading reads "no data" while a waypoint is
  // dragged, on the dragged link and every other one. Without it, a missing
  // series read n/a as soon as the drag moved, and, now that the dragged line
  // stays through a refresh, after any refresh until the drop.
  test('a series missing before it reads "no data" while the waypoint is dragged', () => {
    const { handle } = inEditor(
      (wm) => {
        wm.settings.missingData = 'unknown';
      },
      ['ab-in']
    );
    expect(pills()).toEqual(['20 b/s', 'no data']);
    firePointer(handle(), 'pointerdown', { clientX: 100, clientY: 100 });
    firePointer(handle(), 'pointermove', { clientX: 120, clientY: 90 });
    expect(pills()).toEqual(['20 b/s', 'no data']);
    firePointer(handle(), 'pointerup', { clientX: 120, clientY: 90 });
  });

  test('a series that goes missing in the middle of it reads "no data" until the drop', () => {
    const { handle, refresh } = inEditor((wm) => {
      wm.settings.missingData = 'unknown';
    });
    firePointer(handle(), 'pointerdown', { clientX: 100, clientY: 100 });
    firePointer(handle(), 'pointermove', { clientX: 120, clientY: 90 });
    const dragged = through();
    refresh(1, ['ab-in']);
    expect(through()).toBe(dragged);
    expect(pills()).toEqual(['21 b/s', 'no data']);
    firePointer(handle(), 'pointermove', { clientX: 130, clientY: 90 });
    expect(pills()).toEqual(['21 b/s', 'no data']);
    firePointer(handle(), 'pointerup', { clientX: 130, clientY: 90 });
  });

  test('a canceled drag goes back to the saved line and saves nothing', () => {
    const { onOptionsChange, handle } = inEditor();
    const saved = through();
    firePointer(handle(), 'pointerdown', { clientX: 100, clientY: 100 });
    firePointer(handle(), 'pointermove', { clientX: 140, clientY: 80 });
    expect(through()).not.toBe(saved);
    firePointer(handle(), 'pointercancel');
    expect(through()).toBe(saved);
    expect(handleAt(handle())).toEqual([SAVED.x, SAVED.y]);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('the options that arrive after the release are drawn as they are', () => {
    const { onOptionsChange, handle, arrive } = inEditor();
    firePointer(handle(), 'pointerdown', { clientX: 100, clientY: 100 });
    firePointer(handle(), 'pointermove', { clientX: 120, clientY: 90 });
    firePointer(handle(), 'pointerup', { clientX: 120, clientY: 90 });
    const released = savedBy(onOptionsChange);
    const elsewhere: Weathermap = {
      ...released,
      links: released.links.map((l, i) => (i === 0 ? { ...l, waypoints: [{ x: 250, y: 400 }] } : l)),
    };
    arrive({ weathermap: elsewhere });
    expect(bendsAt({ x: 250, y: 400 })).toBe(true);
    expect(handleAt(handle())).toEqual([250, 400]);
  });
});
