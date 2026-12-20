// A value label pushed off its node keeps reading as its own link's (#722),
// on seeded random maps (src/test/randomMaps.ts): maps of shapes no saved map
// has, the same ones every run.
//
// Each map is drawn with the value labels' `near` (as the panel draws them)
// and without it (as 1.8.9 drew them: the nearest clear spot, however far off
// its line), and the panel's first pass of the value labels is taken from
// clearLabels as it is called:
//
// - a value label further off its line than a pill's height (`near`) has no
//   clear spot within `near` that is nearer its own line than any other
//   link's: clearLabels is asked again for one, for that label alone, with
//   the others where they were drawn;
// - no label that stays home without `near` moves with it;
// - a map none of whose value labels is further off than that without
//   `near` is drawn exactly as without it.
//
// Text is measured as a browser does (measureTextLikeABrowser).
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { clearLabels, Label, Obstacle, Point, shapeDepth, Spot, TOUCH, withinNear } from './labelClearance';
import { MapShape, randomMap, randomMapProps } from './test/randomMaps';
import { mapSvg, measureTextLikeABrowser } from './test/labelBoxes';
import { Shape } from './labelGrowth';

jest.mock('@grafana/ui', () => ({ ...jest.requireActual('@grafana/ui'), TooltipPlugin: () => null }));
// Whether the value labels keep `near` (`near.on`), and the value labels'
// passes as clearLabels was called for them.
const near = { on: true };
interface Pass {
  labels: Label[];
  obstacles: Obstacle[];
  region: unknown;
  out: Array<Spot | null>;
}
const passes: Pass[] = [];
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    clearLabels: (labels: Label[], obstacles: Obstacle[], region: unknown, ...rest: unknown[]) => {
      const pills = labels.length > 0 && labels.every((l) => l.kind === 'value');
      const given = pills && !near.on ? labels.map(({ near: _near, ...l }) => l) : labels;
      const out = actual.clearLabels(given, obstacles, region, ...rest);
      if (pills) {
        passes.push({ labels: given, obstacles, region, out });
      }
      return out;
    },
  };
});
jest.setTimeout(240000);
measureTextLikeABrowser();

const SEEDS = Array.from({ length: 120 }, (_, k) => 9100 + k);
// Three to five nodes in a third of the panel: short links, their value
// labels pushed off the nodes, often beside a node far off their line.
const CROWDED: MapShape = { nodes: [3, 5], links: [3, 6], area: [300, 200] };

const shapeAt = (l: Label, c: Point): Shape => ({ cx: c.x, cy: c.y, hw: l.hw, hh: l.hh, ux: l.ux, uy: l.uy });
// Further off its line across than a pill's height (`near`).
const farOff = (l: Label, spot: Spot) => l.near !== undefined && Math.abs(spot.across) > l.near + 1e-6;
// A centre's distance from a line's middle, end to end, and from a path.
const fromMiddle = (c: Point, s: Shape) => {
  const along = Math.max(-s.hw, Math.min(s.hw, (c.x - s.cx) * s.ux + (c.y - s.cy) * s.uy));
  return Math.hypot(c.x - s.cx - s.ux * along, c.y - s.cy - s.uy * along);
};
const fromPath = (c: Point, path: Point[]) => {
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    const [p, q] = [path[i - 1], path[i]];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (!(len > 0)) {
      continue;
    }
    const t = Math.max(0, Math.min(len, ((c.x - p.x) * (q.x - p.x) + (c.y - p.y) * (q.y - p.y)) / len));
    best = Math.min(best, Math.hypot(c.x - p.x - ((q.x - p.x) * t) / len, c.y - p.y - ((q.y - p.y) * t) / len));
  }
  return best;
};

interface Drawn {
  markup: string;
  first: Pass | undefined;
  all: Pass[];
}
const draw = (seed: number, shape: MapShape, withNear: boolean): Drawn => {
  near.on = withNear;
  passes.length = 0;
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(<WeathermapPanel {...randomMapProps(randomMap(seed, shape))} />);
    return { markup: mapSvg(container)?.outerHTML ?? '', first: passes[0], all: passes.slice() };
  } finally {
    near.on = true;
    cleanup();
    quiet.forEach((s) => s.mockRestore());
  }
};

