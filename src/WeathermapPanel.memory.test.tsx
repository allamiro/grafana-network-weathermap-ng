// #722: a panel on a dashboard that refreshes must let go of the data it has
// drawn. The drawn links' state holds the inputs they were built from, and
// those included hasReading (which series have a reading), a function made
// inside the render. A function made in a render keeps that render's whole
// scope alive, so each render's scope held the previous render's, and every
// data update stayed in memory: 45 MB a refresh on a 500-node map, until the
// browser tab ran out of memory on a NOC wall. The test also fails if any
// other such function (valueWithMode, say) goes into that state, or if a
// per-update cache holds its data strongly.
import React from 'react';
import { setFlagsFromString } from 'v8';
import { runInNewContext } from 'vm';
import {
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelData,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { act, render } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { SimpleOptions } from 'types';
import { getData, theme } from 'testData';
import { handleVersionedStateUpdates } from 'utils';

// Garbage collection on demand: what a page does on its own, given time.
setFlagsFromString('--expose-gc');
const gc: () => void = runInNewContext('gc');

const update = (n: number): PanelData =>
  ({
    state: LoadingState.Done,
    series: [
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'Time', type: FieldType.time, values: [1, 2] },
          { name: 'out', type: FieldType.number, values: [n, n + 1] },
          { name: 'in', type: FieldType.number, values: [n + 2, n + 3] },
        ],
      }),
    ],
    timeRange: getDefaultRelativeTimeRange(),
  }) as unknown as PanelData;

const props = (data: PanelData, weathermap: SimpleOptions['weathermap']) =>
  ({
    id: 1,
    data,
    timeRange: data.timeRange,
    timeZone: getTimeZone(),
    options: { weathermap },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

// The watched frames still alive after a full garbage collection. A WeakRef
// keeps its target alive until the end of the job that created or read it,
// so each collection waits for a new task first. A full collection costs
// more the more the Jest worker holds (a worker that already ran many suites
// holds a lot), so it runs only until everything watched is gone, at most
// three times.
const survivors = async (watched: Array<WeakRef<object>>) => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  let alive = watched;
  for (let i = 0; i < 3 && alive.length > 0; i++) {
    await tick();
    gc();
    await tick();
    alive = alive.filter((ref) => ref.deref() !== undefined);
  }
  return alive.length;
};

test('data updates the panel has drawn and replaced are not kept in memory', async () => {
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.query = 'out';
  weathermap.links[0].sides.Z.query = 'in';
  // Node status keeps an index of each update's series by name; it must let
  // go of them too.
  weathermap.nodes[0].statusQuery = 'out';
  const { rerender, getAllByTestId } = render(<WeathermapPanel {...props(update(0), weathermap)} />);
  // Ten refreshes, each a new data update; the first five are watched.
  const watched: Array<WeakRef<object>> = [];
  for (let n = 1; n <= 10; n++) {
    const data = update(n * 10);
    if (n <= 5) {
      watched.push(new WeakRef(data.series[0]));
    }
    rerender(<WeathermapPanel {...props(data, weathermap)} />);
  }
  // The last update is drawn: the guard against a test that renders nothing.
  expect(getAllByTestId('link-value-label')[0].textContent).toContain('101');
  let alive = -1;
  await act(async () => {
    alive = await survivors(watched);
  });
  expect(alive).toBe(0);
  // Rendering a small map ten times takes a fraction of a second; a full
  // garbage collection in a Jest worker that has run many suites can take
  // seconds on a loaded 2-core CI runner (9 s were seen at the default 5 s
  // timeout under a full local run), so this test gets a minute.
}, 60_000);
