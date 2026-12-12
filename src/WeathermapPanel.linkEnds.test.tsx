import React from 'react';
import { getDefaultRelativeTimeRange, LoadingState, PanelProps } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { SimpleOptions, Weathermap } from 'types';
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
