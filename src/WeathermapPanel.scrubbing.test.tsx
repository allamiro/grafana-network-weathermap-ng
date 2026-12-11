// Timeline scrubbing replays every series the way live mode reads it (#564).
//
// Untyped and legacy sources carry readings as numeric strings or booleans
// (the panel binds the second field of a frame without a number-typed one).
// Live values read them as numbers (#554), but the timeline's step-hold lookup
// (sampleAtTime, and valueAtTime on top of it) took only number-typed
// samples. So a scrubbed node went DOWN, a scrubbed link value read 0, and a
// scrubbed signed value read n/a, while the same series read fine live. Each
// case runs on numeric, numeric-string and boolean frames; the numeric ones
// are the control and behave exactly as before.
import React from 'react';
import {
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

// Samples at 1.2M, 1.6M and 2.0M ms in a 1.0M..2.0M range. One ArrowLeft
// from live moves the slider one 2,000 ms step back, which holds the 1.6M
// sample. Home goes to 1.0M, before the first sample.
const TIMES = [1_200_000, 1_600_000, 2_000_000];

type Kind = 'numbers' | 'numeric strings' | 'booleans';
const KINDS: Kind[] = ['numbers', 'numeric strings', 'booleans'];

// The same readings as each kind of source sends them. Booleans can only say
// 1 or 0, so the boolean cases use a 0/1 version of the series.
const as = (kind: Kind, values: number[]) =>
  kind === 'numbers'
    ? { type: FieldType.number, values }
    : kind === 'numeric strings'
      ? { type: FieldType.string, values: values.map(String) }
      : { type: FieldType.boolean, values: values.map((v) => v !== 0) };

// One frame per series, as legacy sources send them.
const frame = (name: string, kind: Kind, values: number[]) =>
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: TIMES },
      { name, ...as(kind, values) },
    ],
  });

const props = (wm: Weathermap, series: Array<ReturnType<typeof frame>>) => {
  const timeRange = getDefaultRelativeTimeRange();
  const p = {
    id: 1,
    data: { state: LoadingState.Done, series, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
  p.timeRange = {
    from: { valueOf: () => 1_000_000 },
    to: { valueOf: () => 2_000_000, toLocaleString: () => '2M' },
  } as unknown as PanelProps<SimpleOptions>['timeRange'];
  return p;
};

const timelineMap = () => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.settings.link.timeline = { enabled: true };
  wm.links[0].units = 'none';
  return wm;
};

const slider = () => screen.getByRole('slider');
const stepBack = () => fireEvent.keyDown(slider(), { key: 'ArrowLeft', keyCode: 37 });
const toStart = () => fireEvent.keyDown(slider(), { key: 'Home', keyCode: 36 });

// Value labels, A side first. Raw textContent keeps the formatter's spacing.
const labels = (container: HTMLElement) =>
  within(container)
    .queryAllByTestId('link-value-label')
    .map((g) => g.querySelector('text')!.textContent!.trim());

describe.each(KINDS)('scrubbing a series of %s (#564)', (kind) => {
  test('node status reads the sample at the selected time', () => {
    const wm = timelineMap();
    wm.nodes[0].statusQuery = 'state';
    // Down now, up at 1.6M, down at the start.
    render(<WeathermapPanel {...props(wm, [frame('state', kind, [0, 1, 0])])} />);
    const name = () =>
      screen
        .getAllByRole('img')
        .map((el) => el.getAttribute('aria-label') ?? '')
        .find((n) => n.startsWith('Node A,'));

    expect(name()).toBe('Node A, down');
    stepBack();
    expect(name()).toBe('Node A, up');
    toStart();
    expect(name()).toBe('Node A, down');
  });

  test('link values read the sample at the selected time', () => {
    const wm = timelineMap();
    wm.links[0].sides.A.query = 'in';
    wm.links[0].sides.Z.query = 'out';
    const [a, z] =
      kind === 'booleans'
        ? [
            [1, 0, 1],
            [0, 1, 0],
          ]
        : [
            [100, 300, 200],
            [7, 5, 9],
          ];
    const { container } = render(<WeathermapPanel {...props(wm, [frame('in', kind, a), frame('out', kind, z)])} />);
    const at = (i: number) => [String(a[i]), String(z[i])];

    expect(labels(container)).toEqual(at(2));
    stepBack();
    expect(labels(container)).toEqual(at(1));
    // Before the first sample, link values fall back to it, as before.
    toStart();
    expect(labels(container)).toEqual(at(0));
  });

  test('signed values read the sample, and n/a before the first one', () => {
    const wm = timelineMap();
    wm.settings.link.signedValues = true;
    wm.links[0].sides.A.query = 'rx';
    wm.links[0].sides.Z.query = 'rx';
    const rx = kind === 'booleans' ? [0, 1, 0] : [-38, -26, -23];
    const { container } = render(<WeathermapPanel {...props(wm, [frame('rx', kind, rx)])} />);

    expect(labels(container)).toEqual([String(rx[2]), String(rx[2])]);
    stepBack();
    expect(labels(container)).toEqual([String(rx[1]), String(rx[1])]);
    toStart();
    expect(labels(container)).toEqual(['n/a', 'n/a']);
  });
});
