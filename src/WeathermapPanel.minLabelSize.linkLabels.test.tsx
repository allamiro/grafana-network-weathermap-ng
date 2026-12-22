// Minimum Label Size and the labels of one link (#722), after a review of
// the rules in WeathermapPanel.minLabelSize.linkMarks.test.tsx:
//
// - a link's two value labels stay in the order they are laid out in. Label
//   Offset can lay both out in one half of the link; a label that moved for
//   room then ended on the far side of the other, and the two values read
//   as each other's;
// - a label is not refused a size for the other label of its link, which is
//   about to move out of its way;
// - a label with no room anywhere on its stretch of the link does not grow
//   where it is: the stretch is searched with the room between another
//   link's port label and its line in the way, and a pill there cuts that
//   label off from its line;
// - a grown port label keeps off its own link's arrowhead, the one a node
//   moves back along a one-way link included;
// - a label moves along its link no further than the clearance step moves
//   one, 120 map units from where the link's settings lay it out;
// - a port label laid out as near another link's line as its own does not
//   grow, which takes it further from its own line.
import React from 'react';
import { dateTime, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { generateBasicNode, handleVersionedStateUpdates } from './utils';
import {
  apart,
  drawnLabels,
  drawnLinkMarks,
  growthProblems,
  measureTextLikeABrowser,
  screenPixel,
} from './test/labelGeometry';
import { mapSvg, overlapDepth, portLabelLines, PortLabelLine, TOLERANCE_PX } from './test/labelBoxes';
import { randomMap, RandomMapOptions, randomMapProps } from './test/smallRandomMaps';
import { shapeBounds } from './labelGrowth';

// The clearance step (labelClearance.ts) can be switched off, to draw every
// label where the link's settings lay it out.
const step = { on: true };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    clearLabels: (labels: unknown[], ...rest: unknown[]) =>
      step.on ? actual.clearLabels(labels, ...rest) : labels.map(() => null),
  };
});

// Text measured as a browser does, about 0.55 em a character, so a larger
// font makes a wider label, as on screen.
measureTextLikeABrowser();

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const panelProps = (wm: Weathermap, width: number, height: number) =>
  ({
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', values: [1000, 2000] },
            { name: 'Value', values: [1e6, 2e6], config: { displayNameFromDS: 'traffic' } },
          ],
        }),
      ],
      timeRange,
    },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width,
    height,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

// The testData map on a 1000 x 600 Viewbox: Node A and Node B on one level,
// `from` and `to` their x, one link between them with a value on each side.
const oneLink = (from: number, to: number, ...edits: Array<(wm: Weathermap) => void>) => {
  return (minOnScreen: number | undefined): Weathermap => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    if (minOnScreen !== undefined) {
      wm.settings.fontSizing.minOnScreen = minOnScreen;
    }
    wm.settings.panel.panelSize = { width: 1000, height: 600 };
    const [a, b]: Array<[number, number]> = [
      [from, 300],
      [to, 300],
    ];
    wm.nodes[0].position = a;
    wm.nodes[1].position = b;
    wm.links[0].nodes[0].position = a;
    wm.links[0].nodes[1].position = b;
    wm.links[0].sides.A.query = 'traffic';
    wm.links[0].sides.Z.query = 'traffic';
    edits.forEach((edit) => edit(wm));
    return wm;
  };
};
const apartBy = (by: number, ...edits: Array<(wm: Weathermap) => void>) =>
  oneLink(500 - by / 2, 500 + by / 2, ...edits);
const offsets =
  (a: number, z: number, meet?: number) =>
  (wm: Weathermap): void => {
    wm.links[0].sides.A.labelOffset = a;
    wm.links[0].sides.Z.labelOffset = z;
    if (meet !== undefined) {
      wm.links[0].arrowMeetPercent = meet;
    }
  };

// A map in a 400 x 240 panel, where the 1000 unit Viewbox is drawn at 0.4:
// 9 px on screen is a 22.5 font, and a screen pixel is 2.5 units. Drawn with
// the setting off and on.
const drawBoth = (build: (minOnScreen: number | undefined) => Weathermap) => {
  const draw = (minOnScreen: number | undefined) => {
    const { container, unmount } = render(<WeathermapPanel {...panelProps(build(minOnScreen), 400, 240)} />);
    const svg = mapSvg(container)!.cloneNode(true) as SVGSVGElement;
    unmount();
    return svg;
  };
  return { off: draw(undefined), on: draw(9) };
};
const valueLabels = (svg: SVGSVGElement) => drawnLabels(svg).filter((l) => l.key.startsWith('value:'));
const portLabels = (svg: SVGSVGElement) => drawnLabels(svg).filter((l) => l.key.startsWith('port:'));
const nodeLabels = (svg: SVGSVGElement) => drawnLabels(svg).filter((l) => l.key.startsWith('node:'));
const xs = (svg: SVGSVGElement) => valueLabels(svg).map((l) => l.shapes[0].cx);
const fonts = (labels: Array<{ fs: number }>) => labels.map((l) => l.fs);
// Whether the A label is before the Z label along the link, which runs left to right.
const aFirst = (svg: SVGSVGElement) => xs(svg)[0] < xs(svg)[1];

