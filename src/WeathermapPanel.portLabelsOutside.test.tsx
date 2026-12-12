// Port labels outside parallel links (#557). A port label sits on one side
// of its link whatever the link's offset, so on a parallel pair spread with
// Link Offset (-13 / 13) the second link's label lands on the first link's
// line; the IX demo moved it with Port Label Distance -22 and the cloud demo
// with -20. With the panel's Port Labels Outside Parallel Links on, each
// label of an offset link goes to the side its offset moved the link to.
//
// The option is absent from every saved map and absent is off, so no saved
// map's label moves (the upgrade corpus pins that); new maps start with it
// on (WeathermapBuilder.test.tsx).
import React from 'react';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { Anchor, Link, Node, Position, SimpleOptions, Weathermap } from 'types';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from 'utils';
import { getData, theme } from 'testData';

const panelProps = (weathermap: Weathermap) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap },
    width: 800,
    height: 600,
    onOptionsChange: () => {},
  }) as unknown as PanelProps<SimpleOptions>;

// Two links between A and Z, anchored at the node centres, with offsets
// -13 and 13 and a port label at each end named after the link and side.
const pair = (a: [number, number], z: [number, number], offsets: [number, number] = [-13, 13]) => {
  const base = getData(theme);
  const na: Node = generateBasicNode('A', a, theme);
  const nz: Node = generateBasicNode('Z', z, theme);
  const links: Link[] = offsets.map((offset, k) => {
    const l = generateBasicLink([na, nz]);
    l.id = `pair-${k}`;
    l.sides.A.anchor = Anchor.Center;
    l.sides.Z.anchor = Anchor.Center;
    l.sides.A.portLabel = `L${k + 1}-A`;
    l.sides.Z.portLabel = `L${k + 1}-Z`;
    l.linkOffset = offset;
    na.anchors[Anchor.Center].numLinks++;
    nz.anchors[Anchor.Center].numLinks++;
    return l;
  });
  return handleVersionedStateUpdates({ ...base, nodes: [na, nz], links }, theme);
};

const fontSize = (wm: Weathermap) => wm.settings.fontSizing.link;

