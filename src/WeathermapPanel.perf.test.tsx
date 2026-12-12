// #47/#48 (0753727): frame values are resolved once per data/mode change in a
// memo, not once per link and not again when only geometry changes (dragging a
// node re-renders on every mouse move). getValueSeries is the per-frame value
// resolver, so its call count measures that work. It is wrapped through a
// file-scoped module mock because jest.spyOn on an ES export is unreliable
// under @swc/jest; MapNode and LinkTooltipGraph import '../utils', which
// resolves to the same mocked module.
import React from 'react';
import {
  DataFrame,
  FieldType,
  getDefaultRelativeTimeRange,
  getFieldDisplayName,
  getTimeZone,
  LoadingState,
  PanelData,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { locationService } from '@grafana/runtime';
import { WeathermapPanel } from 'WeathermapPanel';
import { SimpleOptions, Weathermap } from 'types';
import { getData, theme } from 'testData';
import { generateBasicNode, getValueSeries, handleVersionedStateUpdates } from 'utils';

jest.mock('utils', () => {
  const actual = jest.requireActual('utils');
  return { ...actual, getValueSeries: jest.fn(actual.getValueSeries) };
});
const getValueSeriesMock = getValueSeries as jest.Mock;
// Every series name the panel works out goes through Grafana's
// getFieldDisplayName, so its call count is the panel's name resolution work.
jest.mock('@grafana/data', () => {
  const actual = jest.requireActual('@grafana/data');
  return { ...actual, getFieldDisplayName: jest.fn(actual.getFieldDisplayName) };
});
const displayNameMock = getFieldDisplayName as jest.Mock;

// Two narrow frames, one per link side, so every link reads both of them.
const frames = ['s1', 's2'].map((n, i) =>
  toDataFrame({
    refId: n,
    fields: [
      { name: 'Time', values: [1, 2] },
      { name: 'Value', values: [i, i], config: { displayNameFromDS: n } },
    ],
  })
);

// No node statusQuery: MapNode resolves frames for status itself, which would
// add a per-node (not per-link) count to the panel's own work.
const mapWithLinks = (count: number): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const link = wm.links[0];
  link.sides.A.query = 's1';
  link.sides.Z.query = 's2';
  wm.links = Array.from({ length: count }, (_, i) => ({ ...structuredClone(link), id: `l${i}` }));
  return wm;
};

