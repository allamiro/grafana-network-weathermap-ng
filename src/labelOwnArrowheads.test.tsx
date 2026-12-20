// On every saved map with a link drawn through a VIA point or bent through
// waypoints (the corpus maps and the demo dashboards), and on maps drawn from
// a seed: a value label is laid out back off its link's own arrowheads only
// where it was on them, only along its own piece of the link, only to a spot
// clear of every other label and link, and wherever that piece has one (#722).
//
// The panel lays a value label out a set way along its link, and on a piece
// that leaves a VIA point or a bend that can be on the link's own arrowhead
// or on the point between its arrowheads (offOwnArrowheads in
// WeathermapPanel.tsx; WeathermapPanel.ownArrowheads.test.tsx has the rule
// case by case). The checks that draw every saved map leave a label's own
// link out, so this class was only ever seen on screenshots. Here each map
// is drawn four ways: with the rule and without it (the panel asks
// labelClearance's overlapDepth whether a label is on an arrowhead; a
// stand-in that says no lays every label out as before), each as laid out
// (the clearance step replaced by one that moves nothing) and as drawn.
//
// The saved maps, as laid out:
// - a value label laid out somewhere else was on its own link's arrowheads,
//   and is now clear of them, on its link's line (that it is on a link
//   through a VIA point or waypoints the markup cannot always say: the case
//   tests show a straight link's labels are not even looked at, and the
//   upgrade corpus that maps without such links are drawn as they were);
// - a port label laid out somewhere else is beside such a value label (#480);
// - a label still on its own arrowheads has no room: looked for step by step
//   back along its piece, the first spot clear of them is past the bend or
//   the VIA point, or under a node. (A label also stays when that spot is on
//   another label or another link's line, or when it is on another label
//   where it is laid out. No saved map has one; the maps from a seed do.)
// As drawn, with the clearance step:
// - no label problem is added or made worse, and no label lies deeper in its
//   own arrowheads than without the rule.
//
// The maps from a seed (test/smallRandomMaps.ts), 300 sparse and 300 crowded:
// - a label the rule moves was on its own arrowheads and ends clear of them;
// - as laid out and as drawn, no label problem is added or made worse (a
//   label on another label, on a node, on another link's line or arrowhead,
//   or cut off), and no label lies deeper in its own arrowheads;
// - Label Collision Avoidance is told where the rule laid each label out.
//
// And 450 sparse and 450 crowded with Label Offsets from 101 to 300, which
// the editor's slider cannot set and dashboard JSON can:
// - as laid out and as drawn, no label is on another label or on a node that
//   was not before, or further onto one; no other label problem is added or
//   made worse either.
//
// LABEL_OWN_ARROWHEADS_TOTALS=<file> writes what moved on each map, for a PR.
import React from 'react';
import fs from 'fs';
import { act, cleanup, render } from '@testing-library/react';
import { createTheme, PanelProps, ThemeContext } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMaps } from './test/savedMaps';
import { randomMap, randomMapProps, RANDOM_VIEW } from './test/smallRandomMaps';
import {
  labelBoxes,
  labelProblems,
  LinkInk,
  mapSvg,
  measureTextLikeABrowser,
  nearestOnPath,
  OwnArrowheads,
  ownArrowheads,
  Point,
  TOLERANCE_PX,
} from './test/labelBoxes';

type Json = any;

// The rule and the clearance step, or stand-ins that move nothing.
const panel = { rule: true, step: true };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    overlapDepth: (...args: unknown[]) => (panel.rule ? actual.overlapDepth(...args) : 0),
    clearLabels: (labels: unknown[], ...rest: unknown[]) =>
      panel.step ? actual.clearLabels(labels, ...rest) : labels.map(() => null),
  };
});

// Label Collision Avoidance's solver (spreadLabels in utils.ts), or one that
// leaves every label where the panel says it is laid out.
const solver = { identity: false };
jest.mock('./utils', () => {
  const actual = jest.requireActual('./utils');
  return {
    ...actual,
    spreadLabels: (labels: Array<{ key: string; offsetPercent: number }>, ...rest: unknown[]) =>
      solver.identity ? new Map(labels.map((l) => [l.key, l.offsetPercent])) : actual.spreadLabels(labels, ...rest),
  };
});

jest.setTimeout(240000);
measureTextLikeABrowser();

const DARK = createTheme({ colors: { mode: 'dark' } });