// The middle of a port label's text, as drawn: its point, turned by its
// rotation, the glyphs' middle 0.3 em above the baseline.
const labelMiddle = (text: string, fs: number): Position => {
  const t = screen.getByText(text);
  const g = t.closest('g')!;
  const m = /translate\(\s*([-0-9.e]+)\s*,?\s*([-0-9.e]+)\)\s*rotate\(\s*([-0-9.e]+)/.exec(
    g.getAttribute('transform')!
  )!;
  const angle = (parseFloat(m[3]) * Math.PI) / 180;
  const across = parseFloat(t.getAttribute('y')!) - 0.3 * fs;
  return { x: parseFloat(m[1]) - across * Math.sin(angle), y: parseFloat(m[2]) + across * Math.cos(angle) };
};

// How far a point is across the straight line from `a` to `z`, positive to
// the side a positive Link Offset moves a link to.
const across = (p: Position, a: [number, number], z: [number, number]) => {
  const len = Math.hypot(z[0] - a[0], z[1] - a[1]);
  return ((p.x - a[0]) * -(z[1] - a[1]) + (p.y - a[1]) * (z[0] - a[0])) / len;
};

const placements = (wm: Weathermap) => {
  const { unmount } = render(<WeathermapPanel {...panelProps(wm)} />);
  const out = Object.fromEntries(
    ['L1-A', 'L1-Z', 'L2-A', 'L2-Z'].map((name) => [
      name,
      screen.getByText(name).closest('g')!.getAttribute('transform') + ` y=${screen.getByText(name).getAttribute('y')}`,
    ])
  );
  unmount();
  return out;
};

// Left to right, right to left (the text is turned to stay upright, and the
// A and Z labels start on opposite sides), top to bottom and a diagonal.
const directions: Array<{ name: string; a: [number, number]; z: [number, number] }> = [
  { name: 'left to right', a: [100, 300], z: [600, 300] },
  { name: 'right to left', a: [600, 300], z: [100, 300] },
  { name: 'top to bottom', a: [350, 60], z: [350, 540] },
  { name: 'diagonal, up and left', a: [600, 500], z: [150, 120] },
];

describe('port labels outside parallel links (#557)', () => {
  test.each(directions)('$name: with the option on, every label is on its own link’s outer side', ({ a, z }) => {
    const wm = pair(a, z);
    wm.settings.link.portLabelsOutside = true;
    const fs = fontSize(wm);
    render(<WeathermapPanel {...panelProps(wm)} />);
    for (const name of ['L1-A', 'L1-Z']) {
      // Beyond its own line (offset -13), away from the other link.
      expect(across(labelMiddle(name, fs), a, z)).toBeLessThan(-13);
    }
    for (const name of ['L2-A', 'L2-Z']) {
      expect(across(labelMiddle(name, fs), a, z)).toBeGreaterThan(13);
    }
  });

  test.each(directions)('$name: the text keeps its distance from its line on the outer side', ({ a, z }) => {
    const wm = pair(a, z);
    const fs = fontSize(wm);
    // The same pair, offset 13 only, with the option off: how far the
    // label's middle is from its line on the side it is drawn.
    const single = pair(a, z, [13, 13]);
    const { unmount } = render(<WeathermapPanel {...panelProps(single)} />);
    // The A and Z labels differ: a turned Z label sits closer to its line.
    const usual = { A: Math.abs(across(labelMiddle('L1-A', fs), a, z) - 13), Z: 0 };
    usual.Z = Math.abs(across(labelMiddle('L1-Z', fs), a, z) - 13);
    unmount();
    wm.settings.link.portLabelsOutside = true;
    render(<WeathermapPanel {...panelProps(wm)} />);
    for (const [k, offset] of [
      [1, -13],
      [2, 13],
    ]) {
      for (const side of ['A', 'Z'] as const) {
        const d = Math.abs(across(labelMiddle(`L${k}-${side}`, fs), a, z) - offset);
        expect(d).toBeCloseTo(usual[side], 6);
      }
    }
  });

  test.each(directions)('$name: with the option off (or absent, as on every saved map) no label moves', ({ a, z }) => {
    const absent = placements(pair(a, z));
    const off = pair(a, z);
    off.settings.link.portLabelsOutside = false;
    expect(placements(off)).toEqual(absent);
    // And off really is the old placement: some label sits on its inner
    // side, which the option fixes.
    const wm = pair(a, z);
    const fs = fontSize(wm);
    render(<WeathermapPanel {...panelProps(wm)} />);
    // Inner: on the other link's side of its own line.
    const inner = ['L1-A', 'L1-Z', 'L2-A', 'L2-Z'].filter((n, k) => {
      const offset = k < 2 ? -13 : 13;
      return Math.sign(across(labelMiddle(n, fs), a, z) - offset) !== Math.sign(offset);
    });
    expect(inner.length).toBeGreaterThan(0);
  });

  test('a link without a Link Offset keeps its labels where they are, option on or off', () => {
    const off = placements(pair([100, 300], [600, 300], [0, 0]));
    const wm = pair([100, 300], [600, 300], [0, 0]);
    wm.settings.link.portLabelsOutside = true;
    expect(placements(wm)).toEqual(off);
  });

  test('a label already on its outer side does not move', () => {
    const absent = placements(pair([100, 300], [600, 300]));
    const wm = pair([100, 300], [600, 300]);
    wm.settings.link.portLabelsOutside = true;
    const on = placements(wm);
    // Left to right, both labels start above the line: the upper link's
    // (offset -13) are already outside.
    expect(on['L1-A']).toBe(absent['L1-A']);
    expect(on['L1-Z']).toBe(absent['L1-Z']);
    expect(on['L2-A']).not.toBe(absent['L2-A']);
    expect(on['L2-Z']).not.toBe(absent['L2-Z']);
  });

  test('Port Label Distance still moves a label away from its line, on the outer side', () => {
    const a: [number, number] = [100, 300];
    const z: [number, number] = [600, 300];
    const wm = pair(a, z);
    wm.settings.link.portLabelsOutside = true;
    const fs = fontSize(wm);
    const { unmount } = render(<WeathermapPanel {...panelProps(wm)} />);
    const before = across(labelMiddle('L2-A', fs), a, z);
    unmount();
    wm.links[1].sides.A.portLabelDistance = 10;
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(across(labelMiddle('L2-A', fs), a, z)).toBeCloseTo(before + 10, 6);
  });

  // The IX demo's two parallel interconnects (#557), routed over the top
  // through two waypoints: the offset is one translation of the whole path,
  // and each label goes to the side it points to on the piece it is on.
  test('a parallel pair on a polyline: each label on its outer side, clear of the other', () => {
    const a: [number, number] = [130, 450];
    const z: [number, number] = [750, 250];
    const wm = pair(a, z);
    wm.settings.link.portLabelsOutside = true;
    const waypoints = [
      { x: 190, y: 222 },
      { x: 660, y: 222 },
    ];
    wm.links.forEach((l) => (l.waypoints = waypoints));
    const fs = fontSize(wm);
    render(<WeathermapPanel {...panelProps(wm)} />);
    // A's labels are on the first piece (A to the first waypoint), Z's on
    // the last (the second waypoint to Z): outer is across that piece, on
    // the side its link was moved to.
    const offsetOf = (k: number) => (k === 0 ? -13 : 13);
    const chord = { x: z[0] - a[0], y: z[1] - a[1] };
    const len = Math.hypot(chord.x, chord.y);
    const shift = (k: number) => ({ x: (-chord.y / len) * offsetOf(k), y: (chord.x / len) * offsetOf(k) });
    const pieces: Record<string, [[number, number], [number, number]]> = {
      A: [a, [waypoints[0].x, waypoints[0].y]],
      Z: [[waypoints[1].x, waypoints[1].y], z],
    };
    for (const k of [0, 1]) {
      for (const side of ['A', 'Z'] as const) {
        const [p, q] = pieces[side];
        const s = shift(k);
        // The side of the piece the shift points to, and the label's.
        const shiftSide = Math.sign(across({ x: p[0] + s.x, y: p[1] + s.y }, p, q));
        const own: [[number, number], [number, number]] = [
          [p[0] + s.x, p[1] + s.y],
          [q[0] + s.x, q[1] + s.y],
        ];
        expect(Math.sign(across(labelMiddle(`L${k + 1}-${side}`, fs), own[0], own[1]))).toBe(shiftSide);
      }
    }
  });

  test('an option that is not true (hand-edited JSON) draws as before', () => {
    const absent = placements(pair([100, 300], [600, 300]));
    const wm = pair([100, 300], [600, 300]);
    (wm.settings.link as unknown as { portLabelsOutside: unknown }).portLabelsOutside = 'true';
    expect(placements(wm)).toEqual(absent);
  });
});
