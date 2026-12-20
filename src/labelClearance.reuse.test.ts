// What a pass of the clearance step that goes on from the pass before it
// (ClearMemo, labelClearance.ts, #722) looks at again. A label that is as it
// was, with nothing changed in the buckets of the grids it looks in, meets
// what it met, and has what that pass found for it without going through
// everything round it again ("gathering"). A pass that looks in another
// layout's pass (`also`) does the same with what that pass found. Every
// pass still gives exactly the spots, and comes to the count, of a pass
// with nothing kept.
//
// Seeded random maps, as in labelClearance.test.ts: nodes, links between them
// with lines and arrowheads, a pill on each half of each link and a port
// label at each end.
import {
  arrowObstacle,
  clearLabels,
  clearMemo,
  ClearMemo,
  GAP,
  Label,
  lineObstacles,
  memoFrom,
  nearAnyOf,
  Obstacle,
  Point,
  Spot,
} from './labelClearance';
import { boxIndex } from './labelGrowth';
import type { Box } from './utils';

// mulberry32, as scripts/perf/large-map.js has it: the same maps every run.
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const node = (cx: number, cy: number, hw: number, hh: number): Obstacle => ({
  kind: 'node',
  shape: { cx, cy, hw, hh, ux: 1, uy: 0 },
});

interface Layout {
  labels: Label[];
  things: Obstacle[];
}
// `wide` x `high` px; with `near`, each link joins a node to one of the
// `near` nodes nearest it, as on a real map, not to any node.
const mapOf = (seed: number, nodes: number, links: number, wide = 720, high = 420, near = 0): Layout => {
  const random = seeded(seed);
  const at = Array.from({ length: nodes }, () => ({ x: 40 + random() * wide, y: 40 + random() * high }));
  const things: Obstacle[] = at.map((p) => node(p.x, p.y, 22, 11));
  const pills: Label[] = [];
  const ports: Label[] = [];
  const nearest = (a: number) =>
    at
      .map((p, k) => ({ k, d: Math.hypot(p.x - at[a].x, p.y - at[a].y) }))
      .filter(({ k }) => k !== a)
      .sort((x, y) => x.d - y.d)
      .slice(0, near)
      .map(({ k }) => k);
  for (let i = 0; i < links; i++) {
    const a = Math.floor(random() * nodes);
    const z = near > 0 ? nearest(a)[Math.floor(random() * near)] : (a + 1 + Math.floor(random() * (nodes - 1))) % nodes;
    const [p, q] = [at[a], at[z]];
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length < 30) {
      continue;
    }
    const dir = { x: (q.x - p.x) / length, y: (q.y - p.y) / length };
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    things.push(...lineObstacles([p, mid], 4, i), ...lineObstacles([q, mid], 4, i));
    const head = (tip: Point, s: number) => {
      const base = { x: tip.x - dir.x * 10 * s, y: tip.y - dir.y * 10 * s };
      return arrowObstacle(
        tip,
        { x: base.x + dir.y * 5, y: base.y - dir.x * 5 },
        { x: base.x - dir.y * 5, y: base.y + dir.x * 5 },
        i
      )!;
    };
    things.push(head(mid, 1), head(mid, -1));
    const hw = 16 + random() * 14;
    const along = hw * Math.abs(dir.x) + 9 * Math.abs(dir.y);
    const beside = Math.ceil(hw * Math.abs(dir.y) + 9 * Math.abs(dir.x) + 2 + GAP);
    const reach = Math.max(0, length / 2 - 10 - along);
    [0, 1].forEach((side) => {
      const t = side === 0 ? length * 0.3 : length * 0.7;
      pills.push({
        kind: 'value',
        link: i,
        hw,
        hh: 9,
        ux: 1,
        uy: 0,
        path: [p, q],
        at: t,
        lo: side === 0 ? 0 : length - reach,
        hi: side === 0 ? reach : length,
        far: side === 0 ? [0, length / 2] : [length / 2, length],
        across: 0,
        ranges: [[-beside, beside]],
      });
      const from = side === 0 ? p : q;
      const s = side === 0 ? 1 : -1;
      const start = { x: from.x + dir.x * s * 30, y: from.y + dir.y * s * 30 };
      const room = Math.max(0, length / 2 - 30 - 20);
      ports.push({
        kind: 'port',
        link: i,
        hw: 18,
        hh: 4,
        ux: dir.x,
        uy: dir.y,
        path: [start, { x: start.x + dir.x * s * (room + 1), y: start.y + dir.y * s * (room + 1) }],
        at: 0,
        lo: 0,
        hi: room,
        across: 9,
        ranges: [
          [9, 40],
          [-40, -9],
        ],
        staysOnItsSide: true,
      });
    });
  }
  return { labels: [...pills, ...ports], things };
};
// The same map as other objects, number for number.
const copyOf = (map: Layout): Layout => structuredClone(map);