describe("a link's two value labels stay in the order they are laid out in (#722)", () => {
  // 800 of link, both Label Offsets 100 and Arrow Meet Point 20: both labels
  // are laid out in the A half, the Z label before the A label. The A label
  // stayed and the Z label moved for room, past it.
  test('both laid out in one half, Label Offset 100 and Arrow Meet Point 20: they grow and keep their order', () => {
    const { off, on } = drawBoth(apartBy(800, offsets(100, 100, 20)));
    expect(xs(off).map((x) => Math.round(x * 10) / 10)).toEqual([500, 459.5]);
    expect(aFirst(off)).toBe(false);
    expect(aFirst(on)).toBe(false);
    // Each has its side of the point midway between them, and both grew.
    const between = (xs(off)[0] + xs(off)[1]) / 2;
    expect(xs(on)[0]).toBeGreaterThanOrEqual(between);
    expect(xs(on)[1]).toBeLessThanOrEqual(between);
    expect(fonts(valueLabels(on))).toEqual([21.5, 21.5]);
    expect(growthProblems(on, off)).toEqual([]);
  });

  // 320 of link with Label Offset 101 and 80 (set in the map's JSON: the
  // slider stops at 100): the A label is laid out on the link's arrowheads,
  // the Z label after it. The A label moved 100 along the link, past the Z
  // label.
  test('Label Offset 101 and 80 on a short link: they keep their order', () => {
    const { off, on } = drawBoth(apartBy(320, offsets(101, 80)));
    expect(xs(off).map((x) => Math.round(x * 10) / 10)).toEqual([501.4, 541.8]);
    expect(aFirst(on)).toBe(true);
    // The A label grows over its own arrowheads, between the point where
    // the colours meet and the Z label, and the Z label with it. Main moved
    // the A label back past that point and drew them at 21.25 and 17.
    expect(fonts(valueLabels(on))).toEqual([14.25, 13.75]);
    expect(growthProblems(on, off)).toEqual([]);
  });

  // Every pairing of where the two can be laid out, on a short link and on
  // long ones, with the point where the colours meet on the middle and off it.
  test('over a grid of link lengths, Label Offsets and Arrow Meet Points no two labels swap', () => {
    const swapped: string[] = [];
    let grew = 0;
    let cases = 0;
    for (const by of [320, 480, 800]) {
      for (const a of [60, 80, 100, 101]) {
        for (const z of [60, 80, 100]) {
          for (const meet of [20, 35, 50]) {
            const { off, on } = drawBoth(apartBy(by, offsets(a, z, meet)));
            cases++;
            // Laid out on one spot they have no order to keep.
            if (Math.abs(xs(off)[0] - xs(off)[1]) > 1e-6 && aFirst(on) !== aFirst(off)) {
              swapped.push(`${by} long, Label Offset ${a} and ${z}, Arrow Meet Point ${meet}`);
            }
            grew += valueLabels(on).filter((l) => l.fs > 7).length;
            expect(growthProblems(on, off)).toEqual([]);
          }
        }
      }
    }
    expect(swapped).toEqual([]);
    // The guard: the labels do grow and move on these links.
    expect(cases).toBe(108);
    expect(grew).toBeGreaterThan(150);
  });
});

describe('a label is not held back by the other label of its link, which moves out of its way (#722)', () => {
  // 320 of link, both Label Offsets 80 and Arrow Meet Point 20: the two are
  // laid out 55 apart in the Z part of the link. The A label, placed first,
  // found the Z label where it was in its way at every larger size, and
  // the pair stopped at 9.75 and 12 with room for more. Together they grow
  // to 17; then the A label on alone, to 20. Main drew them at 20.5 and 20,
  // the A label moved further toward its node.
  test('both Label Offsets 80, Arrow Meet Point 20: both reach the size there is room for', () => {
    const { off, on } = drawBoth(apartBy(320, offsets(80, 80, 20)));
    expect(xs(off).map((x) => Math.round(x * 10) / 10)).toEqual([472.5, 527.5]);
    expect(fonts(valueLabels(on))).toEqual([20, 17]);
    expect(aFirst(on)).toBe(true);
    // They moved apart, and are a screen pixel or more from each other.
    const [a, z] = valueLabels(on).map((l) => shapeBounds(l.shapes[0]));
    expect(xs(on)[1] - xs(on)[0]).toBeGreaterThan(xs(off)[1] - xs(off)[0]);
    expect(apart(a, z)).toBeGreaterThanOrEqual(screenPixel(on) - 1e-6);
    expect(growthProblems(on, off)).toEqual([]);
  });
});

