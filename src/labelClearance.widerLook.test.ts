// The second look at a label (#722): what `clearOnly`, `far` for a port
// label and `back` do in the clearance step (labelClearance.ts), and what
// the second look may cost. src/labelClearance.test.ts has the step itself.
import {
  AGAIN_NEARER_PX,
  AGAIN_NEARER_SHARE,
  AGAIN_WORK,
  againBudget,
  clearLabels,
  clearLabelsAgain,
  clearMemo,
  Label,
  LABEL_WORK,
  Obstacle,
  WORK_BUDGET,
} from './labelClearance';

// A port label 20 × 8 on a level link from (0, 0) to the right, laid out
// `across` above the line (the left of its direction, as drawn), its point
// free to slide `hi` along and its text to lift to 43 either side.
const port = (across: number, hi: number, more: Partial<Label> = {}): Label => ({
  kind: 'port',
  link: 1,
  hw: 10,
  hh: 4,
  ux: 1,
  uy: 0,
  path: [
    { x: 0, y: 0 },
    { x: (more.far?.[1] ?? hi) + 1, y: 0 },
  ],
  at: 0,
  lo: 0,
  hi,
  across,
  ranges: [
    [-43, -11],
    [11, 43],
  ],
  staysOnItsSide: true,
  ...more,
});
// A box, level: a node, or a value label (of link `link`).
const box = (kind: 'node' | 'label', x1: number, y1: number, x2: number, y2: number, link?: number): Obstacle => ({
  kind,
  link,
  shape: { cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, hw: (x2 - x1) / 2, hh: (y2 - y1) / 2, ux: 1, uy: 0 },
});
// Another link's line, level, 4 wide, at height `y`.
const line = (y: number, x1 = -300, x2 = 300): Obstacle => ({
  kind: 'line',
  link: 9,
  shape: { cx: (x1 + x2) / 2, cy: y, hw: (x2 - x1) / 2, hh: 2, ux: 1, uy: 0 },
});

describe('a label that takes a clear spot or none (clearOnly)', () => {
  // Nodes left and right of a gap 15 wide: the label, 20 wide, fits nowhere.
  const squeezed = [box('node', -300, -100, 5, 100), box('node', 20, -100, 300, 100)];

  test('with no clear spot it stays, where the first look takes the spot it overlaps least', () => {
    // Guard: the first look does move it, into the gap.
    const first = clearLabels([port(11, 40)], squeezed)[0];
    expect(first).not.toBeNull();
    expect(first!.at).toBeGreaterThan(0);
    expect(clearLabels([port(11, 40, { clearOnly: true })], squeezed)).toEqual([null]);
  });

  test('it does not take the home of a label still to come, where the first look does and has that label move', () => {
    // A line through the first label, the far side of its line under a node,
    // and no lift: its only way is along, to where the second label is.
    const things = [line(-11, -300, 12), box('node', -300, 2, 300, 100)];
    const flat: Partial<Label> = {
      ranges: [
        [-11, -11],
        [11, 11],
      ],
    };
    const second = {
      ...port(11, 0, flat),
      link: 2,
      path: [
        { x: 40, y: 0 },
        { x: 41, y: 0 },
      ],
    };
    const first = clearLabels([port(11, 55, flat), second], things);
    // Guard: the first look slides it onto the second label's home, and that label has nowhere to go.
    expect(first[0]).not.toBeNull();
    expect(first[0]!.at).toBeGreaterThan(20);
    expect(first[0]!.at).toBeLessThan(40);
    const strict = { ...flat, clearOnly: true };
    expect(clearLabels([port(11, 55, strict), { ...second, clearOnly: true }], things)).toEqual([null, null]);
    // With room past the second label it goes there, clear of the line and of the label.
    const [past] = clearLabels([port(11, 80, strict), { ...second, clearOnly: true }], things);
    expect(past!.at).toBeCloseTo(61, 1);
  });

  test('a clear spot it takes is clear of everything by the gap a moved label keeps', () => {
    const [spot] = clearLabels([port(11, 60, { clearOnly: true })], [box('node', -300, -40, 12, -2)]);
    expect(spot).not.toBeNull();
    // Along its line, past the edge of the node: 12 + its half width + 1.
    expect(spot!.across).toBe(11);
    expect(spot!.at).toBeCloseTo(23, 1);
  });
});