interface Pass {
  spots: Array<Spot | null>;
  // the labels the pass looked for a spot for (or found as they were)
  looked: number;
  // and of those, the ones it gathered everything round again for: what
  // they met is not what the memo, or the one looked in, had for them
  gathered: number;
}
const passWith = (
  map: Layout,
  memo: ClearMemo,
  { region = null, budget, also = null }: { region?: Box | null; budget?: number; also?: ClearMemo | null } = {}
): Pass => {
  const kept = [memo.found.slice(), also?.found.slice() ?? []];
  const spots = clearLabels(map.labels, map.things, region, budget, memo, also);
  let looked = 0;
  let gathered = 0;
  map.labels.forEach((_, i) => {
    if (memo.when[i] === memo.passes) {
      looked++;
      const met = memo.found[i]!.met;
      gathered += kept.every((found) => found[i]?.met !== met) ? 1 : 0;
    }
  });
  return { spots, looked, gathered };
};
// What a pass with nothing kept gives, and the looking it counts.
const alone = (map: Layout, region: Box | null = null, budget?: number) => {
  const memo = clearMemo();
  return { spots: clearLabels(map.labels, map.things, region, budget, memo), pass: memo.pass };
};

describe('a pass that goes on from the one before gathers again only round what changed (#722)', () => {
  // A big map drawn small, as the scale maps are: 300 nodes, 700 links
  // between near nodes, 2,800 labels, most of them with something in their way.
  const dense = () => mapOf(5, 300, 700, 2400, 1400, 4);

  test('the same labels and things again, as other objects: no label is gathered again', () => {
    const memo = clearMemo();
    const first = passWith(dense(), memo);
    // Guard: the map has many labels with something in their way.
    expect(first.looked).toBeGreaterThan(1000);
    expect(first.gathered).toBe(first.looked);
    const again = passWith(copyOf(dense()), memo);
    expect(again.spots).toEqual(first.spots);
    expect(again.looked).toBe(first.looked);
    expect(again.gathered).toBe(0);
  });

  test('one pill wider, or one node moved: only the labels round it are gathered again', () => {
    const wider = dense();
    const k = wider.labels.findIndex((l, i) => l.kind === 'value' && i > 40);
    wider.labels[k] = { ...wider.labels[k], hw: wider.labels[k].hw + 6 };
    const moved = dense();
    moved.things[7] = node(moved.things[7].shape.cx + 12, moved.things[7].shape.cy - 5, 22, 11);
    for (const map of [wider, moved]) {
      const memo = clearMemo();
      const first = passWith(dense(), memo);
      const next = passWith(map, memo);
      expect(next.spots).toEqual(alone(map).spots);
      expect(memo.pass).toBe(alone(map).pass);
      // Guard: something round the change is looked at again.
      expect(next.gathered).toBeGreaterThan(0);
      expect(next.gathered).toBeLessThan(first.looked / 25);
    }
  });

  // A run of passes on one memo, each changing something as the panel's
  // passes and refreshes do, and passes on copies of it (memoFrom) between:
  // every one gives the spots and the count of a pass with nothing kept.
  test('a run of passes, each changing something, on seeded random maps: what a pass with nothing kept gives', () => {
    let gathered = 0;
    let looked = 0;
    for (let seed = 1; seed <= 16; seed++) {
      const random = seeded(1000 + seed);
      const int = (n: number) => Math.floor(random() * n);
      const start =
        seed % 2 ? mapOf(seed, 8 + int(24), 16 + int(50)) : mapOf(seed, 40 + int(40), 80 + int(80), 1400, 900, 4);
      let map = copyOf(start);
      let region: Box | null = null;
      let budget: number | undefined;
      let memo = clearMemo();
      const memos: ClearMemo[] = [memo];
      for (let step = 0; step < 10; step++) {
        const next = copyOf(map);
        const change =
          step === 0
            ? 'none'
            : ['same', 'wider', 'node', 'held', 'line', 'drop', 'add', 'region', 'budget', 'back'][int(10)];
        const pick = (n: number) => int(Math.max(1, n));
        if (change === 'wider') {
          const k = pick(next.labels.length);
          next.labels[k] = { ...next.labels[k], hw: next.labels[k].hw + 1 + int(10) };
        } else if (change === 'node') {
          const k = pick(next.things.findIndex((o) => o.kind !== 'node'));
          const s = next.things[k].shape;
          next.things[k] = node(s.cx + int(41) - 20, s.cy + int(41) - 20, s.hw, s.hh);
        } else if (change === 'held') {
          // Some labels held where they are, and kept clear of where they start, as the panel holds them.
          for (let n = 0; n < 3; n++) {
            const k = pick(next.labels.length);
            next.labels[k] = { ...next.labels[k], fixed: true };
          }
          next.things.push(node(int(800), int(500), 20, 9));
        } else if (change === 'line') {
          const k = next.things.findIndex((o, j) => o.kind === 'line' && j > int(next.things.length));
          if (k >= 0) {
            next.things[k] = { ...next.things[k], shape: { ...next.things[k].shape, hh: 1 + int(6) } };
          }
        } else if (change === 'drop') {
          next.things.pop();
          next.labels.pop();
        } else if (change === 'add') {
          next.things.push(node(int(800), int(500), 5 + int(20), 5 + int(10)));
        } else if (change === 'region') {
          region = region ? null : { x1: int(100), y1: int(100), x2: 600 + int(200), y2: 400 + int(100) };
        } else if (change === 'budget') {
          budget = budget === undefined ? 2000 + int(20000) : undefined;
        } else if (change === 'back') {
          map = copyOf(start);
          Object.assign(next, copyOf(start));
        }
        // Now and then a copy of what a pass found, gone on from (as the
        // panel's passes after the first are), or an older one gone back to.
        const turn = int(4);
        if (turn === 0) {
          memo = memoFrom(memo);
          memos.push(memo);
        } else if (turn === 1) {
          memo = memos[int(memos.length)];
        } else if (turn === 2) {
          memo = clearMemo();
          memos.push(memo);
        }
        // And now and then another of the run's memos looked in, as the
        // panel's layouts look in each other's passes.
        const also = int(3) === 0 ? memos[int(memos.length)] : null;
        const pass = passWith(next, memo, { region, budget, also });
        const want = alone(next, region, budget);
        expect(pass.spots).toEqual(want.spots);
        expect(memo.pass).toBe(want.pass);
        gathered += pass.gathered;
        looked += pass.looked;
        map = next;
      }
    }
    // Guard: the passes do find most labels as they were, and do gather some again.
    expect(looked).toBeGreaterThan(10000);
    expect(gathered).toBeGreaterThan(looked / 20);
    expect(gathered).toBeLessThan(looked * 0.8);
  });
});