// A map drawn from a seed (test/smallRandomMaps), with port labels, in a panel
// that draws its 1000 x 600 Viewbox at `width` / 1000, setting off and on.
const seededBoth = (seed: number, opts: RandomMapOptions, width: number, height: number) => {
  const draw = (minOnScreen: number | undefined, clearance = true) => {
    const wm = randomMap(seed, { ...opts, ports: true, minOnScreen });
    step.on = clearance;
    try {
      const { container, unmount } = render(<WeathermapPanel {...randomMapProps(wm, width, height)} />);
      const live = mapSvg(container)!;
      const lines = portLabelLines(live);
      const svg = live.cloneNode(true) as SVGSVGElement;
      unmount();
      return { svg, lines };
    } finally {
      step.on = true;
    }
  };
  return { off: draw(undefined), on: draw(9), laidOut: () => draw(undefined, false) };
};
const lineOf = (lines: PortLabelLine[], text: string) => lines.find((l) => l.key === `port "${text}"`)!;

describe('a value label with no room on its stretch of the link does not grow where it is (#722)', () => {
  // On each of these maps a value label growing on alone finds every spot
  // on its stretch taken, by the room between another link's port label and
  // that label's line among other things. Grown where it is instead, it is
  // clear of every label and line, and lies between that port label and its
  // line: the port label then reads as the value's. `between` is how deep a
  // value label of another link reaches into that room.
  test.each([
    ['Gi0/5', 30],
    ['Gi0/4', 120],
  ])('no value label ends between port label %s and its line (sparse map %i)', (text, seed) => {
    const { off, on } = seededBoth(seed, {}, 400, 240);
    expect(lineOf(off.lines, text).between).toBe(0);
    // Less than half a unit is a touch (TOLERANCE_PX).
    expect(lineOf(on.lines, text).between).toBeLessThan(TOLERANCE_PX);
    // Nor between any other port label and its line.
    on.lines.forEach((l, k) => expect(l.between).toBeLessThan(off.lines[k].between + TOLERANCE_PX));
    // The guard: the setting applies, and the value labels grew.
    expect(valueLabels(on.svg).filter((l) => l.fs > 7).length).toBeGreaterThan(valueLabels(on.svg).length / 2);
  });
});

describe("a grown port label keeps off its own link's arrowhead (#722)", () => {
  const ports =
    (distance: number, offset?: number) =>
    (wm: Weathermap): void => {
      const link = wm.links[0];
      link.singleDirection = true;
      (['A', 'Z'] as const).forEach((side, k) => {
        link.sides[side].portLabel = `Gi0/${k + 1}`;
        link.sides[side].portLabelDistance = distance;
        if (offset !== undefined) {
          link.sides[side].portLabelOffset = offset;
        }
      });
    };
  // How far the Z port label is from the link's one arrowhead: negative
  // when it is on it. The link is level, and so is the label.
  const offArrowhead = (svg: SVGSVGElement) =>
    apart(shapeBounds(portLabels(svg)[1].shapes[0]), drawnLinkMarks(svg)[0].arrows[0]);
  const tipX = (svg: SVGSVGElement) => drawnLinkMarks(svg)[0].arrows[0].x2;

  // A one-way link's arrowhead is at its Z node, and is drawn back along
  // the link from a node that grew. Port Label Distance -6 brings the Z port
  // label close to the line, in the arrowhead's path: the grown label and the
  // arrowhead, moved back, ended 1.5 into each other.
  test.each([
    ['360 of link', 360, ports(-6), [22.5, 22.5]],
    ['360 of link, Port Label Distance -12 (across the line)', 360, ports(-12), [22.5, 22.5]],
    ['200 of link, Port Label Offset 10', 200, ports(-6, 10), [16.25, 15.5]],
  ] as Array<[string, number, (wm: Weathermap) => void, number[]]>)(
    'a one-way link, %s: the Z port label makes way for the arrowhead its node moves back',
    (_name, by, edit, grown) => {
      const { off, on } = drawBoth(apartBy(by, edit));
      // The guards: the Z node grew and moved the arrowhead back, the port
      // labels grew, and with the setting off the label is clear of it.
      expect(nodeLabels(on)[1].fs).toBeGreaterThan(nodeLabels(off)[1].fs);
      expect(tipX(on)).toBeLessThan(tipX(off) - 1);
      expect(fonts(portLabels(on))).toEqual(grown);
      expect(offArrowhead(off)).toBeGreaterThanOrEqual(0);
      // As drawn: not on the arrowhead.
      expect(offArrowhead(on)).toBeGreaterThanOrEqual(0);
      expect(growthProblems(on, off)).toEqual([]);
    }
  );

  // The node is not held back for it: it grows as far as on the same link
  // without port labels, and the label moves along the link.
  test('the Z node grows as far as it does without port labels', () => {
    const without = drawBoth(
      apartBy(360, (wm) => {
        wm.links[0].singleDirection = true;
      })
    );
    const { on } = drawBoth(apartBy(360, ports(-6)));
    expect(fonts(nodeLabels(on))).toEqual(fonts(nodeLabels(without.on)));
    expect(fonts(nodeLabels(on))).toEqual([22.5, 22.5]);
  });
});