// A spot the second look takes is read as its own line's (review of #762).
describe('a port label the second look moves is by its own line', () => {
  test('it takes no spot as near another link’s line as its own: clearly nearer, by AGAIN_NEARER_PX at least', () => {
    expect(AGAIN_NEARER_PX).toBe(5);
    // Another link's line through it, level with its middle, ending at 12:
    // just past that end its middle is 11 from the end and 11 from its own
    // line. It goes to the other side of its own line instead, 22 from it.
    const [spot] = clearLabels([port(11, 60, { clearOnly: true })], [line(-11, -300, 12)]);
    expect(spot).toEqual({ at: 0, across: -11, centre: { x: 0, y: 11 } });
    // Guard: the first look takes the spot past the end, as it always has.
    const [first] = clearLabels([port(11, 60)], [line(-11, -300, 12)]);
    expect(first!.across).toBe(11);
    expect(first!.at).toBeCloseTo(23, 1);
  });

  test('between two lines too near for that, it stays on the one it is on', () => {
    // Laid out 18 off its line, on the next link's line, and the same below.
    // Clear of either stroke it is 7 from its own line at best, and 11 from the other.
    const things = [line(-18), line(18)];
    const near: Partial<Label> = {
      ranges: [
        [-50, -18],
        [18, 50],
      ],
      farRanges: [
        [-50, -7],
        [7, 50],
      ],
    };
    expect(clearLabels([port(18, 0, { ...near, clearOnly: true })], things)).toEqual([null]);
    // Guard: 20 apart, it is 7 from its own line and 13 from the other: it goes there.
    const [spot] = clearLabels([port(20, 0, { ...near, clearOnly: true })], [line(-20), line(20)]);
    expect(Math.abs(spot!.across)).toBe(7);
  });

  test('further off its line, clearly nearer it means by AGAIN_NEARER_SHARE of the way', () => {
    expect(AGAIN_NEARER_SHARE).toBe(0.15);
    // Lifted 60 off its line, with a node over it: its only way is along,
    // past the node, 60 from its line. Another link's line runs level beyond
    // it, 68 from its middle: nearer its own by 8, more than AGAIN_NEARER_PX
    // and less than 15 % of 60.
    const lifted: Partial<Label> = {
      clearOnly: true,
      ranges: [[60, 60]],
    };
    const node = box('node', -300, -100, 30, -40);
    expect(clearLabels([port(60, 60, lifted)], [node, line(-128)])).toEqual([null]);
    // Guard: 70 from its middle (more than 15 % of 60 further), it goes past the node.
    const [spot] = clearLabels([port(60, 60, lifted)], [node, line(-130)]);
    expect(spot!.across).toBe(60);
    expect(spot!.at).toBeCloseTo(41, 1);
  });

  test('it takes no spot with another link’s label between it and its line, at any distance from it', () => {
    // A node over it and under its line, and another link's value label
    // hanging just under where it would be once past the node, between it
    // and its line: there, at the distance it is laid out at, it would be
    // read with that label. It goes on past that label too.
    const things = [box('node', -300, -100, 30, -5), box('node', -300, 1, 300, 100), box('label', 35, -5, 45, -1, 2)];
    const [spot] = clearLabels([port(11, 80, { clearOnly: true })], things);
    expect(spot!.across).toBe(11);
    // Clear of that label along: its 20 px of text all past 45.
    expect(spot!.at).toBeGreaterThan(55);
    // Guard: the first look takes the spot just past the node, as it always has.
    const [first] = clearLabels([port(11, 80)], things);
    expect(first!.at).toBeCloseTo(41, 1);
    // And its own link's value label there is no matter: it is laid out that way.
    const own = [...things.slice(0, 2), box('label', 35, -5, 45, -1, 1)];
    expect(clearLabels([port(11, 80, { clearOnly: true })], own)[0]!.at).toBeCloseTo(41, 1);
  });
});

