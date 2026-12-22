// The short cuts of the label growth (#722, growthShortCuts): a size with no
// room is not tried again until something near is drawn anew, nor a larger
// one, nor in another order. They change no label: each layout here, made
// from a seed, grows to the same sizes and spots with them and without, to
// the last digit, with fewer places asked for. The layouts are what a map
// has: nodes, links with a value label a side that slides along them (a
// group), port labels that step aside, each carried by what moves it, and
// lines some of the labels keep clear of. (On maps drawn by the panel:
// WeathermapPanel.minLabelSize.shortCuts.test.tsx.)
import {
  Around,
  boxShape,
  GrowItem,
  growLabels,
  growthShortCuts,
  nearestClearAlong,
  NO_ROOM,
  Placement,
  Shape,
  shapeBounds,
} from './labelGrowth';

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

type Spot = { x: number; y: number };
const GAP = 1;
const rect = (x: number, y: number, hw: number, hh: number): Shape => ({ cx: x, cy: y, hw, hh, ux: 1, uy: 0 });
const placed = (s: Shape): Placement<Spot> => ({ shapes: [s], spot: { x: s.cx, y: s.cy } });

// A layout of `cols` by `rows` nodes, `apart` map units between them.
const layout = (seed: number, cols = 5, rows = 4, apart = 70) => {
  const rand = seeded(seed);
  const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
  const items: Array<GrowItem<Spot>> = [];
  const work = { places: 0 };
  const add = (item: GrowItem<Spot>) => {
    const { place } = item;
    items.push({
      ...item,
      place: (...args) => {
        work.places++;
        return place(...args);
      },
    });
    return items.length - 1;
  };
  const nodes = Array.from({ length: cols * rows }, (_, n) => {
    const at = {
      x: ((n % cols) + 1) * apart + between(-12, 12),
      y: (Math.floor(n / cols) + 1) * apart * 0.7 + between(-9, 9),
    };
    const wide = between(0.8, 2.2);
    const k = add({
      own: 6,
      max: 14,
      kind: 'node',
      first: true,
      carries: [],
      start: placed(rect(at.x, at.y, 6 * wide, 5)),
      place: (size) => placed(rect(at.x, at.y, size * wide, size * 0.6 + 1.4)),
    });
    return { k, at };
  });
  const marks: Shape[] = [];
  const link = (a: (typeof nodes)[0], z: (typeof nodes)[0], id: number) => {
    const path = [a.at, z.at];
    const length = Math.hypot(z.at.x - a.at.x, z.at.y - a.at.y);
    const [ux, uy] = [(z.at.x - a.at.x) / length, (z.at.y - a.at.y) / length];
    const on = (t: number): Spot => ({ x: a.at.x + ux * t, y: a.at.y + uy * t });
    marks.push({ cx: (a.at.x + z.at.x) / 2, cy: (a.at.y + z.at.y) / 2, hw: length / 2, hh: 0.5, ux, uy });
    [a, z].forEach((node, side) => {
      const home = length * (side === 0 ? 0.36 : 0.64);
      const [lo, hi] = side === 0 ? [0, length / 2] : [length / 2, length];
      const chars = between(1, 2.4);
      const pill = (at: Spot, size: number) => rect(at.x, at.y, size * chars, size * 0.7);
      const portK = items.length + 1;
      const value = add({
        own: 5,
        max: 12,
        kind: 'value',
        group: `${id}`,
        carries: [portK],
        start: placed(pill(on(home), 5)),
        place: (size, around, _alone, stays) => {
          const { hw, hh } = pill(on(0), size);
          const [p, q] = [on(lo), on(hi)];
          const reach = {
            x1: Math.min(p.x, q.x) - hw,
            y1: Math.min(p.y, q.y) - hh,
            x2: Math.max(p.x, q.x) + hw,
            y2: Math.max(p.y, q.y) + hh,
          };
          const inWay = around(reach, (item, isInWay) => (item !== portK || stays?.has(item) === true) && isInWay());
          const t = nearestClearAlong(path, home, lo, hi, hw, hh, inWay.map(shapeBounds), GAP);
          return t === null ? NO_ROOM : placed(pill(on(t), size));
        },
      });
      const text = between(1, 2.5);
      const base = on(length * (side === 0 ? 0.24 : 0.76));
      const label = (size: number, off: number) =>
        rect(base.x - uy * (off + size), base.y + ux * (off + size), size * text, size * 0.5);
      add({
        own: 5,
        max: 12,
        kind: 'port',
        under: value,
        carries: id % 2 ? [value] : [],
        clearOfMarks: (mark) => mark !== id,
        start: placed(label(5, 0)),
        // The first step away from its line that is clear of the value labels.
        place: (size, around: Around) => {
          for (let off = 0; off <= 2 * size; off += size / 2) {
            const s = label(size, off);
            if (around(shapeBounds(s), (item, isInWay) => item >= 0 && isInWay()).length === 0) {
              return placed(s);
            }
          }
          return null;
        },
      });
      items[node.k].carries!.push(value, portK);
    });
  };
  let id = 0;
  nodes.forEach((n, i) => {
    [(i + 1) % cols === 0 ? -1 : i + 1, i + cols, rand() < 0.3 && (i + 1) % cols ? i + cols + 1 : -1].forEach((j) => {
      if (j > 0 && j < nodes.length) {
        link(n, nodes[j], id++);
      }
    });
  });
  const fixed = Array.from({ length: 3 }, () => boxShape({ x1: 0, y1: 0, x2: 6, y2: 6 })).map((s) => ({
    ...s,
    cx: between(0, cols * apart),
    cy: between(0, rows * apart * 0.7),
  }));
  const region = { x1: 10, y1: 10, x2: (cols + 1) * apart, y2: (rows + 1) * apart * 0.7 };
  return { items, marks, fixed, region, work };
};

