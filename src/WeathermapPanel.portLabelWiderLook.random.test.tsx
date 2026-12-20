// The second look at the port labels (#722) on seeded random maps
// (src/test/randomMaps.ts): maps of shapes no saved map has, the same ones
// every run. The saved maps have seven labels it moves
// (WeathermapPanel.portLabelWiderLook.test.tsx); these have hundreds, and
// most of what keeps it from making a map worse only shows on them.
//
// Each map is drawn without the second look (`again.on` false: what was
// drawn before) and with it, and every label it moves is held to the rules
// clearPortLabels and clearLabelsAgain keep (see `rulesBroken`). A map where
// a label that had no problem moved is also drawn as laid out, with no
// label cleared at all (`step.on` false), to tell which value labels moved.
//
// Text is measured as a browser does (measureTextLikeABrowser).
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { AGAIN_NEARER_PX, AGAIN_NEARER_SHARE } from './labelClearance';
import { MapShape, randomMap, randomMapProps } from './test/randomMaps';
import {
  labelBoxes,
  labelProblems,
  LinkInk,
  linkInks,
  mapSvg,
  measureTextLikeABrowser,
  nearestOnPath,
  oneLink,
  overlapDepth,
  ownLinks,
  Point,
  portLabelLines,
} from './test/labelBoxes';
import { portLabelStacks } from './test/portLabelOrder';

jest.mock('@grafana/ui', () => ({ ...jest.requireActual('@grafana/ui'), TooltipPlugin: () => null }));
// The second look, switched (`again`); and the step itself (`step`: no label is cleared at all).
const again = { on: true };
const step = { on: true };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    clearLabels: (labels: unknown[], ...rest: unknown[]) =>
      step.on ? actual.clearLabels(labels, ...rest) : labels.map(() => null),
    clearLabelsAgain: (labels: unknown[], ...rest: unknown[]) =>
      again.on ? actual.clearLabelsAgain(labels, ...rest) : labels.map(() => null),
  };
});
jest.setTimeout(240000);
measureTextLikeABrowser();

// Maps with no waypoint and no VIA point, and maps whose waypoints all bend.
const STRAIGHT: MapShape = { waypoint: 0, via: 0 };
const BENDS: MapShape = { waypoint: 0.5, collinear: 0, near: 0 };
// Two or three nodes and a few links: often no port label has a problem at all.
const SMALL: MapShape = { nodes: [2, 3], links: [1, 3] };

// The straight run of a link's line a port label's point is on, within one
// half of the link as drawn (from its end to the arrowheads in the middle),
// and whether the line turns at each end of it: a bend within the half, or
// the link's own end at a VIA point (another link of its chain ends by it).
const runOf = (at: Point, inks: LinkInk[], own: number) => {
  const atVia = (p: Point) =>
    inks.some(
      (l, k) =>
        k !== own &&
        l.chain === inks[own].chain &&
        [l.path[0], l.path[l.path.length - 1]].some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 20)
    );
  let run: { a: Point; z: Point; turnsAtA: boolean; turnsAtZ: boolean } | null = null;
  let best = Infinity;
  inks[own].lines.forEach((line) => {
    const pts = line.points.filter((p, k, all) => k === 0 || Math.hypot(p.x - all[k - 1].x, p.y - all[k - 1].y) > 1e-6);
    const dir = (i: number) => {
      const len = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      return { x: (pts[i].x - pts[i - 1].x) / len, y: (pts[i].y - pts[i - 1].y) / len };
    };
    // Pieces in the same direction, within half a degree, are one run.
    const runs: Array<{ from: number; to: number }> = [];
    for (let k = 1; k < pts.length; k++) {
      const last = runs[runs.length - 1];
      if (last && dir(k).x * dir(last.to).x + dir(k).y * dir(last.to).y > Math.cos((0.5 * Math.PI) / 180)) {
        last.to = k;
      } else {
        runs.push({ from: k - 1, to: k });
      }
    }
    runs.forEach(({ from, to }) => {
      const d = nearestOnPath(at, [pts[from], pts[to]]).distance;
      if (d < best) {
        best = d;
        run = { a: pts[from], z: pts[to], turnsAtA: from > 0 || atVia(pts[0]), turnsAtZ: to < pts.length - 1 };
      }
    });
  });
  return run as { a: Point; z: Point; turnsAtA: boolean; turnsAtZ: boolean } | null;
};