describe('a port label that looks further (far, farRanges)', () => {
  test('its point goes on past its own stretch, as far as it is given', () => {
    const things = [box('node', -100, -100, 40, 100)];
    // Guard: within its own stretch there is no clear spot.
    expect(clearLabels([port(11, 20, { clearOnly: true })], things)).toEqual([null]);
    const [spot] = clearLabels([port(11, 20, { clearOnly: true, far: [0, 80] })], things);
    expect(spot!.at).toBeCloseTo(51, 1);
    expect(spot!.across).toBe(11);
    // And no further than that.
    expect(clearLabels([port(11, 20, { clearOnly: true, far: [0, 45] })], things)).toEqual([null]);
  });

  test('its text goes nearer its own line than it is laid out, and is nearer that line than the other', () => {
    // Laid out 20 off its line, on the next link's line; the same below.
    const things = [line(-20), line(20)];
    const laidOut: Partial<Label> = {
      ranges: [
        [-50, -20],
        [20, 50],
      ],
    };
    // Guard: as laid out it has nowhere to go: a lift would cross the other line.
    expect(clearLabels([port(20, 0, { ...laidOut, clearOnly: true })], things)).toEqual([null]);
    const farRanges: Array<[number, number]> = [
      [-50, -7],
      [7, 50],
    ];
    const [spot] = clearLabels([port(20, 0, { ...laidOut, clearOnly: true, farRanges })], things);
    expect(spot).not.toBeNull();
    expect(spot!.at).toBe(0);
    // Its own line is 0 off, the other 20: clear of the other's stroke, and
    // nearer its own line by AGAIN_NEARER_PX at least.
    expect(Math.abs(spot!.across)).toBeGreaterThanOrEqual(7);
    expect(20 - Math.abs(spot!.across) - Math.abs(spot!.across)).toBeGreaterThanOrEqual(AGAIN_NEARER_PX);
  });

  test('it may be drawn beyond its own link’s value label, never beyond another link’s', () => {
    const same: Partial<Label> = {
      farRanges: [
        [-43, -11],
        [11, 43],
      ],
    };
    const pill = (link: number) => [box('label', -30, -9, 30, 9, link), box('node', -300, 2, 300, 100)];
    // Guard: the first look stops at its own link's value label.
    expect(clearLabels([port(11, 0, { clearOnly: true })], pill(1))).toEqual([null]);
    const [spot] = clearLabels([port(11, 0, { ...same, clearOnly: true })], pill(1));
    expect(spot!.at).toBe(0);
    expect(spot!.across).toBeCloseTo(14, 1);
    expect(clearLabels([port(11, 0, { ...same, clearOnly: true })], pill(2))).toEqual([null]);
  });
});

describe('a label lifted off its line comes back (back)', () => {
  test('clear where it is: straight back to where it starts, or as near as is clear', () => {
    const [home] = clearLabels([port(30, 40, { clearOnly: true, back: 11 })], []);
    expect(home).toEqual({ at: 0, across: 11, centre: { x: 0, y: -11 } });
    const [near] = clearLabels([port(30, 40, { clearOnly: true, back: 11 })], [box('label', -30, -9, 30, 9, 1)]);
    expect(near!.at).toBe(0);
    expect(near!.across).toBeCloseTo(14, 1);
  });

  test('not for less than its own height, and not without being told where it starts', () => {
    expect(clearLabels([port(18, 40, { clearOnly: true, back: 11 })], [])).toEqual([null]);
    expect(clearLabels([port(30, 40, { clearOnly: true, back: 11 })], [box('label', -30, -19, 30, 19, 1)])).toEqual([
      null,
    ]);
    expect(clearLabels([port(30, 40, { clearOnly: true })], [])).toEqual([null]);
  });

  test('with a problem where it is, it is looked for as any label is', () => {
    // A line through it where it is lifted to, and a node where it starts:
    // it goes beside its line, as near along it as is clear of the node.
    const things = [line(-30), box('node', -100, -20, 5, 0)];
    const [spot] = clearLabels([port(30, 40, { clearOnly: true, back: 11 })], things);
    expect(spot!.across).toBe(11);
    expect(spot!.at).toBeCloseTo(16, 1);
  });
});