const panelProps = (data: PanelData, weathermap: Weathermap) =>
  ({
    id: 1,
    data,
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap },
    transparent: false,
    width: 600,
    height: 400,
    fieldConfig: {},
    renderCounter: 1,
    title: 'T',
    eventBus: {},
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

describe('frame value resolution is not repeated per link or per geometry change (#47, #48)', () => {
  // #48 (0753727): values used to be resolved by scanning every frame inside
  // each link's draw, so the work grew with the number of links.
  test('the number of frame scans does not grow with the number of links', () => {
    const scansFor = (linkCount: number) => {
      const data = {
        state: LoadingState.Done,
        series: frames,
        timeRange: getDefaultRelativeTimeRange(),
      } as unknown as PanelData;
      getValueSeriesMock.mockClear();
      const { unmount } = render(<WeathermapPanel {...panelProps(data, mapWithLinks(linkCount))} />);
      unmount();
      return getValueSeriesMock.mock.calls.length;
    };
    // One resolve per frame for the whole render, however many links read it.
    expect(scansFor(1)).toBe(frames.length);
    expect(scansFor(20)).toBe(frames.length);
  });

  // #47 (0753727): moving a node changes only geometry, so the same `data`
  // object must not be re-resolved. Streaming keeps the #331 legacy-name
  // rebind (which runs on Done) out of the count.
  test('moving a node with unchanged data does not resolve frame values again', () => {
    const data = {
      state: LoadingState.Streaming,
      series: frames,
      timeRange: getDefaultRelativeTimeRange(),
    } as unknown as PanelData;
    const wm = mapWithLinks(1);
    const { rerender } = render(<WeathermapPanel {...panelProps(data, wm)} />);

    const moved: Weathermap = structuredClone(wm);
    moved.nodes[0].position = [moved.nodes[0].position[0] + 40, moved.nodes[0].position[1]];
    getValueSeriesMock.mockClear();
    rerender(<WeathermapPanel {...panelProps(data, moved)} />);
    expect(getValueSeriesMock).not.toHaveBeenCalled();
  });
});

// #553: the drawn nodes and links are state that the panel rebuilds when the
// options, data or drawn nodes change. Their useState initial values were
// built eagerly, so every render generated every link and node again and
// threw the result away, including every mouse move of a node drag. Template
// variables resolve through the panel's replaceVariables while a link or node
// is generated, so counting calls for one link query and one node label counts
// generations.
describe('a render rebuilds links and nodes only when what they are built from changes (#553)', () => {
  const LINK_QUERY = 'q-link';
  const NODE_LABEL = 'Node A';
  const probe = () => {
    const calls: string[] = [];
    const replaceVariables = (s: string) => {
      calls.push(s);
      return s;
    };
    return {
      replaceVariables,
      links: () => calls.filter((s) => s === LINK_QUERY).length,
      nodes: () => calls.filter((s) => s === NODE_LABEL).length,
      reset: () => (calls.length = 0),
    };
  };
  const props = (p: ReturnType<typeof probe>, width = 600) => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    wm.links[0].sides.A.query = LINK_QUERY;
    const data = {
      state: LoadingState.Done,
      series: [],
      timeRange: getDefaultRelativeTimeRange(),
    } as unknown as PanelData;
    return { ...panelProps(data, wm), width, replaceVariables: p.replaceVariables } as PanelProps<SimpleOptions>;
  };

  test('a render where only the panel width changes generates no link or node', () => {
    const p = probe();
    const first = props(p);
    const { rerender } = render(<WeathermapPanel {...first} />);
    p.reset();
    rerender(<WeathermapPanel {...{ ...first, width: 640 }} />);
    expect(p.links()).toBe(0);
    expect(p.nodes()).toBe(0);
  });

  test('each move of a node drag generates its links once', () => {
    const getSearch = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    try {
      const p = probe();
      render(<WeathermapPanel {...props(p)} />);
      const nodeA = screen.getByText('Node A').closest('g')!;
      fireEvent.mouseDown(nodeA, { clientX: 100, clientY: 100 });
      p.reset();
      const moves = 10;
      for (let i = 1; i <= moves; i++) {
        fireEvent.mouseMove(document, { clientX: 100 + 5 * i, clientY: 100 });
      }
      // The drag changes the drawn nodes, so the links are rebuilt on each
      // move, once; the drawn nodes themselves are moved, not regenerated.
      expect(p.links()).toBe(moves);
      expect(p.nodes()).toBe(0);
      fireEvent.mouseUp(document, { clientX: 150, clientY: 100 });
    } finally {
      getSearch.mockRestore();
    }
  });
});