// What a drawn map says of its link labels: where each is, its problems
// (labelProblems), how each port label stands to the lines (portLabelLines),
// the stacks of port labels out of the order of their lines, and how far
// each port label reaches past an end of its straight run where its line
// turns (`past`).
//
// `between`: how deep a value label of another link reaches into the gap
// between a port label and its line, each value label's link told by the
// order the panel draws them in (ownLinks). portLabelLines takes the link
// nearest a value label's point, and a value label the step has moved can
// lie nearer another link's line than its own.
const read = (container: HTMLElement) => {
  const svg = mapSvg(container)!;
  const boxes = labelBoxes(svg);
  const inks = linkInks(svg, boxes);
  const labels = boxes.filter((b) => b.kind === 'value' || b.kind === 'port');
  const lines = Object.fromEntries(portLabelLines(svg).map((l) => [l.key, l]));
  const owners = inks.length > 0 ? ownLinks(boxes, inks) : [];
  const same = oneLink(inks);
  const between: Record<string, number> = {};
  boxes.forEach((b, i) => {
    if (b.kind === 'port' && lines[b.key]) {
      between[b.key] = Math.max(
        0,
        ...boxes
          .filter((v, k) => v.kind === 'value' && !(owners[k] >= 0 && same(owners[k], owners[i])))
          .map((v) => overlapDepth(lines[b.key].gap, v.corners))
      );
    }
  });
  const past: Record<string, number> = {};
  labels.forEach((b) => {
    if (b.kind !== 'port' || !b.at || inks.length === 0) {
      return;
    }
    let own = 0;
    let least = Infinity;
    inks.forEach((l, k) => {
      const { distance } = nearestOnPath(b.at!, l.path);
      if (distance < least) {
        least = distance;
        own = k;
      }
    });
    const run = runOf(b.at, inks, own);
    if (!run) {
      past[b.key] = 0;
      return;
    }
    const len = Math.hypot(run.z.x - run.a.x, run.z.y - run.a.y);
    const u = { x: (run.z.x - run.a.x) / len, y: (run.z.y - run.a.y) / len };
    const along = b.corners.map((c) => (c.x - run.a.x) * u.x + (c.y - run.a.y) * u.y);
    past[b.key] = Math.max(0, run.turnsAtA ? -Math.min(...along) : 0, run.turnsAtZ ? Math.max(...along) - len : 0);
  });
  return {
    spots: Object.fromEntries(
      labels.map((b) => [b.key, b.corners.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')])
    ),
    corners: Object.fromEntries(labels.map((b) => [b.key, b.corners])),
    at: Object.fromEntries(labels.map((b) => [b.key, b.at])),
    // a label's height: the shorter side of its box
    height: Object.fromEntries(
      labels.map((b) => {
        const [p, q, r] = b.corners;
        return [b.key, Math.min(Math.hypot(q.x - p.x, q.y - p.y), Math.hypot(r.x - q.x, r.y - q.y))];
      })
    ),
    problems: labelProblems(svg).map(({ key, px }) => ({ key, px })),
    lines,
    between,
    stacksOut: portLabelStacks(svg)
      .filter((s) => !s.inOrder)
      .map((s) => s.labels.join(' | ')),
    past,
  };
};
type Drawn = ReturnType<typeof read>;

// A map as a viewer sees it: with the second look or without, or as laid out.
const draw = (seed: number, shape: MapShape, look: 'with' | 'without' | 'laid out'): Drawn => {
  again.on = look === 'with';
  step.on = look !== 'laid out';
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(<WeathermapPanel {...randomMapProps(randomMap(seed, shape))} />);
    return read(container);
  } finally {
    again.on = step.on = true;
    cleanup();
    quiet.forEach((s) => s.mockRestore());
  }
};

const problemsOf = (drawn: Drawn, key: string) => drawn.problems.filter((p) => p.key.split(' × ').includes(key));

// The convex hull of some points (overlapDepth takes convex outlines).
const hull = (points: Point[]): Point[] => {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (pts: Point[]) => {
    const out: Point[] = [];
    for (const p of pts) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) {
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
};

/**
 * Every rule a map with the second look breaks, against the same map
 * without it, as `rule: label (what)`; and the labels that came back.
 *
 * - Only port labels move, and the same labels are drawn.
 * - A label that moves had a problem, and has none now; or it had none, was
 *   lifted off its line for a value label that has since moved from its way
 *   back (laid out, that value label lay between the label's far edge and
 *   its line), and comes straight back toward the line: its point where it
 *   was, the text more than its own height nearer the line.
 * - A label it moves is clearly nearer its own line than any other link's
 *   (AGAIN_NEARER_PX, AGAIN_NEARER_SHARE), and has no value label of another
 *   link between it and its line that it did not have.
 * - On a link that turns (a bend, or an end at a VIA point), a label it
 *   moves stays alongside the straight piece its point is on: past the turn
 *   the line it reads along goes another way, and can run through it.
 * - No label has a problem it did not have, or one it had deeper, and no
 *   stack of port labels is out of the order of its lines that was not.
 */
const rulesBroken = (without: Drawn, now: Drawn, laidOut: () => Drawn) => {
  const broken: string[] = [];
  const back: string[] = [];
  if (Object.keys(now.spots).join('|') !== Object.keys(without.spots).join('|')) {
    broken.push('the same labels are drawn');
  }
  const moved = Object.keys(now.spots).filter((key) => now.spots[key] !== without.spots[key]);
  moved.forEach((key) => {
    if (!key.startsWith('port "')) {
      broken.push(`only port labels move: ${key}`);
      return;
    }
    const [was, is] = [without.lines[key], now.lines[key]];
    if (problemsOf(now, key).length > 0) {
      broken.push(`it moves to a spot with no problem: ${key} (${problemsOf(now, key).map((p) => p.key)})`);
    }
    if (problemsOf(without, key).length === 0) {
      const [from, to] = [without.at[key]!, now.at[key]!];
      const nearer = is.own < was.own - now.height[key];
      if (Math.hypot(from.x - to.x, from.y - to.y) > 0.05 || !nearer) {
        broken.push(`a label with no problem only comes straight back toward its line: ${key}`);
      }
      // Its way back, as it is drawn without the second look: from its far edge to its line.
      const way = hull([...without.corners[key], ...was.gap]);
      const lay = laidOut();
      const why = Object.keys(lay.spots).filter(
        (k) => k.startsWith('value "') && lay.spots[k] !== without.spots[k] && overlapDepth(way, lay.corners[k]) > 0.5
      );
      if (why.length === 0) {
        broken.push(`it comes back only for a value label that has moved from its way: ${key}`);
      }
      back.push(key);
    }
    const need = Math.max(AGAIN_NEARER_PX, AGAIN_NEARER_SHARE * is.own);
    if (!(is.other - is.own >= need - 0.5)) {
      broken.push(
        `it is clearly nearer its own line: ${key} (${is.own.toFixed(2)} px from it, ${is.other.toFixed(2)} from another)`
      );
    }
    if (now.between[key] > Math.max(0.5, without.between[key] + 0.05)) {
      broken.push(`no other link's value label between it and its line: ${key} (${now.between[key].toFixed(2)} px)`);
    }
    if (now.past[key] > Math.max(0.5, without.past[key] + 0.05)) {
      broken.push(`it stays alongside its piece of the line: ${key} (${now.past[key].toFixed(2)} px past the turn)`);
    }
  });
  const before = new Map(without.problems.map((p) => [p.key, p.px]));
  now.problems
    .filter((p) => !(p.px <= (before.get(p.key) ?? 0) + 0.05))
    .forEach((p) => broken.push(`no label has a problem it had not: ${p.key} ${p.px.toFixed(1)} px`));
  now.stacksOut
    .filter((s) => !without.stacksOut.includes(s))
    .forEach((s) => broken.push(`no stack is newly out of order: ${s}`));
  return { broken, moved, back };
};

// Each map of `seeds` with the second look and without: the rules it breaks, and what it did.
const look = (seeds: number[], shape: MapShape) => {
  const broken: string[] = [];
  const out = { maps: 0, changed: 0, moved: 0, back: [] as string[], movedBy: new Map<number, string[]>() };
  for (const seed of seeds) {
    const [without, now] = [draw(seed, shape, 'without'), draw(seed, shape, 'with')];
    let lay: Drawn | null = null;
    const found = rulesBroken(without, now, () => (lay ??= draw(seed, shape, 'laid out')));
    found.broken.forEach((b) => broken.push(`seed ${seed}: ${b}`));
    out.maps++;
    out.changed += found.moved.length > 0 ? 1 : 0;
    out.moved += found.moved.length;
    out.back.push(...found.back.map((key) => `seed ${seed}: ${key}`));
    out.movedBy.set(seed, found.moved);
  }
  return { broken, ...out };
};

describe('the second look at the port labels, on seeded random maps (#722)', () => {
  afterEach(() => {
    again.on = step.on = true;
  });

  // Eighty maps of every shape: straight links, waypoints that bend and
  // ones on the line, VIA points, links side by side.
  test('eighty maps: each label it moves had a problem and has none, or comes straight back toward its line; no map is the worse for it', () => {
    const seen = look(
      Array.from({ length: 80 }, (_, k) => k + 1),
      {}
    );
    expect(seen.broken).toEqual([]);
    // Guard: it moves labels on many of the maps, and brings some back.
    expect(seen.changed).toBeGreaterThan(25);
    expect(seen.moved).toBeGreaterThan(40);
    expect(seen.back.length).toBeGreaterThanOrEqual(3);
  });

  // Maps where it drew a label further along its line with another link's
  // value label between them: one even at the distance the label is laid
  // out at, where the first look does not ask (review of #762).
  test.each([
    ['no waypoints', STRAIGHT, [537, 864, 936, 964, 1149]],
    ['waypoints that bend', BENDS, [182, 366, 407, 435, 587]],
  ] as Array<[string, MapShape, number[]]>)(
    '%s: no label it moves has another link’s value label between it and its line',
    (_, shape, seeds) => {
      const seen = look(seeds, shape);
      expect(seen.broken).toEqual([]);
      // Guard: it moves a label on every one of these maps.
      expect(seeds.filter((seed) => seen.movedBy.get(seed)!.length === 0)).toEqual([]);
    }
  );

  // Maps where it drew a label past its own link's value label, as near
  // another link's line as its own (to a few hundredths of a px on some):
  // it is read as that link's (review of #762).
  test.each([
    ['no waypoints', STRAIGHT, [36, 859, 875, 1162, 1194]],
    ['waypoints that bend', BENDS, [163, 499, 538]],
  ] as Array<[string, MapShape, number[]]>)(
    '%s: every label it moves is clearly nearer its own line than another link’s',
    (_, shape, seeds) => {
      const seen = look(seeds, shape);
      expect(seen.broken).toEqual([]);
      // Guard: it moves labels on these maps.
      expect(seen.moved).toBeGreaterThan(seeds.length);
    }
  );

  // Small maps where no port label has a problem the second look would look
  // for, and a value label has moved from under one that #480 lifted off its
  // line for it: the look is still taken for that label, which comes back.
  test('small maps where only a value label moved: the label lifted for it comes back to its line', () => {
    const seeds = [170, 442, 1016, 1144, 1164, 1420, 1795];
    const seen = look(seeds, SMALL);
    expect(seen.broken).toEqual([]);
    // Every one of these maps has a label that comes back.
    expect(seeds.filter((seed) => !seen.back.some((b) => b.startsWith(`seed ${seed}:`)))).toEqual([]);
  });
});
