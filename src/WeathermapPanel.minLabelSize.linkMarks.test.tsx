// Minimum Label Size keeps clear of what a link shows (#722).
//
// With the setting on, labels grow where they have room (#545). They kept a
// screen pixel from other labels, nodes and ✕ badges, but not from the rest
// of what a link shows: a value label that grew, or was moved along its link
// by a label that grew, ended over the arrowheads in the middle of the link
// and over the point where its two colours meet; the two pills of one link
// came out at different sizes; and a port label that had something in its
// way moved on along its link until it was by nothing.
//
// The rules, each drawn here on a small map and read back from the svg
// (test/labelGeometry):
//
// - a value label that grows or moves stays a screen pixel or more from
//   every link's arrowheads, from the point where a link's colours meet, and
//   from the node boxes, its own link's ends included. Where it has no such
//   room it is drawn as with the setting off. A one-way link's arrowhead
//   is drawn back from its node as that grows: the node grows only as far
//   as the arrowhead stays clear of the value labels;
// - a value label that moves along its link to find room stays on its part
//   of it: the half it is laid out in, and there the side it is laid out on
//   of the point where the link's colours meet;
// - a link's value labels are drawn at one size while each of them has
//   room for it. Where one has none, anywhere on its part of the link, the
//   others grow on, to no more than 1.25 times its size, and a link drawn
//   through VIA points is one link;
// - a port label is drawn no larger than its link's value labels;
// - a port label stays by its node: it moves along its link only off that
//   node, as the node grows, and from the line off a value label, as with
//   the setting off (#480).
import React from 'react';
import fs from 'fs';
import path from 'path';
import { dateTime, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { act, cleanup, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { Anchor, SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';
import {
  apart,
  drawnLabels,
  drawnLinkMarks,
  growthProblems,
  measureTextLikeABrowser,
  overlapsAndClips,
  screenPixel,
  valueLabelsByLink,
} from './test/labelGeometry';
import { shapeBounds } from './labelGrowth';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps } from './test/savedMaps';
import { panelSizeAt } from './test/legendBoxes';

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

// The testData map: Node A and Node B 200 apart on a 600 x 600 Viewbox, one
// link between them with a value on each side.
const baseMap = (minOnScreen: number | undefined, ...edits: Array<(wm: Weathermap) => void>) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  if (minOnScreen !== undefined) {
    wm.settings.fontSizing.minOnScreen = minOnScreen;
  }
  wm.links[0].sides.A.query = 'traffic';
  wm.links[0].sides.Z.query = 'traffic';
  edits.forEach((edit) => edit(wm));
  return wm;
};
const portLabels = (wm: Weathermap) => {
  wm.links[0].sides.A.portLabel = 'Gi0/1';
  wm.links[0].sides.Z.portLabel = 'Gi0/2';
};
// Node A and Node B `apartBy` apart on a 1000 x 600 Viewbox.
const spread = (apartBy: number) => (wm: Weathermap) => {
  wm.settings.panel.panelSize = { width: 1000, height: 600 };
  const [a, b]: Array<[number, number]> = [
    [500 - apartBy / 2, 300],
    [500 + apartBy / 2, 300],
  ];
  wm.nodes[0].position = a;
  wm.nodes[1].position = b;
  wm.links.forEach((l) => {
    l.nodes[0].position = a;
    l.nodes[1].position = b;
  });
};

// A map in a 400 x 240 panel, where a 600 or 1000 unit Viewbox is drawn at
// 0.4: 9 px on screen is a 22.5 font, and a screen pixel is 2.5 units. Drawn
// with the setting off and on.
const drawBoth = (build: (minOnScreen: number | undefined) => Weathermap, width = 400, height = 240) => {
  const draw = (minOnScreen: number | undefined) => {
    const { container, unmount } = render(<WeathermapPanel {...panelProps(build(minOnScreen), width, height)} />);
    const svg = (container.querySelector('svg[id^="nw-"]') as SVGSVGElement).cloneNode(true) as SVGSVGElement;
    unmount();
    return svg;
  };
  return { off: draw(undefined), on: draw(9) };
};

const valueLabels = (svg: SVGSVGElement) => drawnLabels(svg).filter((l) => l.key.startsWith('value:'));
const portLabelsOf = (svg: SVGSVGElement) => drawnLabels(svg).filter((l) => l.key.startsWith('port:'));
const fonts = (labels: Array<{ fs: number }>) => labels.map((l) => l.fs);
// How far each value label is from the nearest arrowhead and from the
// nearest colour split, of any link.
const roomAt = (svg: SVGSVGElement) => {
  const marks = drawnLinkMarks(svg);
  return valueLabels(svg).map((l) => {
    const box = shapeBounds(l.shapes[0]);
    return {
      arrow: Math.min(...marks.flatMap((m) => m.arrows.map((a) => apart(box, a)))),
      split: Math.min(...marks.flatMap((m) => (m.split ? [apart(box, m.split)] : []))),
    };
  });
};

describe('a short two-way link drawn small (#722)', () => {
  // The testData map at 0.4: 136 units of line between the node boxes, 24
  // of them arrowheads. Each half has room for a pill at a little over its
  // own size, not for one at the 22.5 the minimum asks for.
  test.each([
    ['with port labels', portLabels],
    ['without port labels', () => undefined],
  ])('%s: the pills grow as far as the arrowheads let them, and stop a screen pixel short', (_name, edit) => {
    const { off, on } = drawBoth((min) => baseMap(min, edit));
    expect(screenPixel(on)).toBeCloseTo(2.5, 9);
    // The guards: both pills grew, and neither to the minimum.
    const sizes = fonts(valueLabels(on));
    expect(sizes).toHaveLength(2);
    expect(sizes[0]).toBeGreaterThan(7);
    expect(sizes[0]).toBeLessThan(22.5);
    expect(growthProblems(on, off)).toEqual([]);
    for (const room of roomAt(on)) {
      expect(room.arrow).toBeGreaterThanOrEqual(2.5 - 1e-6);
      expect(room.split).toBeGreaterThanOrEqual(2.5 - 1e-6);
    }
    // One size on the link, and the arrowheads where they were.
    expect(sizes[1]).toBe(sizes[0]);
    expect(drawnLinkMarks(on)).toEqual(drawnLinkMarks(off));
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });

  // Nodes 110 apart: the pills sit between their node and the arrowheads
  // with a unit or two to spare. There is no room to grow without covering
  // one or the other, so the link is drawn as with the setting off.
  test('a link with no room at all is drawn as with the setting off', () => {
    const { off, on } = drawBoth((min) =>
      baseMap(min, (wm) => {
        wm.nodes[1].position = [330, 300];
        wm.links[0].nodes[1].position = [330, 300];
      })
    );
    const pills = (svg: SVGSVGElement) => valueLabels(svg).map((l) => ({ fs: l.fs, shapes: l.shapes }));
    expect(pills(on)).toEqual(pills(off));
    expect(drawnLinkMarks(on)).toEqual(drawnLinkMarks(off));
    expect(growthProblems(on, off)).toEqual([]);
  });
});

describe('a one-way link drawn small (#722)', () => {
  // Node A and Node B 120 apart, the link drawn one way: its one arrowhead
  // is at Node B, its one value label by the middle of the line. Node B
  // grows, and its arrowhead is drawn back from it, toward the label. The
  // label has room to grow toward the arrowhead, not as far as the minimum.
  test('the value label grows as far as the arrowhead, moved back off its grown node, lets it', () => {
    const { off, on } = drawBoth((min) =>
      baseMap(min, spread(120), (wm) => {
        wm.links[0].singleDirection = true;
      })
    );
    const [[laidOut], [drawn]] = [drawnLinkMarks(off), drawnLinkMarks(on)];
    expect(laidOut.arrows).toHaveLength(1);
    expect(laidOut.split).toBeNull();
    const labels = valueLabels(on);
    expect(labels).toHaveLength(1);
    // The guards: the label grew, not to the minimum, and the arrowhead is
    // drawn nearer to it than it is laid out.
    expect(labels[0].fs).toBeGreaterThan(7);
    expect(labels[0].fs).toBeLessThan(22.5);
    expect(drawn.arrows[0].x1).toBeLessThan(laidOut.arrows[0].x1 - 1);
    // A screen pixel clear of the arrowhead as drawn.
    expect(roomAt(on)[0].arrow).toBeGreaterThanOrEqual(2.5 - 1e-6);
    expect(growthProblems(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });

  // A one-way link has one colour and no point where two meet. Arrow Meet
  // Point, set on it, is no end to the room its label has.
  test('Arrow Meet Point, which a one-way link does not draw, changes nothing', () => {
    const draw = (percent?: number) =>
      drawBoth((min) =>
        baseMap(min, spread(120), (wm) => {
          wm.links[0].singleDirection = true;
          if (percent !== undefined) {
            wm.links[0].arrowMeetPercent = percent;
          }
        })
      ).on;
    const pills = (svg: SVGSVGElement) => valueLabels(svg).map((l) => ({ fs: l.fs, shapes: l.shapes }));
    // The guard: the label grows, and moves along its link to do so.
    expect(pills(draw())[0].fs).toBeGreaterThan(7);
    expect(pills(draw(45))).toEqual(pills(draw()));
  });
});

describe('a link whose colours meet away from its middle (#722)', () => {
  // Node A and Node B 800 apart, and Arrow Meet Point moved toward Node A:
  // the arrowheads, and the point between them where the A colour ends and
  // the Z colour starts, are by the A label. At 20 % the label clears them at
  // its own size and would cover them at 22.5; at 30 % it covers them as laid
  // out, with the setting off.
  test.each([
    [20, 'clear of them as laid out'],
    [30, 'over them as laid out'],
  ])('arrowheads at %i %%, the A label %s: grown, it is a screen pixel clear of them', (percent) => {
    const { off, on } = drawBoth((min) =>
      baseMap(min, spread(800), (wm) => {
        wm.links[0].arrowMeetPercent = percent;
      })
    );
    const [marks] = drawnLinkMarks(on);
    expect(marks.arrows).toHaveLength(2);
    expect(marks.split).not.toBeNull();
    // The guards: there is room for the minimum, and at the minimum the A
    // label where it is laid out would cover the arrowheads and the split.
    expect(fonts(valueLabels(on))).toEqual([22.5, 22.5]);
    const laidOut = shapeBounds({ ...valueLabels(on)[0].shapes[0], cx: valueLabels(off)[0].shapes[0].cx });
    expect(Math.min(...marks.arrows.map((a) => apart(laidOut, a)))).toBeLessThan(0);
    expect(apart(laidOut, marks.split!)).toBeLessThan(0);

    expect(growthProblems(on, off)).toEqual([]);
    const [a, z] = roomAt(on);
    expect(a.arrow).toBeGreaterThanOrEqual(2.5 - 1e-6);
    expect(a.split).toBeGreaterThanOrEqual(2.5 - 1e-6);
    // It moved no further than that takes, and stayed on its link.
    expect(a.arrow).toBeLessThan(2.5 + 0.01);
    expect(valueLabels(on)[0].shapes[0].cy).toBe(300);
    // The Z label has the room where it is, and grows there.
    expect(z.arrow).toBeGreaterThan(100);
    expect(valueLabels(on)[1].shapes[0].cx).toBe(valueLabels(off)[1].shapes[0].cx);
    expect(drawnLinkMarks(on)).toEqual(drawnLinkMarks(off));
  });

  // Arrow Offset 80 draws the arrowheads 160 apart, the point where the
  // colours meet half way between them: a label at the minimum, 122 wide,
  // fits between the arrowheads, a screen pixel clear of both, and there it
  // is over that point. The A label is laid out between them, past that
  // point (Label Offset 64: about 50 past it, so the room past the arrowhead
  // is within the 120 units a label moves); grown, it is on the line past
  // the arrowheads, on the same side.
  test('arrowheads drawn apart: a label does not grow between them, over the point where the colours meet', () => {
    const { off, on } = drawBoth((min) =>
      baseMap(min, spread(800), (wm) => {
        wm.links[0].arrowMeetPercent = 25;
        wm.links[0].arrows.offset = 80;
        wm.links[0].sides.A.labelOffset = 64;
      })
    );
    const [marks] = drawnLinkMarks(on);
    const meet = (marks.split!.x1 + marks.split!.x2) / 2;
    // The guards: the arrowheads' tips are 160 apart, the label is laid out
    // between them, past the point between them, and at the minimum it is
    // narrower than that.
    expect(marks.split!.x2 - marks.split!.x1).toBeCloseTo(160, 6);
    const [before] = valueLabels(off).map((l) => shapeBounds(l.shapes[0]));
    expect(before.x1).toBeGreaterThan(marks.split!.x1);
    expect(before.x2).toBeLessThan(marks.split!.x2);
    expect((before.x1 + before.x2) / 2).toBeGreaterThan(meet + 1);
    expect(fonts(valueLabels(on))).toEqual([22.5, 22.5]);
    const [after] = valueLabels(on).map((l) => shapeBounds(l.shapes[0]));
    expect(after.x2 - after.x1).toBeLessThan(160 - 2 * 2.5);

    expect(after.x1).toBeGreaterThan(marks.split!.x2);
    expect(growthProblems(on, off)).toEqual([]);
    const [a] = roomAt(on);
    expect(a.arrow).toBeGreaterThanOrEqual(2.5 - 1e-6);
    expect(a.split).toBeGreaterThanOrEqual(2.5 - 1e-6);
  });
});

describe("a value label's part of its link (#722)", () => {
  // Node A and Node B 640 apart, Arrow Meet Point at 24 % and the A label's
  // Label Offset at 30: the label is laid out at 15 % of the way, between
  // Node A and the arrowheads, where there is no room for one at the
  // minimum. Past the arrowheads there is, on the Z colour: a label there
  // reads as the value of the other direction.
  test('a label does not move past the point where the colours meet to find room', () => {
    const { off, on } = drawBoth((min) =>
      baseMap(min, spread(640), (wm) => {
        wm.links[0].arrowMeetPercent = 24;
        wm.links[0].sides.A.labelOffset = 30;
      })
    );
    const [marks] = drawnLinkMarks(on);
    const boxes = (svg: SVGSVGElement) => valueLabels(svg).map((l) => shapeBounds(l.shapes[0]));
    // The guards: laid out before that point, with room for a pill at the
    // minimum, 122 wide, between the arrowheads and the Z label.
    expect(boxes(off)[0].x2).toBeLessThan(marks.split!.x1);
    expect(boxes(on)[1].x1 - Math.max(...marks.arrows.map((a) => a.x2))).toBeGreaterThan(122 + 2 * 2.5);
    const sizes = fonts(valueLabels(on));
    expect(sizes[1]).toBe(22.5);

    // It grows as far as its side of that point has room, and stays there.
    expect(sizes[0]).toBeGreaterThan(7);
    expect(sizes[0]).toBeLessThan(22.5);
    expect(boxes(on)[0].x2).toBeLessThan(marks.split!.x1);
    expect(roomAt(on)[0].arrow).toBeGreaterThanOrEqual(2.5 - 1e-6);
    expect(growthProblems(on, off)).toEqual([]);
  });

  // Arrow Meet Point at 35 %, the arrowheads drawn 80 apart, and the A
  // label's Label Offset at 70: the label is laid out on the point where the
  // colours meet. There is room for it at the minimum past the arrowheads
  // either way; it takes the room on its own colour, toward Node A.
  test('a label laid out on the point where the colours meet grows on its own colour', () => {
    const { off, on } = drawBoth((min) =>
      baseMap(min, spread(800), (wm) => {
        wm.links[0].arrowMeetPercent = 35;
        wm.links[0].arrows.offset = 40;
        wm.links[0].sides.A.labelOffset = 70;
      })
    );
    const [marks] = drawnLinkMarks(on);
    const boxes = (svg: SVGSVGElement) => valueLabels(svg).map((l) => shapeBounds(l.shapes[0]));
    // The guards: laid out on that point, and room for a pill at the
    // minimum, 122 wide, between the arrowheads and the Z label too.
    expect((boxes(off)[0].x1 + boxes(off)[0].x2) / 2).toBeCloseTo((marks.split!.x1 + marks.split!.x2) / 2, 6);
    expect(boxes(on)[1].x1 - Math.max(...marks.arrows.map((a) => a.x2))).toBeGreaterThan(122 + 2 * 2.5);

    expect(fonts(valueLabels(on))).toEqual([22.5, 22.5]);
    expect(boxes(on)[0].x2).toBeLessThan(Math.min(...marks.arrows.map((a) => a.x1)));
    expect(roomAt(on)[0].arrow).toBeGreaterThanOrEqual(2.5 - 1e-6);
    expect(growthProblems(on, off)).toEqual([]);
  });

  // Arrow Meet Point at 42 % and the A label's Label Offset at 96: the label
  // is laid out past the point where the colours meet, short of the middle
  // of the link. Between the arrowheads and the middle there is no room for
  // it at the minimum; past the middle there is, before the Z label. It
  // stays in its half, the two labels in their order.
  test('a label does not move into the other half of its link to find room', () => {
    const draw = (edit: (wm: Weathermap) => void) => drawBoth((min) => baseMap(min, spread(800), edit));
    const [plain] = drawnLinkMarks(draw(() => undefined).off);
    const middle = (plain.split!.x1 + plain.split!.x2) / 2;
    const { off, on } = draw((wm) => {
      wm.links[0].arrowMeetPercent = 42;
      wm.links[0].sides.A.labelOffset = 96;
    });
    const [marks] = drawnLinkMarks(on);
    const boxes = (svg: SVGSVGElement) => valueLabels(svg).map((l) => shapeBounds(l.shapes[0]));
    const past = Math.max(...marks.arrows.map((a) => a.x2));
    // The guards: laid out clear of the arrowheads and short of the middle,
    // where a pill at the minimum, 122 wide, has no room, and has it between
    // the arrowheads and the Z label.
    expect(boxes(off)[0].x1).toBeGreaterThan(past);
    expect((boxes(off)[0].x1 + boxes(off)[0].x2) / 2).toBeLessThan(middle);
    expect(middle - past).toBeLessThan(122 / 2 + 2.5);
    expect(boxes(on)[1].x1 - past).toBeGreaterThan(122 + 2 * 2.5);

    const sizes = fonts(valueLabels(on));
    expect(sizes[0]).toBeGreaterThan(7);
    expect(sizes[0]).toBeLessThan(22.5);
    expect((boxes(on)[0].x1 + boxes(on)[0].x2) / 2).toBeLessThanOrEqual(middle + 1e-6);
    expect(roomAt(on)[0].arrow).toBeGreaterThanOrEqual(2.5 - 1e-6);
    expect(growthProblems(on, off)).toEqual([]);
  });

  // Label Offset past 100 lays a label out in the far half of its link, as
  // the optical levels maps do with a one-way link's reading: that half is
  // where it grows.
  test.each([
    ['a one-way link', true],
    ['a two-way link, each label by the far node', false],
  ])('%s with Label Offset 150: the labels grow where they are laid out', (_name, oneWay) => {
    const { off, on } = drawBoth((min) =>
      baseMap(min, spread(800), (wm) => {
        wm.links[0].singleDirection = oneWay;
        wm.links[0].sides.A.labelOffset = 150;
        wm.links[0].sides.Z.labelOffset = 150;
      })
    );
    const middles = (svg: SVGSVGElement) => valueLabels(svg).map((l) => l.shapes[0].cx);
    // The guard: the A label is laid out in the half by Node B.
    expect(middles(off)[0]).toBeGreaterThan(500);
    expect(fonts(valueLabels(on))).toEqual(oneWay ? [22.5] : [22.5, 22.5]);
    expect(middles(on)).toEqual(middles(off));
    expect(growthProblems(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });
});

describe('parallel trunks (#722)', () => {
  // Two links between Node A and Node B, `gapBy` apart: a pill at the
  // minimum is 47 high, so the trunks' pills cannot sit one above the other
  // as they do at their own size, and move along their links.
  const trunks = (gapBy: number) => (min: number | undefined) =>
    baseMap(min, spread(800), (wm) => {
      const second = generateBasicLink([wm.nodes[0], wm.nodes[1]]);
      second.id = 'nw-link-1';
      second.sides.A.query = 'traffic';
      second.sides.Z.query = 'traffic';
      wm.links.push(second);
      wm.nodes[0].anchors[Anchor.Right].numLinks = 2;
      wm.nodes[1].anchors[Anchor.Left].numLinks = 2;
      wm.links[0].sides.A.portLabel = 'Eth-Trunk1';
      wm.links[1].sides.A.portLabel = 'Eth-Trunk2';
      wm.links[0].linkOffset = -gapBy / 2;
      wm.links[1].linkOffset = gapBy / 2;
    });

  test.each([12, 20])(
    '%i apart: no pill is over an arrowhead of either trunk, and each trunk reads as one size',
    (gapBy) => {
      const { off, on } = drawBoth(trunks(gapBy));
      // The guards: four pills, all grown, and some moved along their links.
      const [before, after] = [valueLabels(off), valueLabels(on)];
      expect(after).toHaveLength(4);
      expect(Math.min(...fonts(after))).toBeGreaterThan(7);
      expect(after.some((l, k) => Math.abs(l.shapes[0].cx - before[k].shapes[0].cx) > 20)).toBe(true);

      expect(growthProblems(on, off)).toEqual([]);
      for (const room of roomAt(on)) {
        expect(room.arrow).toBeGreaterThanOrEqual(2.5 - 1e-6);
        expect(room.split).toBeGreaterThanOrEqual(2.5 - 1e-6);
      }
      const byLink = valueLabelsByLink(on);
      expect(byLink.map((pills) => pills.length)).toEqual([2, 2]);
      // A step apart at most: where one of a trunk's pills has no room for
      // the last step, the other takes it alone.
      byLink.forEach((pills) => expect(Math.abs(pills[1].fs - pills[0].fs)).toBeLessThanOrEqual(0.25));
      expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
    }
  );
});

describe("a link's value labels read as one size (#722)", () => {
  // One side with no reading: its "n/a" is shorter than the other side's
  // value, and has room for a larger font on a link too short for both at
  // the minimum. They grow together as far as the longer has room, and the
  // shorter on from there, to 1.25 times that and no more: held to the size
  // of the longer, the end of a link with room did not grow at all on a map
  // where the other end had none.
  test.each([200, 260])('nodes %i apart, a longer text on one side: the shorter grows on, to 1.25 times it', (by) => {
    const { off, on } = drawBoth((min) =>
      baseMap(min, spread(by), (wm) => {
        wm.links[0].sides.Z.query = 'no such series';
      })
    );
    const pills = valueLabels(on);
    expect(pills.map((l) => l.text)).toEqual(['2  Mb/s', 'n/a']);
    // The guards: they grew, and not to the minimum.
    expect(pills[0].fs).toBeGreaterThan(7);
    expect(pills[0].fs).toBeLessThan(22.5);
    expect(pills[1].fs).toBe(Math.floor((pills[0].fs * 1.25) / 0.25) * 0.25);
    expect(pills[1].fs).toBeLessThan(22.5);
    expect(growthProblems(on, off)).toEqual([]);
    // One more step and the longer one would be within a screen pixel of
    // its node or the arrowheads: the room either side of it is under the
    // 2 x 2.5 units and the 0.55 x 7 characters x 0.25 a step takes.
    const [a] = pills.map((l) => shapeBounds(l.shapes[0]));
    const [nodeA] = drawnLabels(on).map((l) => shapeBounds(l.shapes[0]));
    const room = a.x1 - nodeA.x2 + roomAt(on)[0].arrow;
    expect(room).toBeGreaterThanOrEqual(5 - 1e-6);
    expect(room).toBeLessThan(5 + 0.55 * 7 * 0.25 + 1.5 * 0.25 + 3.3 * 0.25);
  });

  // A link through a VIA point is drawn as two links, the first with one
  // label and the second with two.
  const through =
    (viaAt: number, ...edits: Array<(wm: Weathermap) => void>) =>
    (min: number | undefined) =>
      baseMap(min, spread(800), (wm) => {
        const via = { ...generateBasicNode('V', [viaAt, 300], theme), isConnection: true };
        via.anchors[Anchor.Center].numLinks = 2;
        wm.nodes.push(via);
        const pieces = [generateBasicLink([wm.nodes[0], via]), generateBasicLink([via, wm.nodes[1]])];
        pieces[0].sides.Z.anchor = Anchor.Center;
        pieces[1].sides.A.anchor = Anchor.Center;
        pieces.forEach((l, k) => {
          l.id = `piece-${k}`;
          l.sides.A.query = 'traffic';
          l.sides.Z.query = 'traffic';
        });
        wm.links = pieces;
        edits.forEach((edit) => edit(wm));
      });

  // With the VIA point near Node B the second piece is short, and the label
  // at Node B has room for less than the minimum. The label of the first
  // piece has room for the minimum, and is drawn within 1.25 times the one
  // at Node B: the pieces are one link.
  test('a link drawn through a VIA point is one link: its pieces read as one size', () => {
    const { off, on } = drawBoth(through(700));
    const sizes = fonts(valueLabels(on));
    expect(sizes).toHaveLength(3);
    // The guards: the last grew, and has less room than the minimum.
    expect(sizes[2]).toBeGreaterThan(7);
    expect(sizes[2]).toBeLessThan(22.5 / 1.25);
    expect(sizes[0]).toBe(Math.floor((sizes[2] * 1.25) / 0.25) * 0.25);
    expect(sizes[1]).toBeGreaterThanOrEqual(sizes[2]);
    expect(sizes[1]).toBeLessThanOrEqual(sizes[0]);
    expect(growthProblems(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });

  // A piece that ends at a VIA point has no arrowheads and one label, laid
  // out past its middle. Held to the half by its node, as a label of a link
  // with arrowheads is, it was moved back to the middle as soon as it grew.
  test('the label of a piece into a VIA point has all of that piece: it grows where it is laid out', () => {
    const { off, on } = drawBoth(through(600));
    const [before, after] = [valueLabels(off), valueLabels(on)];
    const [marks] = drawnLinkMarks(on);
    // The guards: the first piece has no arrowhead, its label is laid out
    // past its middle, and it grew to the minimum.
    expect(marks.arrows).toEqual([]);
    const [from, to] = marks.lines[0];
    expect(before[0].shapes[0].cx).toBeGreaterThan((from.x + to.x) / 2 + 10);
    expect(after[0].fs).toBe(22.5);
    expect(after[0].shapes[0].cx).toBe(before[0].shapes[0].cx);
    expect(growthProblems(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });

  // A node just above the far half of that piece, clear of the label as
  // laid out and in its way at the minimum, with no room past it before the
  // VIA point. The label moves back along the piece, past its middle, to
  // the room by its own node: no arrowheads there, and no other label.
  test('the label of a piece into a VIA point moves into the near half of the piece for room', () => {
    const { off, on } = drawBoth(
      through(600, (wm) => {
        wm.nodes.push(generateBasicNode('Node C, a wide one', [490, 268], theme));
      })
    );
    const [before, after] = [valueLabels(off), valueLabels(on)].map((ls) => shapeBounds(ls[0].shapes[0]));
    const [from, to] = drawnLinkMarks(on)[0].lines[0];
    const c = shapeBounds(drawnLabels(on).find((l) => l.text === 'Node C, a wide one')!.shapes[0]);
    // The guards: laid out past the middle of the piece, and a pill at the
    // minimum, 122 wide and 47 high, meets the node there and has no room
    // between it and the VIA point.
    expect((before.x1 + before.x2) / 2).toBeGreaterThan((from.x + to.x) / 2 + 10);
    expect(c.y2).toBeGreaterThan(300 - 47 / 2 - 2.5);
    expect(c.x1 - 2.5).toBeLessThan((before.x1 + before.x2) / 2 + 122 / 2);
    expect(to.x - c.x2 - 2.5).toBeLessThan(122 / 2);

    expect(fonts(valueLabels(on))[0]).toBe(22.5);
    expect((after.x1 + after.x2) / 2).toBeLessThan((from.x + to.x) / 2);
    expect(apart(after, c)).toBeGreaterThanOrEqual(2.5 - 1e-6);
    expect(growthProblems(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });
});

describe('port labels (#722)', () => {
  // Nodes 150 apart: each pill sits between its node and the arrowheads
  // with no room to grow, while the port labels, above the line, have room
  // above them. They stay the size of the value labels beside them.
  test('a port label is drawn no larger than the value label at its end', () => {
    const { off, on } = drawBoth((min) => baseMap(min, spread(150), portLabels));
    // The guards: the minimum applies (the nodes grew), and the pills did not.
    expect(drawnLabels(on)[0].fs).toBeGreaterThan(10);
    expect(fonts(valueLabels(on))).toEqual([7, 7]);
    expect(fonts(portLabelsOf(on))).toEqual([7, 7]);
    expect(growthProblems(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });

  test('with room for the value labels, the port labels grow with them', () => {
    const { off, on } = drawBoth((min) => baseMap(min, spread(800), portLabels));
    expect(fonts(valueLabels(on))).toEqual([22.5, 22.5]);
    expect(fonts(portLabelsOf(on))).toEqual([22.5, 22.5]);
    expect(growthProblems(on, off)).toEqual([]);
  });

  // A small node C just above the Gi0/1 label, narrower than the label is
  // long: growing, the label meets it. It used to move on along the link
  // past C, by up to its own length, and was drawn at the minimum 34 units
  // from Node A, by nothing. Now it stays by Node A and grows as far as C
  // lets it. The node labels are at the minimum already (23), so no node
  // grows and no label has a node to move off.
  test('a port label with something in its way stays by its node, at the size it has room for', () => {
    const { off, on } = drawBoth((min) =>
      baseMap(min, spread(800), portLabels, (wm) => {
        wm.settings.fontSizing.node = 23;
        wm.nodes.push(generateBasicNode('C', [165, 262], theme));
      })
    );
    const [before, after] = [portLabelsOf(off), portLabelsOf(on)];
    expect(after.map((l) => l.text)).toEqual(['Gi0/1', 'Gi0/2']);
    // The end by Node A: the left one.
    const leftEnd = (l: (typeof after)[number]) => l.shapes[0].cx - l.shapes[0].hw;
    expect(leftEnd(after[0])).toBeCloseTo(leftEnd(before[0]), 6);
    // It grew, to where one more step would bring it within a screen pixel
    // of C. Gi0/2 has nothing in its way, and is drawn 1.25 times that
    // (EVEN_SPREAD), not at the 22.5 it has room for.
    const c = drawnLabels(on).find((l) => l.text === 'C')!.shapes[0];
    const room = after[0].shapes[0].cy - after[0].shapes[0].hh - (c.cy + c.hh);
    expect(after[0].fs).toBeGreaterThan(7);
    expect(room).toBeGreaterThanOrEqual(2.5 - 1e-6);
    expect(room).toBeLessThan(2.5 + 0.25);
    expect(after[1].fs).toBe(Math.floor((after[0].fs * 1.25) / 0.25) * 0.25);
    expect(after[1].fs).toBeLessThan(22.5);
    expect(growthProblems(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });
});

describe('a steep link with port labels (#722)', () => {
  // A 1250 x 870 Viewbox in a 560 x 390 panel, drawn at 0.448: 9 px is a
  // 20.25 font.
  const steep =
    (to: [number, number], ...edits: Array<(wm: Weathermap) => void>) =>
    (min: number | undefined) =>
      baseMap(
        min,
        (wm) => {
          wm.settings.panel.panelSize = { width: 1250, height: 870 };
          const from: [number, number] = [790, 575];
          wm.nodes[0].position = from;
          wm.nodes[1].position = to;
          wm.links[0].nodes[0].position = from;
          wm.links[0].nodes[1].position = to;
        },
        ...edits
      );

  // Long port labels, turned with the link: the level box around each
  // reaches along most of the link, over the value labels' spots, and its
  // text does not. A value label that kept clear of those boxes moved along
  // its link toward its node, and took the room the node's label grows in.
  test('value labels beside turned port labels grow where they are laid out, and leave their nodes room', () => {
    const { off, on } = drawBoth(
      steep([830, 735], (wm) => {
        wm.nodes[0].label = 'Curb';
        wm.nodes[1].label = 'Subscriber';
        wm.links[0].sides.A.portLabel = 'Curb>Subscriber';
        wm.links[0].sides.Z.portLabel = 'Subscriber<Curb';
      }),
      560,
      390
    );
    const [before, after] = [valueLabels(off), valueLabels(on)];
    const ports = portLabelsOf(on);
    // The guards: the labels grew, and the box around a port label covers
    // a value label, which the port label itself does not.
    expect(fonts(after)[0]).toBeGreaterThan(7);
    expect(fonts(after)[1]).toBe(fonts(after)[0]);
    const covered = ports.flatMap((p) => after.map((v) => apart(shapeBounds(v.shapes[0]), shapeBounds(p.shapes[0]))));
    expect(Math.min(...covered)).toBeLessThan(0);

    // The A label is where it is laid out, and the Z label within a
    // screen pixel of it.
    expect(after[0].shapes[0].cx).toBe(before[0].shapes[0].cx);
    expect(after[0].shapes[0].cy).toBe(before[0].shapes[0].cy);
    expect(Math.abs(after[1].shapes[0].cy - before[1].shapes[0].cy)).toBeLessThan(screenPixel(on));
    // Both node labels reach the minimum.
    const fontOf = (text: string) => drawnLabels(on).find((l) => l.text === text)!.fs;
    expect([fontOf('Curb'), fontOf('Subscriber')]).toEqual([20.25, 20.25]);
    expect(growthProblems(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });

  // An upright link into a node with an icon: as the node's label grows it
  // moves the value label at its end up the link, and the port label beside
  // that one out of its way. Moved the other way round, port label first,
  // the value label ends on the port label and the node does not grow.
  test('a node that moves its value label and its port label grows', () => {
    const withIcon = (wm: Weathermap) => {
      wm.nodes[1].nodeIcon = {
        src: 'icon.svg',
        name: 'icon',
        size: { width: 36, height: 36 },
        padding: { vertical: 0, horizontal: 0 },
        drawInside: false,
      };
    };
    const { off, on } = drawBoth(
      steep([790, 765], withIcon, (wm) => {
        wm.nodes[1].label = 'Subscriber';
        wm.links[0].sides.Z.portLabel = 'Subscriber<Curb';
      }),
      560,
      390
    );
    const fontOf = (svg: SVGSVGElement, text: string) => drawnLabels(svg).find((l) => l.text === text)!.fs;
    const [before, after] = [valueLabels(off), valueLabels(on)];
    // The guard: the node moved its value label, up its link.
    expect(after[1].shapes[0].cy).toBeLessThan(before[1].shapes[0].cy);
    expect(fontOf(off, 'Subscriber')).toBe(10);
    expect(fontOf(on, 'Subscriber')).toBeGreaterThan(15);
    expect(growthProblems(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });
});

// The core/edge WAN demos at a 900 px window, where the map is drawn at
// 0.94 and labels may grow from 8 to 9.75: the tracker's case. The demos
// save the setting off; here each is drawn with it at the new-map default.
// The map has little room: on most links the pill at the lower end sits
// between its node's icon and the arrowheads, or one trunk's pill under the
// other's, with a unit or two to spare. Those are drawn as with the setting
// off, and the pill at the other end of such a link, which has room, grows.
describe('the core/edge demos at 900 px with the setting on (#722)', () => {
  const DEMOS = path.join(__dirname, '..', 'testing', 'grafana', 'dashboards');
  const drawDemo = async (file: string, minOnScreen: number | undefined) => {
    const dashboard = JSON.parse(fs.readFileSync(path.join(DEMOS, file), 'utf8'));
    const panel = dashboard.panels.find((p: { type: string }) => p.type === 'tamirsuliman-weathermap-panel');
    const options = JSON.parse(JSON.stringify(corpusOptions(panel)));
    expect(options.weathermap.settings.fontSizing.minOnScreen).toBeUndefined();
    if (minOnScreen !== undefined) {
      options.weathermap.settings.fontSizing.minOnScreen = minOnScreen;
    }
    const size = panelSizeAt(900, panel.gridPos, Boolean(panel.title));
    try {
      const { container } = render(<WeathermapPanel {...savedMapProps(options, size.width, size.height)} />);
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      return (container.querySelector('svg[id^="nw-"]') as SVGSVGElement).cloneNode(true) as SVGSVGElement;
    } finally {
      cleanup();
    }
  };

  // Each with how many of its seventeen value labels and of its eight port
  // labels reach the minimum, at the least.
  test.each([
    ['wm-port-label-offset.json', 6, 5],
    ['wm-wan-utilization.json', 6, 5],
    ['wm-incident-replay.json', 6, 5],
    ['wm-animated-traffic.json', 6, 5],
    ['wm-capacity-planning.json', 10, 6],
    ['wm-device-health.json', 6, 5],
    ['wm-drag-arrange.json', 3, 2],
  ])(
    '%s: no grown pill by an arrowhead, a split or a node; a link reads as one size; port labels by their nodes',
    async (file, values, ports) => {
      const off = await drawDemo(file, undefined);
      const on = await drawDemo(file, 9);
      // The guards: drawn below full size, so the minimum applies.
      expect(screenPixel(on)).toBeGreaterThan(1.05);
      expect(valueLabels(on).length).toBeGreaterThan(10);
      expect(portLabelsOf(on).length).toBeGreaterThan(5);
      expect(growthProblems(on, off)).toEqual([]);
      // And the option does something (#722): the label at the end of a
      // link with room reaches the minimum where the one at its other end
      // has none. Held to one size a link, two or three of these maps'
      // seventeen value labels grew, and one port label of eight.
      const atMinimum = (drawn: Array<{ fs: number }>) => drawn.filter((l) => l.fs === 9.75).length;
      expect(atMinimum(valueLabels(on))).toBeGreaterThanOrEqual(values);
      expect(atMinimum(portLabelsOf(on))).toBeGreaterThanOrEqual(ports);
      // Nothing overlaps or is cut off that is not with the setting off.
      const [had, has] = [overlapsAndClips(off), overlapsAndClips(on)];
      expect(has.overlaps.filter((pair) => !had.overlaps.includes(pair))).toEqual([]);
      expect(has.clipped.filter((key) => !had.clipped.includes(key))).toEqual([]);
      // No port label is larger than the largest value label.
      expect(Math.max(...fonts(portLabelsOf(on)))).toBeLessThanOrEqual(Math.max(...fonts(valueLabels(on))));
    }
  );
});