// #722: a node's status looked for its series by working out the name of
// every series of every frame, for each node, and MapNode, the accessibility
// layer and zone roll-ups each ask. On a 1,000-node map with 5,000 series
// that was millions of display names per render, on every refresh and every
// mouse move. Names are worked out once per data snapshot, so the work grows
// with the number of series, not with nodes times series.
describe('node status does not work out every series name again for each node (#722)', () => {
  // `count` nodes, each with a status series of its own, one frame each.
  const statusMap = (count: number) => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    wm.links = [];
    wm.nodes = Array.from({ length: count }, (_, i) => ({
      ...generateBasicNode(`N${i}`, [40 + (i % 10) * 60, 40 + Math.floor(i / 10) * 40], theme),
      id: `n${i}`,
      statusQuery: `status ${i}`,
    }));
    const series = wm.nodes.map((_, i) =>
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'Time', values: [1, 2] },
          { name: 'Value', values: [1, 1], config: { displayNameFromDS: `status ${i}` } },
        ],
      })
    );
    return { wm, series };
  };
  const namesPerSeries = (count: number) => {
    const { wm, series } = statusMap(count);
    const data = { state: LoadingState.Done, series, timeRange: getDefaultRelativeTimeRange() } as unknown as PanelData;
    displayNameMock.mockClear();
    const { unmount } = render(<WeathermapPanel {...panelProps(data, wm)} />);
    unmount();
    return displayNameMock.mock.calls.length / series.length;
  };

  test('the names worked out per series stay the same from 10 to 80 nodes', () => {
    const small = namesPerSeries(10);
    const large = namesPerSeries(80);
    // A fixed number of passes over the data; before, one more per node.
    expect(small).toBeLessThanOrEqual(8);
    expect(large).toBeLessThanOrEqual(small);
  });

  test('each node still reads its own status series', () => {
    const { wm, series } = statusMap(3);
    series[1] = toDataFrame({
      refId: 'A',
      fields: [
        { name: 'Time', values: [1, 2] },
        { name: 'Value', values: [1, 0], config: { displayNameFromDS: 'status 1' } },
      ],
    });
    const data = { state: LoadingState.Done, series, timeRange: getDefaultRelativeTimeRange() } as unknown as PanelData;
    render(<WeathermapPanel {...panelProps(data, wm)} />);
    const downs = wm.nodes.map(
      (n) => screen.getByText(n.label!).closest('g')!.querySelector('rect')!.getAttribute('stroke') === '#ff0000'
    );
    expect(downs).toEqual([false, true, false]);
  });

  // Grafana can reuse data.series and change it in place (#707). The names
  // are kept with that array, so they must not go stale when its frames or
  // fields change: a node bound to a series that arrives that way reads it
  // on the next render, as it did when every render named every series.
  describe('a series added to a reused data.series array is found on the next render', () => {
    const isDown = (label: string) =>
      screen.getByText(label).closest('g')!.querySelector('rect')!.getAttribute('stroke') === '#ff0000';
    const statusField = (i: number) => ({
      name: 'Value',
      type: FieldType.number,
      values: [1, 1],
      config: { displayNameFromDS: `status ${i}` },
    });
    // Renders `series`, lets the task end (Grafana changes data in a task of
    // its own), changes the array in place, and renders it again.
    const renderChangedInPlace = async (wm: Weathermap, series: DataFrame[], change: () => void) => {
      const data = {
        state: LoadingState.Done,
        series,
        timeRange: getDefaultRelativeTimeRange(),
      } as unknown as PanelData;
      const { rerender } = render(<WeathermapPanel {...panelProps(data, wm)} />);
      expect(isDown('N2')).toBe(true);
      await act(async () => {});
      change();
      rerender(<WeathermapPanel {...panelProps({ ...data }, wm)} />);
    };

    test('a frame pushed into the array', async () => {
      const { wm, series } = statusMap(3);
      const arrived = series.pop()!;
      await renderChangedInPlace(wm, series, () => series.push(arrived));
      expect(isDown('N2')).toBe(false);
    });

    test('a frame taken out of the array', async () => {
      const { wm, series } = statusMap(3);
      const data = {
        state: LoadingState.Done,
        series,
        timeRange: getDefaultRelativeTimeRange(),
      } as unknown as PanelData;
      const { rerender } = render(<WeathermapPanel {...panelProps(data, wm)} />);
      expect(isDown('N2')).toBe(false);
      await act(async () => {});
      series.pop();
      rerender(<WeathermapPanel {...panelProps({ ...data }, wm)} />);
      expect(isDown('N2')).toBe(true);
    });

    test('a field added to a frame of the array', async () => {
      const { wm } = statusMap(3);
      const frame = toDataFrame({
        refId: 'A',
        fields: [{ name: 'Time', type: FieldType.time, values: [1, 2] }, statusField(0), statusField(1)],
      });
      await renderChangedInPlace(wm, [frame], () =>
        frame.fields.push(toDataFrame({ fields: [statusField(2)] }).fields[0])
      );
      expect(isDown('N2')).toBe(false);
    });
  });
});