// The panel's settled layout puts back every label that moved to or from
// near a label left worse off, within each reach in turn (LABEL_REACH): it
// finds those labels in grids of where they are now and were laid out.
describe('the labels near a label, found in grids: every one going through all of them finds (#722)', () => {
  test('on seeded random boxes, at each reach the settled layout looks within', () => {
    let found = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const random = seeded(3000 + seed);
      const boxesOf = (count: number): Box[] =>
        Array.from({ length: count }, () => {
          const [x, y, w, h] = [random() * 1600, random() * 900, 20 + random() * 60, 8 + random() * 10];
          return { x1: x, y1: y, x2: x + w, y2: y + h };
        });
      const count = 50 + Math.floor(random() * 400);
      const [now, laidOut] = [boxesOf(count), boxesOf(count)];
      const lookups = [boxIndex(now), boxIndex(laidOut)];
      for (const within of [2, 40, 160, Infinity]) {
        const near = (a: Box, b: Box) =>
          a.x1 - within < b.x2 && b.x1 - within < a.x2 && a.y1 - within < b.y2 && b.y1 - within < a.y2;
        for (let n = 0; n < 10; n++) {
          const k = Math.floor(random() * count);
          const where = [now[k], laidOut[k], ...boxesOf(1)];
          const got = nearAnyOf(k, where, within, lookups);
          const want = now
            .map((_, j) => j)
            .filter((j) => j === k || where.some((b) => near(now[j], b) || near(laidOut[j], b)));
          expect(want.filter((j) => !got.includes(j))).toEqual([]);
          expect(got).toEqual([...new Set(got)].sort((a, b) => a - b));
          found += want.length;
        }
      }
    }
    // Guard: the boxes are near one another at every reach, and further out there are more.
    expect(found).toBeGreaterThan(20 * 10 * 4 * 3);
  });
});