describe('what the second look may cost', () => {
  // Labels in a row, each under a node as wide as the map: none has a spot.
  const row = (count: number) =>
    Array.from({ length: count }, (_, k) => ({
      ...port(11, 40, { clearOnly: true, far: [0, 60] as [number, number] }),
      link: k,
      path: [
        { x: 0, y: 100 * k },
        { x: 61, y: 100 * k },
      ],
    }));
  const everywhere = (count: number) => [box('node', -500, -100, 500, 100 * count)];

  test('one label looks no more than AGAIN_WORK, a fifth of what the first look may', () => {
    expect(AGAIN_WORK).toBeLessThanOrEqual(LABEL_WORK / 5);
    // Sixty nodes one on another, so that each spot tried is sixty tests.
    const stacked = Array.from({ length: 60 }, () => everywhere(1)[0]);
    const memo = clearMemo();
    expect(clearLabelsAgain(row(1), stacked, null, Infinity, memo)).toEqual([null]);
    const unbounded = memo.work;
    const bounded = clearMemo();
    expect(clearLabelsAgain(row(1), stacked, null, undefined, bounded)).toEqual([null]);
    // Guard: with no bound it looks on, well past what one label may; and the first look would, too.
    expect(unbounded).toBeGreaterThan(AGAIN_WORK + 200);
    expect(unbounded).toBeLessThan(LABEL_WORK);
    expect(bounded.work).toBeGreaterThan(0);
    expect(bounded.work).toBeLessThanOrEqual(AGAIN_WORK + 200);
  });

  test('it is given a tenth of what a pass is, and the labels left when that is spent are not looked for', () => {
    expect(againBudget(10)).toBe(WORK_BUDGET);
    expect(againBudget(5000)).toBe(500000);
    const labels = row(40);
    const memo = clearMemo();
    expect(clearLabelsAgain(labels, everywhere(40), null, 600, memo)).toEqual(labels.map(() => null));
    expect(memo.work).toBeLessThanOrEqual(600 + AGAIN_WORK);
    // Guard: the first of them was looked for; the last was not.
    expect(memo.found[0]).toBeDefined();
    expect(memo.found[39]).toBeUndefined();
  });

  test('it finds what clearLabels finds for the same labels, and nothing again when nothing has changed', () => {
    const labels = [
      port(11, 20, { clearOnly: true, far: [0, 80] }),
      {
        ...port(30, 40, { clearOnly: true, back: 11 }),
        link: 2,
        path: [
          { x: 0, y: 300 },
          { x: 41, y: 300 },
        ],
      },
    ];
    const things = [box('node', -100, -100, 40, 100)];
    const memo = clearMemo();
    const first = clearLabelsAgain(labels, things, null, undefined, memo);
    expect(first).toEqual(clearLabels(labels, things, null, againBudget(labels.length)));
    expect(first.every(Boolean)).toBe(true);
    const looked = memo.work;
    expect(clearLabelsAgain(labels, things, null, undefined, memo)).toEqual(first);
    expect(memo.work).toBe(looked);
    // A label that is no longer one that takes a clear spot or none is another label: looked for again.
    clearLabelsAgain([{ ...labels[0], clearOnly: false }, labels[1]], things, null, undefined, memo);
    expect(memo.work).toBeGreaterThan(looked);
  });
});