interface Drawing {
  values: Map<string, OwnArrowheads>;
  ports: Map<string, Point[]>;
  solid: Point[][];
  problems: Map<string, number>;
}
const draw = (saved: Json, rule: boolean, step: boolean) =>
  drawWith(savedMapProps(corpusOptions(saved), 1000, 700), rule, step);
const drawWith = async (props: PanelProps<Json>, rule: boolean, step: boolean): Promise<Drawing | null> => {
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  panel.rule = rule;
  panel.step = step;
  try {
    const { container } = render(
      <ThemeContext.Provider value={DARK}>
        <WeathermapPanel {...props} />
      </ThemeContext.Provider>
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const svg = mapSvg(container);
    if (!svg) {
      return null;
    }
    const boxes = labelBoxes(svg);
    return {
      values: new Map(ownArrowheads(svg).map((v) => [v.key, v])),
      ports: new Map(boxes.filter((b) => b.kind === 'port').map((b) => [b.key, b.corners])),
      solid: boxes.filter((b) => b.kind === 'node' || b.kind === 'icon').map((b) => b.corners),
      problems: new Map(labelProblems(svg).map((p) => [p.key, p.px])),
    };
  } finally {
    cleanup();
    quiet.forEach((s) => s.mockRestore());
    panel.rule = true;
    panel.step = true;
  }
};

const same = (a: Point[], b: Point[]) =>
  a.every((p, k) => Math.abs(p.x - b[k].x) < 0.01 && Math.abs(p.y - b[k].y) < 0.01);
interface Bounds {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
const boundsOf = (pts: Point[]): Bounds => ({
  x1: Math.min(...pts.map((p) => p.x)),
  y1: Math.min(...pts.map((p) => p.y)),
  x2: Math.max(...pts.map((p) => p.x)),
  y2: Math.max(...pts.map((p) => p.y)),
});
const gap = (a: Bounds, b: Bounds) =>
  Math.hypot(Math.max(0, a.x1 - b.x2, b.x1 - a.x2), Math.max(0, a.y1 - b.y2, b.y1 - a.y2));
// A port label lifts up to 4 em off its line to clear a value label (#480): 4 em of the largest link font saved.
const BESIDE = 48;
// A label is laid out this far off what it is moved clear of.
const CLEAR = 2;

// Whether a label on its own arrowheads has room behind them on its piece of
// `link`: looked for a quarter unit at a time back from where it is, toward
// its own end of the link, as far as the link runs straight. The first spot
// CLEAR of the arrowheads and of the line between their tips counts when it
// is well clear of every node.
const roomOn = (v: OwnArrowheads, link: LinkInk, solid: Point[][]): boolean => {
  const path = link.path;
  const marks = link.arrows.map(boundsOf);
  if (link.arrows.length > 1) {
    // The line between the tips, a unit either side of it.
    const tips = boundsOf([link.arrows[0][0], link.arrows[1][0]]);
    marks.push({ x1: tips.x1 - 1, y1: tips.y1 - 1, x2: tips.x2 + 1, y2: tips.y2 + 1 });
  }
  // How far along the path a point is, on the piece nearest it.
  const along = (c: Point) => {
    let best = { far: Infinity, s: 0, piece: 1 };
    for (let i = 1, from = 0; i < path.length; i++) {
      const [p, q] = [path[i - 1], path[i]];
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      if (len > 0) {
        const t = Math.max(0, Math.min(len, ((c.x - p.x) * (q.x - p.x) + (c.y - p.y) * (q.y - p.y)) / len));
        const far = Math.hypot(c.x - (p.x + ((q.x - p.x) * t) / len), c.y - (p.y + ((q.y - p.y) * t) / len));
        if (far < best.far - 1e-9) {
          best = { far, s: from + t, piece: i };
        }
      }
      from += len;
    }
    return best;
  };
  const here = along(v.at);
  // Its own end: A's, the start of the path, on A's side of the point between the arrowheads.
  const split =
    link.arrows.length > 1
      ? along({
          x: (link.arrows[0][0].x + link.arrows[1][0].x) / 2,
          y: (link.arrows[0][0].y + link.arrows[1][0].y) / 2,
        }).s
      : Infinity;
  const back = here.s <= split ? -1 : 1;
  const [p, q] = [path[here.piece - 1], path[here.piece]];
  const len = Math.hypot(q.x - p.x, q.y - p.y);
  const dir = { x: (back * (q.x - p.x)) / len, y: (back * (q.y - p.y)) / len };
  // As far as the path runs on straight that way.
  let room = 0;
  for (let i = here.piece; back < 0 ? i >= 1 : i < path.length; i += back) {
    const [a, b] = back < 0 ? [path[i], path[i - 1]] : [path[i - 1], path[i]];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l === 0) {
      continue;
    }
    if (Math.abs(((b.x - a.x) * dir.y - (b.y - a.y) * dir.x) / l) > 1e-6) {
      break;
    }
    room += i === here.piece ? Math.hypot(v.at.x - b.x, v.at.y - b.y) : l;
  }
  const box = boundsOf(v.corners);
  const at = (t: number, pad: number): Bounds => ({
    x1: box.x1 + dir.x * t - pad,
    y1: box.y1 + dir.y * t - pad,
    x2: box.x2 + dir.x * t + pad,
    y2: box.y2 + dir.y * t + pad,
  });
  for (let t = 0.25; t <= room; t += 0.25) {
    if (marks.every((m) => gap(at(t, 0), m) >= CLEAR - 1e-6)) {
      return [t, t - 0.25].every((s) => solid.every((n) => gap(at(s, CLEAR + 0.5), boundsOf(n)) > 0));
    }
  }
  return false;
};

const routed = (saved: Json): boolean => {
  const wm = saved?.options?.weathermap;
  return (
    (Array.isArray(wm?.nodes) && wm.nodes.some((n: Json) => n?.isConnection === true)) ||
    (Array.isArray(wm?.links) && wm.links.some((l: Json) => Array.isArray(l?.waypoints) && l.waypoints.length > 0))
  );
};
const all = savedMaps();
const maps = all.filter((m) => routed(m.panel));

describe('value labels on links through VIA points and waypoints keep off their own arrowheads (#722)', () => {
  const totals = { maps: 0, changed: 0, moved: 0, ports: 0, noRoom: 0, added: 0 };
  const report: string[] = [];

  test.each(maps.map((m) => [m.name, m.panel] as const))('%s', async (name, saved) => {
    const before = await draw(saved, false, false);
    const after = await draw(saved, true, false);
    const drawnBefore = await draw(saved, false, true);
    const drawn = await draw(saved, true, true);
    if (!before || !after || !drawnBefore || !drawn) {
      expect([before, after, drawnBefore, drawn]).toEqual([null, null, null, null]);
      return;
    }
    totals.maps++;

    // As laid out: the same labels, by name.
    expect([...after.values.keys()]).toEqual([...before.values.keys()]);
    expect([...after.ports.keys()]).toEqual([...before.ports.keys()]);
    const moved = [...before.values.keys()].filter(
      (k) => !same(before.values.get(k)!.corners, after.values.get(k)!.corners)
    );
    const wrong: string[] = [];
    moved.forEach((k) => {
      const [was, is] = [before.values.get(k)!, after.values.get(k)!];
      const far = Math.hypot(is.at.x - was.at.x, is.at.y - was.at.y);
      report.push(
        `${name}: ${k} laid out ${far.toFixed(1)} back, ${was.deepest.toFixed(1)} over its arrowheads before`
      );
      if (!(was.deepest > TOLERANCE_PX)) {
        wrong.push(`${k} moved, and was not on its own arrowheads`);
      }
      if (is.depth !== 0) {
        wrong.push(`${k} moved, and is still ${is.depth.toFixed(1)} over its own arrowheads`);
      }
      if (!is.links.some((l) => nearestOnPath(is.at, l.path).distance < 0.01)) {
        wrong.push(`${k} moved off its link's line`);
      }
    });
    // A port label is placed clear of the value labels: beside one that moved, it is placed anew.
    const ports = [...before.ports.keys()].filter((k) => !same(before.ports.get(k)!, after.ports.get(k)!));
    ports.forEach((k) => {
      const near = moved.some((v) =>
        [before, after].some((d) => gap(boundsOf(d.values.get(v)!.corners), boundsOf(before.ports.get(k)!)) <= BESIDE)
      );
      if (!near) {
        wrong.push(`${k} moved, with no value label that moved beside it`);
      }
    });
    // A label still on its own arrowheads has no room behind them.
    const still = [...after.values.values()].filter((v) => v.routed && v.depth > TOLERANCE_PX);
    still.forEach((v) => {
      if (v.links.every((l) => roomOn(v, l, after.solid))) {
        wrong.push(`${v.key} is ${v.depth.toFixed(1)} over its own arrowheads, with room behind them on its piece`);
      }
    });
    expect(wrong).toEqual([]);

    // As drawn: nothing added, nothing worse, and no label deeper in its own arrowheads.
    const added = [...drawn.problems.keys()].filter((k) => !drawnBefore.problems.has(k));
    const worse = [...drawn.problems.keys()].filter(
      (k) => drawnBefore.problems.has(k) && drawn.problems.get(k)! > drawnBefore.problems.get(k)! + 0.05
    );
    const deeper = [...drawn.values.keys()].filter(
      (k) => drawn.values.get(k)!.depth > (drawnBefore.values.get(k)?.depth ?? Infinity) + 0.05
    );
    totals.added += added.length + worse.length + deeper.length;
    expect({ added, worse, deeper }).toEqual({ added: [], worse: [], deeper: [] });
    [...drawnBefore.problems.keys()]
      .filter((k) => !drawn.problems.has(k))
      .forEach((k) => report.push(`${name}: as drawn, no longer a problem: ${k}`));

    totals.changed += moved.length > 0 ? 1 : 0;
    totals.moved += moved.length;
    totals.ports += ports.length;
    totals.noRoom += still.length;
  });

  // Runs last: test.each above has filled the totals.
  test('control: saved maps have such labels, some with room and some without', () => {
    if (process.env.LABEL_OWN_ARROWHEADS_TOTALS) {
      fs.writeFileSync(
        process.env.LABEL_OWN_ARROWHEADS_TOTALS,
        [JSON.stringify({ saved: all.length, ...totals }), ...report].join('\n') + '\n'
      );
    }
    expect(all.length).toBeGreaterThan(94);
    expect(totals.maps).toBeGreaterThan(40);
    expect(totals.moved).toBeGreaterThan(10);
    expect(totals.noRoom).toBeGreaterThan(10);
    expect(totals.added).toBe(0);
  });
});

// Maps drawn from a seed: sparse and crowded, straight, VIA and waypoint
// links, one-way links, Arrow Meet Point, Label Offset, arrowheads drawn
// apart. On none of them may the rule add a label problem, make one worse,
// or leave a label it moved on its own arrowheads.
describe('laying labels out off their own arrowheads adds no problem to a random map (#722)', () => {
  const SEEDS = 300;
  const totals = { maps: 0, moved: 0, before: 0, after: 0, onBefore: 0, onAfter: 0, added: 0 };
  test.each([
    ['sparse', false],
    ['crowded', true],
  ])('%s maps', async (_name, dense) => {
    const wrong: string[] = [];
    for (let seed = 0; seed < SEEDS; seed++) {
      const props = () =>
        randomMapProps(randomMap(seed, { dense, ports: seed % 3 === 0 }), RANDOM_VIEW.width, RANDOM_VIEW.height + 100);
      const laidOutBefore = await drawWith(props(), false, false);
      const laidOut = await drawWith(props(), true, false);
      const before = await drawWith(props(), false, true);
      const after = await drawWith(props(), true, true);
      if (!laidOutBefore || !laidOut || !before || !after) {
        wrong.push(`seed ${seed}: not drawn`);
        continue;
      }
      totals.maps++;
      const on = (d: Drawing) => [...d.values.values()].filter((v) => v.depth > TOLERANCE_PX).length;
      totals.before += before.problems.size;
      totals.after += after.problems.size;
      totals.onBefore += on(before);
      totals.onAfter += on(after);
      [...laidOutBefore.values.keys()]
        .filter((k) => !same(laidOutBefore.values.get(k)!.corners, laidOut.values.get(k)!.corners))
        .forEach((k) => {
          totals.moved++;
          const [was, is] = [laidOutBefore.values.get(k)!, laidOut.values.get(k)!];
          if (!(was.deepest > TOLERANCE_PX)) {
            wrong.push(`seed ${seed}: ${k} moved, and was not on its own arrowheads`);
          }
          if (is.depth !== 0) {
            wrong.push(`seed ${seed}: ${k} moved, and is still ${is.depth.toFixed(1)} over its own arrowheads`);
          }
        });
      for (const [was, is, how] of [
        [laidOutBefore, laidOut, 'as laid out'],
        [before, after, 'as drawn'],
      ] as const) {
        [...is.problems.keys()]
          // As laid out, a port label's problems are not the rule's: a port
          // label is placed anew beside a value label that moved (#480), and
          // only the clearance step looks at what it lands on. As drawn, they count.
          .filter((k) => how === 'as drawn' || !k.includes('port "'))
          .filter((k) => !was.problems.has(k) || is.problems.get(k)! > was.problems.get(k)! + 0.05)
          .forEach((k) => {
            totals.added++;
            wrong.push(
              `seed ${seed} ${how}: ${k} ${(was.problems.get(k) ?? 0).toFixed(1)} -> ${is.problems.get(k)!.toFixed(1)}`
            );
          });
        [...is.values.keys()]
          .filter((k) => is.values.get(k)!.depth > (was.values.get(k)?.depth ?? Infinity) + 0.05)
          .forEach((k) => wrong.push(`seed ${seed} ${how}: ${k} deeper in its own arrowheads`));
      }
    }
    expect(wrong).toEqual([]);
  });

  test('control: the random maps have labels on their own arrowheads, and the rule moves some off them', () => {
    if (process.env.LABEL_OWN_ARROWHEADS_TOTALS) {
      fs.appendFileSync(process.env.LABEL_OWN_ARROWHEADS_TOTALS, JSON.stringify({ random: totals }) + '\n');
    }
    expect(totals.maps).toBe(2 * SEEDS);
    expect(totals.moved).toBeGreaterThan(50);
    expect(totals.onAfter).toBeLessThan(totals.onBefore);
    expect(totals.after).toBeLessThanOrEqual(totals.before);
    expect(totals.added).toBe(0);
  });
});

// Label Offset over 100 (#722). The editor's slider stops at 100; dashboard
// JSON can hold any number. Half of it is how far along the link the label
// is laid out, all of it on a piece into a VIA point: over 100 that is in
// the other label's half of the link, or past the end of a straight piece.
// With the rule applied to such links, 5 of these 900 drawings had a label
// on another label or on a node that was on neither before, and in 10 a
// label lay deeper in its own arrowheads. Two things did it. The rule took a
// label laid out past the end of its line to be at the end, and moved
// another label onto it where it is drawn. And the clearance step moves a
// label laid out in the wrong half of its link a long way, to the first
// spot with room: with that room taken by the label the rule had just
// moved, it ended under a node, or on its arrowheads. A link with such a
// Label Offset is now drawn as it was, every piece of it, and a label is in
// the way where it is drawn.
//
// What is left, and counted here: the clearance step does not look at a
// label's own arrowheads, so where the rule moves a label of another link,
// one with every Label Offset from 0 to 100, that step can still bring a
// label laid out in the wrong half of its own link to rest on its
// arrowheads. One map of these does it (seed 204, which has three nodes and
// is the same map sparse and crowded).
describe('a Label Offset over 100 adds no overlap to a random map (#722)', () => {
  const SEEDS = 450;
  const totals = { maps: 0, over: 0, moved: 0, before: 0, after: 0, added: 0, deeper: 0 };
  // A label on another label, or on a node or its icon: not one a line or an arrowhead crosses, or one cut off.
  const overlap = (key: string) => !/ clipped$/.test(key) && !key.split(' × ').some((part) => part.startsWith('link '));
  test.each([
    ['sparse', false],
    ['crowded', true],
  ])('%s maps', async (_name, dense) => {
    const overlaps: string[] = [];
    const others: string[] = [];
    for (let seed = 0; seed < SEEDS; seed++) {
      const map = () => randomMap(seed, { dense, ports: seed % 3 === 0, labelOffsets: { from: 101, to: 300 } });
      const props = () => randomMapProps(map(), RANDOM_VIEW.width, RANDOM_VIEW.height + 100);
      totals.over += map().links.filter((l) => l.sides.A.labelOffset > 100 || l.sides.Z.labelOffset > 100).length;
      const laidOutBefore = await drawWith(props(), false, false);
      const laidOut = await drawWith(props(), true, false);
      const before = await drawWith(props(), false, true);
      const after = await drawWith(props(), true, true);
      if (!laidOutBefore || !laidOut || !before || !after) {
        overlaps.push(`seed ${seed}: not drawn`);
        continue;
      }
      totals.maps++;
      totals.before += [...before.problems.keys()].filter(overlap).length;
      totals.after += [...after.problems.keys()].filter(overlap).length;
      totals.moved += [...laidOutBefore.values.keys()].filter(
        (k) => !same(laidOutBefore.values.get(k)!.corners, laidOut.values.get(k)!.corners)
      ).length;
      for (const [was, is, how] of [
        [laidOutBefore, laidOut, 'as laid out'],
        [before, after, 'as drawn'],
      ] as const) {
        [...is.problems.keys()]
          .filter((k) => !was.problems.has(k) || is.problems.get(k)! > was.problems.get(k)! + 0.05)
          .forEach((k) => {
            const line = `seed ${seed} ${how}: ${k} ${(was.problems.get(k) ?? 0).toFixed(1)} -> ${is.problems.get(k)!.toFixed(1)}`;
            if (overlap(k)) {
              totals.added++;
              overlaps.push(line);
            } else if (how === 'as drawn' || !k.includes('port "')) {
              // As laid out, a port label's other problems are the clearance step's to look at, as above.
              others.push(line);
            }
          });
      }
      totals.deeper += [...after.values.keys()].filter(
        (k) => after.values.get(k)!.depth > (before.values.get(k)?.depth ?? Infinity) + 0.05
      ).length;
    }
    expect(overlaps).toEqual([]);
    expect(others).toEqual([]);
  });

  test('control: the maps have such links, and labels the rule still moves on their other links', () => {
    if (process.env.LABEL_OWN_ARROWHEADS_TOTALS) {
      fs.appendFileSync(process.env.LABEL_OWN_ARROWHEADS_TOTALS, JSON.stringify({ over100: totals }) + '\n');
    }
    expect(totals.maps).toBe(2 * SEEDS);
    expect(totals.over).toBeGreaterThan(1000);
    expect(totals.moved).toBeGreaterThan(100);
    expect(totals.after).toBeLessThanOrEqual(totals.before);
    expect(totals.added).toBe(0);
    expect(totals.deeper).toBeLessThanOrEqual(2);
  });
});

// Label Collision Avoidance starts each label from where it is laid out, and
// the panel then draws it where the solver says. The solver is told that
// place in its own terms: a percent of the straight link or of the bent
// path, counted from the label's own end (Z's along the path reversed). Told
// a place the rule has not been applied to, it would put a label back on its
// arrowhead. With a solver that leaves every label where it is told it is,
// each value label of a map with the setting on is therefore where the map
// draws it with the setting off: on both sides, on straight links, through
// VIA points and round waypoints.
describe('Label Collision Avoidance is told where the rule lays each label out (#722)', () => {
  const SEEDS = 300;
  const totals = { labels: 0, moved: 0 };
  test('with a solver that moves nothing, every value label is where it is with the setting off', async () => {
    const wrong: string[] = [];
    for (let seed = 0; seed < SEEDS; seed++) {
      const props = (collision: boolean) => {
        const wm = randomMap(seed, { dense: seed % 2 === 1 });
        wm.settings.link.labelCollision = collision;
        return randomMapProps(wm, RANDOM_VIEW.width, RANDOM_VIEW.height + 100);
      };
      const asBefore = await drawWith(props(false), false, false);
      const off = await drawWith(props(false), true, false);
      solver.identity = true;
      const on = await drawWith(props(true), true, false).finally(() => (solver.identity = false));
      if (!asBefore || !off || !on) {
        wrong.push(`seed ${seed}: not drawn`);
        continue;
      }
      expect([...on.values.keys()]).toEqual([...off.values.keys()]);
      for (const [k, v] of off.values) {
        totals.labels++;
        totals.moved += same(asBefore.values.get(k)!.corners, v.corners) ? 0 : 1;
        if (!same(v.corners, on.values.get(k)!.corners)) {
          const far = Math.hypot(on.values.get(k)!.at.x - v.at.x, on.values.get(k)!.at.y - v.at.y);
          wrong.push(`seed ${seed}: ${k} is ${far.toFixed(1)} from where it is with the setting off`);
        }
      }
    }
    expect(wrong).toEqual([]);
    // The maps have labels the rule lays out somewhere else: what a solver told the old place would undo.
    expect(totals.labels).toBeGreaterThan(2000);
    expect(totals.moved).toBeGreaterThan(50);
  });
});