describe('a pass that looks in another layout’s pass gathers only round what the two differ in (#722)', () => {
  const dense = () => mapOf(5, 300, 700, 2400, 1400, 4);

  test('a layout of the same labels, with nothing to go on from, that looks in another: no label is gathered', () => {
    const there = clearMemo();
    const first = passWith(dense(), there);
    const memo = clearMemo();
    const pass = passWith(copyOf(dense()), memo, { also: there });
    const want = alone(dense());
    expect(pass.spots).toEqual(want.spots);
    expect(memo.pass).toBe(want.pass);
    // What it knows from the other is counted as looked for, and as spared.
    expect(memo.work).toBe(want.pass);
    expect(memo.spared).toBe(memo.work);
    // Guard: it finds as many labels as the other pass did.
    expect(first.looked).toBeGreaterThan(1000);
    expect(pass.looked).toBe(first.looked);
    expect(pass.gathered).toBe(0);
  });

  test('two port labels laid out elsewhere, as for a pair the rule is left out for: only the labels round them are gathered', () => {
    const there = clearMemo();
    const first = passWith(dense(), there);
    const other = dense();
    const ports = other.labels.flatMap((l, i) => (l.kind === 'port' && i % 97 === 0 ? [i] : [])).slice(0, 2);
    ports.forEach((i) => (other.labels[i] = { ...other.labels[i], across: -other.labels[i].across }));
    // In a pass of its own, and in one that goes on from a pass of its own
    // while it looks in the other's (as the passes after the first do).
    const memo = clearMemo();
    const pass = passWith(other, memo, { also: there });
    const onward = memoFrom(memo);
    const next = passWith(copyOf(other), onward, { also: there });
    const want = alone(other);
    for (const [p, m] of [
      [pass, memo],
      [next, onward],
    ] as const) {
      expect(p.spots).toEqual(want.spots);
      expect(m.pass).toBe(want.pass);
    }
    expect(onward.work).toBe(0);
    // Guard: the two labels are there, and something round them is looked at again.
    expect(ports).toHaveLength(2);
    expect(pass.gathered).toBeGreaterThan(0);
    expect(pass.gathered).toBeLessThan(first.looked / 15);
    expect(next.gathered).toBe(0);
  });

  // A refresh's passes after the first go on from that pass and look in the
  // same pass of the render before: what a label has from the pass before
  // it is taken first, and counts no looking; only what it has from the
  // other is looked for, and spared.
  test('a pass that goes on from its own and looks in another of the same map: it gathers nothing, and spares only what its own did not have', () => {
    const before = clearMemo();
    passWith(dense(), before);
    // A pill the labels round it make way for differently, by a few px.
    const wider = dense();
    const k = 333;
    wider.labels[k] = { ...wider.labels[k], hw: wider.labels[k].hw + 6 };
    const there = clearMemo();
    passWith(wider, there);
    const own = memoFrom(before);
    const plain = passWith(copyOf(wider), own);
    const memo = memoFrom(before);
    const pass = passWith(copyOf(wider), memo, { also: there });
    expect(pass.spots).toEqual(plain.spots);
    expect(memo.pass).toBe(own.pass);
    expect(memo.work).toBe(own.work);
    expect(memo.spared).toBe(memo.work);
    expect(pass.gathered).toBe(0);
    // Guard: of the labels the pass alone gathered again, some had what
    // they had from the pass before (they count no looking), and some not.
    const again = wider.labels
      .map((_, i) => i)
      .filter((i) => own.when[i] === own.passes && own.found[i]!.met !== before.found[i]?.met);
    const spent = again.reduce((sum, i) => sum + own.found[i]!.spent, 0);
    expect(wider.labels[k].kind).toBe('value');
    expect(plain.gathered).toBe(again.length);
    expect(own.work).toBeGreaterThan(0);
    expect(spent).toBeGreaterThan(own.work);
  });
});
