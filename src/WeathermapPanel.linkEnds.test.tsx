import React from 'react';
import { getDefaultRelativeTimeRange, LoadingState, PanelProps } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { Anchor, SimpleOptions, Weathermap } from 'types';
import { handleVersionedStateUpdates } from 'utils';
import { getData, theme } from 'testData';

// A link keeps a copy of each end node (link.nodes). Dragging a node on the
// canvas puts a new node in the map and leaves the copies where the node was,
// so code that read a copy's position worked from the old spot. Inserting a
// VIA did: it went in at the midpoint of where the ends had been.

let getSearchSpy: jest.SpyInstance | undefined;
afterEach(() => {
  getSearchSpy?.mockRestore();
  getSearchSpy = undefined;
});

const renderEditing = (weathermap: Weathermap) => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  const onOptionsChange = jest.fn();
  const timeRange = getDefaultRelativeTimeRange();
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange },
    timeRange,
    timeZone: 'utc',
    options: { weathermap },
    width: 600,
    height: 400,
    onOptionsChange,
  } as unknown as PanelProps<SimpleOptions>;
  render(<WeathermapPanel {...props} />);
  return onOptionsChange;
};

// Node A at (200, 300) and Node B at (400, 300), as saved after a drag: the
// link's copies still have the positions the nodes were dragged from.
const dragged = (): Weathermap => {
  const wm: Weathermap = JSON.parse(JSON.stringify(handleVersionedStateUpdates(getData(theme), theme)));
  wm.nodes[0].position = [200, 300];
  wm.nodes[1].position = [400, 300];
  wm.links[0].nodes[0].position = [0, 0];
  wm.links[0].nodes[1].position = [0, 100];
  return wm;
};

test('a VIA goes in at the midpoint of where the link ends are now', () => {
  const onOptionsChange = renderEditing(dragged());
  fireEvent.doubleClick(screen.getByTestId('link'));

  expect(onOptionsChange).toHaveBeenCalled();
  const out: Weathermap = onOptionsChange.mock.calls[onOptionsChange.mock.calls.length - 1][0].weathermap;
  const via = out.nodes.find((n) => n.isConnection)!;
  expect(via.position).toEqual([300, 300]);
});

// Control: a map whose copies are in step gets the same midpoint.
test('a map whose links are in step gets the same midpoint', () => {
  const wm = dragged();
  wm.links[0].nodes = [wm.nodes[0], wm.nodes[1]];
  const onOptionsChange = renderEditing(wm);
  fireEvent.doubleClick(screen.getByTestId('link'));

  const out: Weathermap = onOptionsChange.mock.calls[onOptionsChange.mock.calls.length - 1][0].weathermap;
  expect(out.nodes.find((n) => n.isConnection)!.position).toEqual([300, 300]);
});

// #722: where a link end goes on its node, and how big a node is drawn, both
// depend on the widest link at each of the node's anchors. Each was worked
// out by scanning every link of the map, for every link end and several
// times for every node, so a render read the links millions of times on a
// 1,000-node, 2,000-link map and took seconds. The strokes are indexed once
// per links array, so the reads per link stay the same however big the map.
describe('a render reads each link a fixed number of times, however many links the map has (#722)', () => {
  // `count` nodes in rows of ten, each joined to its right and lower
  // neighbours, with link ends that are the map's own node objects, as the
  // panel keeps them (a link with stale copies is replaced by a new object).
  const gridMap = (count: number): Weathermap => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    const template = wm.links[0];
    wm.nodes = Array.from({ length: count }, (_, i) => ({
      ...structuredClone(wm.nodes[0]),
      id: `n${i}`,
      label: `N${i}`,
      position: [40 + (i % 10) * 120, 40 + Math.floor(i / 10) * 80] as [number, number],
    }));
    wm.links = [];
    wm.nodes.forEach((node, i) => {
      for (const [j, a, z] of [
        [i + 1, Anchor.Right, Anchor.Left],
        [i + 10, Anchor.Bottom, Anchor.Top],
      ] as const) {
        if (j < count && (a === Anchor.Bottom || (i + 1) % 10 !== 0)) {
          const link = structuredClone(template);
          link.id = `l${wm.links.length}`;
          link.nodes = [node, wm.nodes[j]];
          link.sides.A.anchor = a;
          link.sides.Z.anchor = z;
          wm.links.push(link);
        }
      }
    });
    return wm;
  };
  const readsPerLink = (count: number) => {
    const wm = gridMap(count);
    let reads = 0;
    for (const link of wm.links) {
      const ends = link.nodes;
      Object.defineProperty(link, 'nodes', {
        get: () => {
          reads++;
          return ends;
        },
      });
    }
    const timeRange = getDefaultRelativeTimeRange();
    const props = {
      id: 1,
      data: { state: LoadingState.Done, series: [], timeRange },
      timeRange,
      timeZone: 'utc',
      options: { weathermap: wm },
      width: 1200,
      height: 800,
      onOptionsChange: jest.fn(),
    } as unknown as PanelProps<SimpleOptions>;
    const { unmount } = render(<WeathermapPanel {...props} />);
    unmount();
    return reads / wm.links.length;
  };

  test('the reads per link stay the same from 20 to 100 nodes', () => {
    const small = readsPerLink(20);
    const large = readsPerLink(100);
    expect(small).toBeLessThanOrEqual(24);
    expect(large).toBeLessThanOrEqual(small);
  });
});