describe("a port label that grows or moves keeps a screen pixel from its own link's arrowheads (#722)", () => {
  interface Point {
    x: number;
    y: number;
  }
  // Every arrowhead drawn, as its three corners.
  const arrowheads = (svg: SVGSVGElement): Point[][] =>
    Array.from(svg.querySelectorAll('g[data-testid="link"] > polygon'))
      .map((el) => {
        const v = (el.getAttribute('points') ?? '')
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        return [0, 1, 2].map((k) => ({ x: v[2 * k], y: v[2 * k + 1] }));
      })
      .filter((corners) => corners.every((c) => Number.isFinite(c.x) && Number.isFinite(c.y)));
  const cornersOf = (s: { cx: number; cy: number; hw: number; hh: number; ux: number; uy: number }): Point[] =>
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([i, j]) => ({
      x: s.cx + i * s.hw * s.ux - j * s.hh * s.uy,
      y: s.cy + i * s.hw * s.uy + j * s.hh * s.ux,
    }));
  const toSegment = (p: Point, a: Point, b: Point) => {
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2)) : 0;
    return Math.hypot(a.x + t * (b.x - a.x) - p.x, a.y + t * (b.y - a.y) - p.y);
  };
  // How far apart two outlines are: 0 when they overlap.
  const room = (a: Point[], b: Point[]): number =>
    overlapDepth(a, b) > 0
      ? 0
      : Math.min(
          ...a.flatMap((p) => b.map((q, k) => toSegment(p, q, b[(k + 1) % b.length]))),
          ...b.flatMap((p) => a.map((q, k) => toSegment(p, q, a[(k + 1) % a.length])))
        );

  // The arrowheads of its own link are in a port label's way as any other
  // link's are. On these maps a port label by its own link's arrowhead grew
  // to within a pixel of it.
  test.each([2, 44, 116])(
    'sparse map %i: no port label that grew or moved is within a pixel of an arrowhead',
    (seed) => {
      const { off, on } = seededBoth(seed, {}, 400, 240);
      const pixel = screenPixel(on.svg);
      const heads = arrowheads(on.svg);
      const before = portLabels(off.svg);
      const near: string[] = [];
      let changed = 0;
      portLabels(on.svg).forEach((l, k) => {
        const [is, was] = [l.shapes[0], before[k].shapes[0]];
        if (l.fs === before[k].fs && Math.hypot(is.cx - was.cx, is.cy - was.cy) < 1e-6) {
          return;
        }
        changed++;
        const least = Math.min(...heads.map((head) => room(cornersOf(is), head)));
        if (least < pixel - 1e-3) {
          near.push(`${l.text} (${l.fs}) ${least.toFixed(2)}`);
        }
      });
      expect(near).toEqual([]);
      // The guard: port labels of the map grew or moved.
      expect(changed).toBeGreaterThan(0);
    }
  );
});