const grown = (seed: number, on: boolean, ...size: [number?, number?, number?]) => {
  growthShortCuts.on = on;
  try {
    const { items, marks, fixed, region, work } = layout(seed, ...size);
    const { sizes, spots } = growLabels(items, fixed, region, GAP, marks);
    return { sizes, spots, places: work.places, owns: items.map((it) => it.own) };
  } finally {
    growthShortCuts.on = true;
  }
};

// Of the first 60, layouts that come out otherwise when a short cut is broken:
// what moved near a label not seen, the room one of a group has taken for the
// room of all, a group that grew past what it carries held as before. Few,
// as mutation testing runs them for every change it makes.
const SEEDS = [1, 2, 4, 6, 10, 11, 20, 23, 25, 32, 37, 41];

describe('the short cuts of the label growth (#722)', () => {
  test('every label grows to the size and spot it grows to without them', () => {
    const total = { on: 0, off: 0, labels: 0, grew: 0 };
    for (const seed of SEEDS) {
      const apart = [55, 70, 90][seed % 3];
      const [on, off] = [grown(seed, true, 5, 4, apart), grown(seed, false, 5, 4, apart)];
      expect({ seed, sizes: on.sizes, spots: on.spots }).toEqual({ seed, sizes: off.sizes, spots: off.spots });
      total.on += on.places;
      total.off += off.places;
      total.labels += on.sizes.length;
      total.grew += on.sizes.filter((size, k) => size > on.owns[k]).length;
    }
    if (process.env.SCALE_REPORT) {
      process.stdout.write(`${JSON.stringify(total)}\n`);
    }
    // Many labels grow and many are held: both ways are looked at.
    expect(total.grew).toBeGreaterThan(total.labels * 0.2);
    expect(total.grew).toBeLessThan(total.labels * 0.95);
    expect(total.on).toBeLessThan(total.off * 0.75);
  });
});