// The value labels of a pass further off their line than about a pill's
// height while a clear spot within `near`, nearer their own line than any
// other link's, is there: clearLabels asked again for each alone, with the
// others where the pass put them, for a clear spot within `near` (clearOnly).
const fartherThanNeeded = (pass: Pass): string[] =>
  pass.labels.flatMap((l, i) => {
    const spot = pass.out[i];
    if (!spot || !farOff(l, spot)) {
      return [];
    }
    // The others where the pass drew them: moved, or home.
    const others: Obstacle[] = pass.labels.flatMap((o, k) =>
      k === i
        ? []
        : [{ kind: 'label' as const, link: o.link, shape: pass.out[k] ? shapeAt(o, pass.out[k]!.centre) : homeOf(o) }]
    );
    const things = [...pass.obstacles, ...others];
    const within = (r: Array<[number, number]>) => withinNear(r, l.near!);
    const alone: Label = {
      ...l,
      near: undefined,
      fixed: false,
      clearOnly: true,
      ranges: within(l.ranges),
      farRanges: within(l.farRanges ?? l.ranges),
    };
    const [there] = clearLabels([alone], things, pass.region as never);
    if (!there) {
      return [];
    }
    const shape = shapeAt(l, there.centre);
    const clear = things.every(
      (o) => ((o.kind === 'line' || o.kind === 'arrow') && o.link === l.link) || shapeDepth(shape, o.shape) <= TOUCH
    );
    const own = fromPath(there.centre, l.path);
    const readsOwn = pass.obstacles.every(
      (o) =>
        !((o.kind === 'line' || o.kind === 'arrow') && o.link !== l.link) || fromMiddle(there.centre, o.shape) > own
    );
    return clear && readsOwn
      ? [
          `link ${l.link}: ${Math.abs(spot.across).toFixed(1)} across (near ${l.near!.toFixed(1)}), clear at ${there.across.toFixed(1)}`,
        ]
      : [];
  });
// A label where it is laid out: its centre at `at` along its path, `across` to its left.
const homeOf = (l: Label): Shape => {
  let left = l.at;
  for (let i = 1; i < l.path.length; i++) {
    const [p, q] = [l.path[i - 1], l.path[i]];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (left <= len || i === l.path.length - 1) {
      const [ux, uy] = [(q.x - p.x) / len, (q.y - p.y) / len];
      return shapeAt(l, { x: p.x + ux * left + uy * l.across, y: p.y + uy * left - ux * l.across });
    }
    left -= len;
  }
  return shapeAt(l, l.path[0]);
};

// Whether a pass has a value label pushed further off its line than beside
// it (its own stretches across), and further than a pill's height or
// nearer another link's line than its own: one `near` is for.
const needsNear = (pass: Pass) =>
  pass.labels.some((l, i) => {
    const spot = pass.out[i];
    const beside = Math.max(Math.abs(l.across), ...l.ranges.flat().map(Math.abs));
    if (!spot || l.near === undefined || Math.abs(spot.across) <= beside + 1e-6) {
      return false;
    }
    const own = fromPath(spot.centre, l.path);
    return (
      farOff(l, spot) ||
      pass.obstacles.some(
        (o) =>
          (o.kind === 'line' || o.kind === 'arrow') &&
          o.link !== l.link &&
          fromMiddle(spot.centre, o.shape) <= own + 1e-6
      )
    );
  });

// The value labels' first pass of a map drawn without `near`, given the
// `near` each has when drawn with it.
const withNear = (before: Pass, now: Pass | undefined): Pass => ({
  ...before,
  labels: before.labels.map((l, i) => ({ ...l, near: now?.labels[i]?.near })),
});

// Guards, of the maps drawn without `near`: how many value labels have a
// clear spot within `near` they did not take (crowded maps have some), and
// how many maps have no label `near` is for (most of any maps).
describe.each([
  ['any', {} as MapShape, { clearNear: 0, same: 90 }],
  ['crowded', CROWDED, { clearNear: 1, same: 40 }],
])('random maps (%s): a pushed value label keeps near its own line (#722)', (_name, shape, guards) => {
  let maps: Array<{ seed: number; before: Drawn; now: Drawn }> = [];
  beforeAll(() => {
    maps = SEEDS.map((seed) => ({ seed, before: draw(seed, shape, false), now: draw(seed, shape, true) }));
  });

  test('none is further off its line than a pill’s height while a clear spot within `near` reads with its own line', () => {
    const broken = maps.flatMap(({ seed, now }) =>
      now.first ? fartherThanNeeded(now.first).map((s) => `${seed}: ${s}`) : []
    );
    expect(broken).toEqual([]);
    // Guards: without `near`, value labels further off than that; on crowded
    // maps, some with a clear spot within it.
    const was = maps.flatMap(({ before, now }) => (before.first ? [withNear(before.first, now.first)] : []));
    expect(
      was.flatMap((p) => p.out.filter((spot, i) => spot !== null && farOff(p.labels[i], spot))).length
    ).toBeGreaterThan(0);
    expect(was.flatMap(fartherThanNeeded).length).toBeGreaterThanOrEqual(guards.clearNear);
  });

  test('no label that stays home without `near` moves', () => {
    const moved = maps.flatMap(({ seed, before, now }) =>
      before.first && now.first
        ? before.first.out.flatMap((spot, i) =>
            spot === null && now.first!.out[i] !== null ? [`${seed}: label ${i}`] : []
          )
        : []
    );
    expect(moved).toEqual([]);
  });

  test('a map with no value label pushed off its line further than a pill’s height, or nearer another link’s line, without `near` is drawn exactly as without it', () => {
    let same = 0;
    const changed = maps.flatMap(({ seed, before, now }) => {
      if (before.all.some((pass) => needsNear(withNear(pass, now.first)))) {
        return [];
      }
      same++;
      return before.markup === now.markup ? [] : [`${seed}`];
    });
    expect(changed).toEqual([]);
    expect(same).toBeGreaterThanOrEqual(guards.same);
  });
});
