// A data refresh that changes only the digits of a value moves no label
// (#722). A value label laid out on its own node is pushed along its link
// until its pill is clear of the node. The pill was taken as wide as it is
// drawn, and in most fonts a 1 is narrower than the other digits: "1.11
// Mb/s" is a narrower pill than "8.88 Mb/s", so the label sat nearer its
// node, and jumped when the value changed. It is now taken as wide as the
// clearance step takes it, with every digit as wide as a 0 (steadyPillWidth).
import React from 'react';
import { dateTime, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';
import { drawnLabels } from './test/labelGeometry';
import { mapSvg } from './test/labelBoxes';
import { randomMap } from './test/smallRandomMaps';

// A font whose 1 is narrower than its other characters, as most are.
jest.mock('./utils', () => {
  const actual = jest.requireActual('./utils');
  return {
    ...actual,
    measureText: (text: string, fontSize: number) => ({
      width: Array.from(`${text}`).reduce((w, ch) => w + (ch === '1' ? 0.3 : 0.55) * fontSize, 0),
      actualBoundingBoxAscent: 0.7 * fontSize,
    }),
  };
});

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
// Two series, in bits per second: `traffic` and `traffic2`.
const props = (wm: Weathermap, width: number, height: number, values: [number, number]) =>
  ({
    id: 1,
    data: {
      state: LoadingState.Done,
      series: values.map((value, k) =>
        toDataFrame({
          fields: [
            { name: 'Time', values: [1000, 2000] },
            { name: 'Value', values: [value, value], config: { displayNameFromDS: k === 0 ? 'traffic' : 'traffic2' } },
          ],
        })
      ),
      timeRange,
    },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width,
    height,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

// The same digits apart, 1s and 8s: 1.11 and 11.1 Mb/s, 8.88 and 88.8 Mb/s.
const ONES: [number, number] = [1.11e6, 11.1e6];
const EIGHTS: [number, number] = [8.88e6, 88.8e6];

interface Drawn {
  text: string;
  x: number;
  y: number;
  width: number;
}
// A map drawn with one set of values, then refreshed with the other: every
// value label, in drawing order, after each.
const refreshed = (wm: Weathermap, width: number, height: number, first: [number, number], next: [number, number]) => {
  const labels = (root: HTMLElement): Drawn[] =>
    drawnLabels(mapSvg(root)!)
      .filter((l) => l.key.startsWith('value:'))
      .map((l) => ({ text: l.text, x: l.shapes[0].cx, y: l.shapes[0].cy, width: 2 * l.shapes[0].hw }));
  const { container, rerender, unmount } = render(<WeathermapPanel {...props(wm, width, height, first)} />);
  const before = labels(container);
  rerender(<WeathermapPanel {...props(wm, width, height, next)} />);
  const after = labels(container);
  unmount();
  return { before, after };
};
const places = (labels: Drawn[]) => labels.map((l) => `${l.x.toFixed(3)},${l.y.toFixed(3)}`);

// The testData map (Node A, Node B, one link) in a 400 x 240 panel, each
// side reading its own series, with Label Offset 5: each label is laid out
// on its own node, and pushed along the link off it. Node B is `across` and
// `down` from Node A; `bend` bends the link through a waypoint that far
// below its middle.
const byItsNode = (across: number, down: number, bend?: number, minOnScreen?: number): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const [x, y] = wm.nodes[0].position;
  wm.nodes[1].position = [x + across, y + down];
  wm.links[0].nodes[1].position = [x + across, y + down];
  wm.links[0].sides.A.query = 'traffic';
  wm.links[0].sides.Z.query = 'traffic2';
  wm.links[0].sides.A.labelOffset = 5;
  wm.links[0].sides.Z.labelOffset = 5;
  if (bend !== undefined) {
    wm.links[0].waypoints = [{ x: x + across / 2, y: y + down / 2 + bend }];
  }
  if (minOnScreen !== undefined) {
    wm.settings.fontSizing.minOnScreen = minOnScreen;
  }
  return wm;
};

describe('a value label pushed off its own node stays where it is when only its digits change (#722)', () => {
  // How far the labels moved before, on a refresh from 1s to 8s, is in each
  // name. On the level link the clearance step, which takes the pill at its
  // steady width, put the label right again to a thousandth of a unit; on a
  // slanted link it does not move a pill that is clear of its node's box as
  // drawn, and the label stayed where its drawn width had put it.
  const shapes: Array<[string, () => Weathermap]> = [
    ['a level link 200 long (0.001 before)', () => byItsNode(200, 0)],
    ['a short slanted link (7.9 and 5.4 before)', () => byItsNode(120, 40)],
    ['a longer slanted link (1.8 before)', () => byItsNode(300, 150)],
    ['a short slanted link bent through a waypoint (10.8 before)', () => byItsNode(120, 40, 30)],
    ['a short slanted link with Minimum Label Size on (7.9 and 5.4 before)', () => byItsNode(120, 40, undefined, 9)],
  ];
  describe.each(shapes)('%s', (_name, build) => {
    test.each([
      ['from 1s to 8s', ONES, EIGHTS],
      ['from 8s to 1s', EIGHTS, ONES],
    ])('%s: both labels where they were', (_way, first, next) => {
      const { before, after } = refreshed(build(), 400, 240, first, next);
      // The guards: the digits changed and nothing else, and a pill of 1s is
      // drawn narrower than a pill of 8s.
      expect(before.map((l) => l.text.replace(/\d/g, '#'))).toEqual(['#.##  Mb/s', '##.#  Mb/s']);
      expect(after.map((l) => l.text.replace(/\d/g, '#'))).toEqual(['#.##  Mb/s', '##.#  Mb/s']);
      expect(after.map((l) => l.text)).not.toEqual(before.map((l) => l.text));
      expect(Math.abs(after[0].width - before[0].width)).toBeGreaterThan(4);
      expect(places(after)).toEqual(places(before));
    });

    // Pushed off its node: with a Label Offset that lays it out a little
    // further along, still on the node, it is in the same place.
    test('the labels are pushed off their nodes: Label Offset 5 and 8 draw them in the same place', () => {
      const further = build();
      further.links[0].sides.A.labelOffset = 8;
      further.links[0].sides.Z.labelOffset = 8;
      expect(places(refreshed(further, 400, 240, ONES, ONES).before)).toEqual(
        places(refreshed(build(), 400, 240, ONES, ONES).before)
      );
    });
  });
});

describe('on maps drawn from a seed a refresh that changes only digits moves no value label (#722)', () => {
  // 150 sparse maps (test/smallRandomMaps): straight links, links through VIA
  // points and waypoints, Label Offsets from 20 to 100, so some labels are
  // laid out on their node. Drawn with 1s, then refreshed with 8s.
  test('150 sparse maps, setting off: no label moves', () => {
    const movedOn: number[] = [];
    let labels = 0;
    for (let seed = 0; seed < 150; seed++) {
      const { before, after } = refreshed(randomMap(seed, {}), 400, 240, ONES, EIGHTS);
      labels += before.length;
      if (places(after).some((at, k) => at !== places(before)[k])) {
        movedOn.push(seed);
      }
    }
    expect(movedOn).toEqual([]);
    // The guard: the maps have labels.
    expect(labels).toBeGreaterThan(1000);
  });
});