describe('growth moves a value label no further than the clearance step does (#722)', () => {
  // The link's line is at y 300, from a node at 60 to one at 940; the A
  // label is laid out at x 312. Nodes of no link stand in a row 25 above the
  // line: the pill passes under them at its own size, and has no room to
  // grow there.
  const row =
    (...at: number[]) =>
    (wm: Weathermap): void => {
      at.forEach((x) => {
        const node = generateBasicNode(`B${x}`, [x, 275], theme);
        node.id = `over-${x}`;
        wm.nodes.push(node);
      });
    };
  const moved = (on: SVGSVGElement, off: SVGSVGElement) => xs(on).map((x, k) => Math.abs(x - xs(off)[k]));

  // Two nodes over it: the nearest room is 110 back along the link, past
  // the nodes as they grow (they take the first half of their growth
  // first, FIRST_LEVELS). It was 0.3 further with the node labels left at
  // 1.26 times their smallest, 13.5 beside 17, after four rounds of evening
  // out (EVEN_PASSES); now they are 13.25 beside 16.5.
  test('with room 110 away it moves there and reaches the minimum', () => {
    const { off, on } = drawBoth(oneLink(60, 940, row(290, 370)));
    expect(Math.round(xs(off)[0] * 10) / 10).toBe(312.1);
    expect(moved(on, off)[0]).toBeCloseTo(110.4, 1);
    expect(moved(on, off)[1]).toBe(0);
    expect(fonts(valueLabels(on))).toEqual([22.5, 22.5]);
    expect(growthProblems(on, off)).toEqual([]);
  });

  // Three nodes over it: the nearest room is 162 back along the link, by
  // the other end of its half. It moved there, and was read as a label of
  // a different place on the link.
  test('with the nearest room 162 away it stays where it is laid out, and grows as far as it has room there', () => {
    const { off, on } = drawBoth(oneLink(60, 940, row(230, 310, 390)));
    expect(Math.round(xs(off)[0] * 10) / 10).toBe(312.1);
    expect(moved(on, off)).toEqual([0, 0]);
    // Under the nodes, which take the first half of their growth first
    // (FIRST_LEVELS), it has room for 9.25; the Z label, with nothing over
    // it, grows on alone to 1 / 0.85 times that (GROUP_SPREAD).
    expect(fonts(valueLabels(on))).toEqual([9.25, 10.75]);
    expect(growthProblems(on, off)).toEqual([]);
  });

  // The same, as a rule, on crowded maps drawn from a seed: no label is
  // drawn further than 120 from where its link's settings lay it out, which
  // is where it is drawn with the setting and the clearance step both off.
  // (On five of these maps a label was up to 179 from there.)
  test('on 61 seeded maps no label is drawn more than 120 from where it is laid out', () => {
    let furthest = 0;
    let moved = 0;
    for (let seed = 40; seed <= 100; seed++) {
      const { on, laidOut } = seededBoth(seed, { dense: true }, 400, 240);
      const before = valueLabels(laidOut().svg);
      valueLabels(on.svg).forEach((l, k) => {
        const by = Math.hypot(l.shapes[0].cx - before[k].shapes[0].cx, l.shapes[0].cy - before[k].shapes[0].cy);
        furthest = Math.max(furthest, by);
        moved += by > 1 ? 1 : 0;
      });
    }
    expect(furthest).toBeLessThanOrEqual(120 + 1e-6);
    // The guard: labels do move for room on these maps, some nearly that far.
    expect(moved).toBeGreaterThan(60);
    expect(furthest).toBeGreaterThan(100);
  });
});

describe("a port label laid out as near another link's line as its own grows only away from its line (#722)", () => {
  // Bare text is read as the label of the line it is nearest. Each of
  // these port labels is laid out with another link's line as near its
  // middle as its own line is. It grows as the labels around it do, but
  // only away from its own line: the edge of its text by that line is no
  // further from it than as laid out, so it reads with its line no less
  // than it did. (`own` and `other` are how far its middle is from its own
  // link's line and from the nearest line of another link.)
  // How far the edge of its text by its own line is from that line.
  const nearEdge = (l: PortLabelLine) =>
    l.own - Math.hypot(l.corners[2].x - l.corners[1].x, l.corners[2].y - l.corners[1].y) / 2;
  test.each([
    ['Gi0/2', 'sparse', 25, {}, 600, 360],
    ['Te1/0/3', 'crowded', 14, { dense: true }, 400, 240],
  ] as Array<[string, string, number, RandomMapOptions, number, number]>)(
    'port label %s grows, its edge by its line no further from it (%s map %i)',
    (text, _name, seed, opts, width, height) => {
      const { off, on } = seededBoth(seed, opts, width, height);
      const laidOut = lineOf(off.lines, text);
      expect(laidOut.other).toBeLessThanOrEqual(laidOut.own);
      const grown = lineOf(on.lines, text);
      expect(portLabels(on.svg).find((l) => l.text === text)!.fs).toBeGreaterThan(7);
      expect(nearEdge(grown)).toBeLessThanOrEqual(nearEdge(laidOut) + 1e-6);
      // Nothing comes between it and its line.
      expect(grown.between).toBe(0);
      // The guard: its middle is further from its line, as it grew.
      expect(grown.own).toBeGreaterThan(laidOut.own);
    }
  );
});