// A label on a line that slides along it between 0 and 100, and what is in its way.
describe('a size with no room (#722)', () => {
  const PATH = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
  ];
  const slider = (asked: number[], over: Partial<GrowItem<Spot>> = {}): GrowItem<Spot> => ({
    own: 4,
    max: 20,
    start: placed(rect(50, 0, 8, 4)),
    place: (size, around) => {
      asked.push(size);
      const box = { x1: -60, y1: -size, x2: 160, y2: size };
      const t = nearestClearAlong(PATH, 50, 0, 100, 2 * size, size, around(box).map(shapeBounds), GAP);
      return t === null ? NO_ROOM : placed(rect(t, 0, 2 * size, size));
    },
    ...over,
  });

  test('NO_ROOM for the least step ends the search of the sizes between', () => {
    const asked: number[] = [];
    // Held on every side at its own size.
    const walls = [rect(-30, 0, 71, 30), rect(130, 0, 71, 30)];
    const { sizes } = growLabels([slider(asked)], walls, null, GAP);
    expect(sizes).toEqual([4]);
    // The first step (a sixteenth of the way is 2), then the least one.
    expect(asked).toEqual([6, 4.25]);
  });

  // The layout `make` gives, grown without the short cuts and with them: the
  // same, and what each item grew to.
  const bothWays = (make: () => { items: Array<GrowItem<Spot>>; lookReach?: () => number }) => {
    const [long, short] = [false, true].map((on) => {
      growthShortCuts.on = on;
      try {
        const { items, lookReach } = make();
        return growLabels(items, [], null, GAP, [], lookReach);
      } finally {
        growthShortCuts.on = true;
      }
    });
    expect(short).toEqual(long);
    return short;
  };
  // An item drawn where `at` says, whatever is around it.
  const drawnAt = (own: number, max: number, at: (size: number) => Shape, over: Partial<GrowItem<Spot>> = {}) => ({
    own,
    max,
    start: placed(at(own)),
    place: (size: number) => placed(at(size)),
    ...over,
  });

  test('a label of a group is tried again alone when what was in its way has moved off', () => {
    // The blocker, over the first label's line, is moved off it by the last
    // item, after the group had no room for its first step.
    const { sizes, spots } = bothWays(() => ({
      items: [
        slider([], { max: 12, group: 'a' }),
        drawnAt(4, 12, (size) => rect(50, -300, 2 * size, size), { group: 'a' }),
        { ...drawnAt(1, 1, () => rect(50, 9, 80, 4.5)), place: () => placed(rect(50, 60, 80, 4.5)) },
        drawnAt(2, 10, (size) => rect(125, 25, 2, 2 * size), { carries: [2] }),
      ],
    }));
    expect(spots[2]).toEqual({ x: 50, y: 60 });
    expect(sizes[0]).toBeGreaterThan(4);
  });

  test('a label is tried again when the one it carried has been moved off by another', () => {
    // The first item stops at the second, which only the third moves. Then it
    // has nothing to grow past, and grows no further.
    const { sizes, spots } = bothWays(() => ({
      items: [
        drawnAt(4, 12, (size) => rect(0, 0, size, size), { carries: [1] }),
        {
          ...drawnAt(1, 1, () => rect(7, 0, 2, 2)),
          place: (_size, _around, _alone, stays) => (stays?.has(2) ? placed(rect(7, 200, 2, 2)) : null),
        },
        drawnAt(4, 12, (size) => rect(7, 30, 1, 2.5 * size), { carries: [1] }),
      ],
    }));
    expect(spots[1]).toEqual({ x: 7, y: 200 });
    expect(sizes).toEqual([4, 1, 12]);
  });

  test('no room past a label that stays is not no room when that one may move', () => {
    // The first item has no room with its label (the third) left in its way.
    // The second then grows past its own (the fourth), out of the only spot
    // the first one's label may move to: now that one moves.
    const { sizes, spots } = bothWays(() => ({
      items: [
        {
          ...drawnAt(4, 12, (size) => rect(24, 24, size, size), { group: 'a', carries: [2] }),
          place: (size, around, _alone, stays) => {
            const s = rect(24, 24, size, size);
            const inWay = around(
              shapeBounds(s),
              (item, isInWay) => (item !== 2 || stays?.has(2) === true) && isInWay()
            );
            return inWay.length > 0 ? NO_ROOM : placed(s);
          },
        },
        {
          ...drawnAt(4, 12, (size) => rect(200, 24, size, size), { group: 'a', carries: [3] }),
          place: (size, _around, _alone, stays) => placed(rect(200, stays?.has(3) ? 100 : 24, size, size)),
        },
        {
          ...drawnAt(1, 1, () => rect(31, 24, 2, 2)),
          place: (_size, around) => {
            const s = rect(200, 24, 2, 2);
            return around(shapeBounds(s)).length > 0 ? null : placed(s);
          },
        },
        { ...drawnAt(1, 1, () => rect(207.3, 24, 2, 2)), place: () => null },
      ],
    }));
    expect(spots[2]).toEqual({ x: 200, y: 24 });
    expect(sizes[0]).toBeGreaterThan(4);
  });

  test('a label is tried again when labels are looked for further away', () => {
    // How far the first item looks changes as the last one grows (lookReach):
    // nothing near it has moved.
    const { sizes } = bothWays(() => {
      let reach = 0;
      const at = (size: number) => rect(0, 0, size, size);
      return {
        lookReach: () => reach,
        items: [
          { ...drawnAt(4, 12, at, { group: 'a' }), place: (size) => (reach > 0 ? placed(at(size)) : NO_ROOM) },
          drawnAt(4, 12, (size) => rect(200, 0, size, size), { group: 'a' }),
          {
            ...drawnAt(4, 12, (size) => rect(900, 900, size, size)),
            place: (size) => {
              reach = 10;
              return placed(rect(900, 900, size, size));
            },
          },
        ],
      };
    });
    expect(sizes[0]).toBeGreaterThan(4);
  });
});
