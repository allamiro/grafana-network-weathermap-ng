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
//   every other link's arrowheads and colour split, and from the node
//   boxes, its own link's ends included. Where it has no such room it is
//   drawn as with the setting off. Grown, it may cover its own link's
//   arrowheads and colour split, as main did, but a link's labels leave a
//   piece of its line showing, as long as an arrowhead or 6 px
//   (hiddenOwnMarks): over all of a short link they hide its colour. Where
//   that leaves a label smaller than main drew it, the test says by how
//   much (checked on the demo maps in
//   WeathermapPanel.minLabelSize.mainSizes.test.tsx). A one-way link's
//   arrowhead is drawn back from its node as that grows: the node grows
//   only as far as the arrowhead stays clear of the other links' value
//   labels, and under none of its own link's whole;
// - a value label that moves along its link to find room stays on its part
//   of it: the half it is laid out in, and there the side it is laid out on
//   of the point where the link's colours meet;
// - a link's value labels are drawn at one size while each of them has
//   room for it. Where one has none, anywhere on its part of the link, the
//   others grow on, to no more than 1 / 0.85 times its size (GROUP_SPREAD),
//   and a link drawn through VIA points is one link;
// - a port label is held to 1.25 times the value label at its end
//   (EVEN_SPREAD) while that grows; then it grows on as far as it has room:
//   beside a pill that has none, it reaches the size it has room for;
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
  cornersOf,
  coversAll,
  drawnLabels,
  drawnLinkMarks,
  growthProblems,
  hiddenOwnMarks,
  measureTextLikeABrowser,
  overlapsAndClips,
  Point,
  roomBetween,
  screenPixel,
  textWidth,
  tipHalf,
  valueLabelsByLink,
} from './test/labelGeometry';
import { EVEN_SPREAD, GROUP_SPREAD, shapeBounds } from './labelGrowth';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMaps } from './test/savedMaps';
import { panelSizeAt } from './test/legendBoxes';
import { seeded } from './test/smallRandomMaps';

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
        toDataFrame({
          fields: [
            { name: 'Time', values: [1000, 2000] },
            { name: 'Value', values: [6.1e8, 7.345e8], config: { displayNameFromDS: 'traffic2' } },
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
// How far each value label is from the arrowheads and colour splits in its
// way, and how deep it covers them where that is negative (#722): of its
// own link's arrowheads, the half of each by the tip (`tip`), and all of
// each (`whole`); of every other link's arrowheads, all of them (`other`);
// and the nearest colour split, of any link.
const roomAt = (svg: SVGSVGElement) => {
  const marks = drawnLinkMarks(svg);
  const byLink = valueLabelsByLink(svg);
  return valueLabels(svg).map((l) => {
    const box = shapeBounds(l.shapes[0]);
    const at = cornersOf(l.shapes[0]);
    const own = byLink.findIndex((pills) => pills.some((p) => p.key === l.key));
    const heads = (ofOwn: boolean, part: (head: Point[]) => Point[]) =>
      Math.min(...marks.flatMap((m, k) => ((k === own) === ofOwn ? m.heads.map((h) => roomBetween(at, part(h))) : [])));
    return {
      tip: heads(true, tipHalf),
      whole: heads(true, (h) => h),
      other: heads(false, (h) => h),
      split: Math.min(...marks.flatMap((m) => (m.split ? [apart(box, m.split)] : []))),
    };
  });
};

describe('a short two-way link drawn small (#722)', () => {
  // The testData map at 0.4: 136 units of line between the node boxes, 24
  // of them arrowheads. Each half has room for a pill at a little over its
  // own size, not for one at the 22.5 the minimum asks for. The pills grow
  // over their own arrowheads, as on main (#722), until they would leave
  // less of their line showing than 6 px: to 9.5 (3.8 px). Main drew them
  // at 11.75 and 10.75 without port labels (4.7 and 4.3 px: 0.9 and 0.5 px
  // larger), and at 8.75 and 7.75 with them (its port labels did not grow).
  test.each([
    ['with port labels', portLabels],
    ['without port labels', () => undefined],
  ])('%s: the pills grow over their own arrowheads, as on main, to one size', (_name, edit) => {
    const { off, on } = drawBoth((min) => baseMap(min, edit));
    expect(screenPixel(on)).toBeCloseTo(2.5, 9);
    const sizes = fonts(valueLabels(on));
    expect(sizes).toEqual([9.5, 9.5]);
    expect(growthProblems(on, off)).toEqual([]);
    expect(hiddenOwnMarks(on, off)).toEqual([]);
    // Over their arrowheads.
    roomAt(on).forEach((room) => expect(room.whole).toBeLessThan(0));
    // The arrowheads where they were.
    expect(drawnLinkMarks(on)).toEqual(drawnLinkMarks(off));
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });

  // Each pill grows over its own arrowhead, the A one and the Z one, as on
  // main: the A one covers all of the A arrowhead there too (#722). Neither
  // covers the other side's arrowhead.
  test("a grown pill covers its own arrowhead, never all of the other side's: both directions", () => {
    const { off, on } = drawBoth((min) => baseMap(min));
    const [marks] = drawnLinkMarks(on);
    const pills = valueLabels(on);
    expect(pills).toHaveLength(2);
    expect(marks.heads).toHaveLength(2);
    // The guard: laid out, each is clear of the arrowheads.
    roomAt(off).forEach((room) => expect(room.whole).toBeGreaterThan(0));
    roomAt(on).forEach((room) => expect(room.whole).toBeLessThan(0));
    expect(coversAll(pills[0].shapes[0], marks.heads[1])).toBe(false);
    expect(coversAll(pills[1].shapes[0], marks.heads[0])).toBe(false);
    expect(growthProblems(on, off)).toEqual([]);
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
  // grows, and its arrowhead is drawn back from it, toward the label. Grown
  // a step, the label would leave less of the line showing between it and
  // the arrowhead than 6 px: it stays at its own size, 7 (2.8 px). Main drew
  // it at 9.25 (3.7 px), with 1.1 px of the line showing: 0.9 px larger.
  test('the value label stays at its size where growing would hide its line, its arrowhead moved back off its grown node', () => {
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
    // The guard: the arrowhead is drawn nearer to the label than it is laid
    // out.
    expect(drawn.arrows[0].x1).toBeLessThan(laidOut.arrows[0].x1 - 1);
    expect(labels[0].fs).toBe(7);
    // Clear of the half of the arrowhead by the tip, as drawn.
    expect(roomAt(on)[0].tip).toBeGreaterThanOrEqual(0);
    expect(growthProblems(on, off)).toEqual([]);
    expect(hiddenOwnMarks(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });

  // Nodes 160 or 200 apart, the label laid out by Node B (Label Offset 75
  // to 90). The label grows first and leaves its line showing; Node B grew
  // after it, over the line, and left 3.3 to 4 px of it showing, of the
  // 6 px asked (#722). A node takes a step only where the lines of its
  // links still show as much.
  test.each([
    [160, 75],
    [160, 85],
    [200, 80],
    [200, 90],
  ])('nodes %i apart, Label Offset %i: Node B, grown after the label, leaves its line showing', (by, offset) => {
    const { off, on } = drawBoth((min) =>
      baseMap(min, spread(by), (wm) => {
        wm.links[0].singleDirection = true;
        wm.links[0].sides.A.labelOffset = offset;
      })
    );
    // The guard: the label grew.
    expect(valueLabels(on)[0].fs).toBeGreaterThan(7);
    expect(hiddenOwnMarks(on, off)).toEqual([]);
    expect(growthProblems(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });

  // A one-way link has one colour and no point where two meet. Arrow Meet
  // Point, set on it, is no end to the room its label has. Nodes 240 apart,
  // where the label grows.
  test('Arrow Meet Point, which a one-way link does not draw, changes nothing', () => {
    const draw = (percent?: number) =>
      drawBoth((min) =>
        baseMap(min, spread(240), (wm) => {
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
  // its own size and covers them at 22.5; at 30 % it covers them as laid
  // out, with the setting off. Grown, it covers them where it is laid out,
  // as on main (#722): they do not hold it back.
  test.each([
    [20, 'clear of them as laid out'],
    [30, 'over them as laid out'],
  ])('arrowheads at %i %%, the A label %s: it grows where it is laid out, over them, as on main', (percent) => {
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
    expect(hiddenOwnMarks(on, off)).toEqual([]);
    const [a, z] = roomAt(on);
    expect(a.tip).toBeLessThan(0);
    expect(a.split).toBeLessThan(0);
    expect(valueLabels(on)[0].shapes[0].cx).toBe(valueLabels(off)[0].shapes[0].cx);
    expect(valueLabels(on)[0].shapes[0].cy).toBe(300);
    // The Z label has the room where it is, and grows there.
    expect(z.tip).toBeGreaterThan(100);
    expect(valueLabels(on)[1].shapes[0].cx).toBe(valueLabels(off)[1].shapes[0].cx);
    expect(drawnLinkMarks(on)).toEqual(drawnLinkMarks(off));
  });

  // Arrow Offset 80 draws the arrowheads 160 apart, the point where the
  // colours meet half way between them: a label at the minimum, 122 wide,
  // fits between the arrowheads, a screen pixel clear of both, and there it
  // is over that point. The A label is laid out between them, past that
  // point (Label Offset 64: about 50 past it, so the room past the arrowhead
  // is within the 120 units a label moves). It grows where it is laid out,
  // between the arrowheads, over that point, as on main (#722).
  test('arrowheads drawn apart: a label laid out between them grows there, as on main', () => {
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

    expect((after.x1 + after.x2) / 2).toBe((before.x1 + before.x2) / 2);
    expect(growthProblems(on, off)).toEqual([]);
    expect(hiddenOwnMarks(on, off)).toEqual([]);
    expect(roomAt(on)[0].split).toBeLessThan(0);
  });
});

describe("a value label's part of its link (#722)", () => {
  // Node A and Node B 640 apart, Arrow Meet Point at 24 % and the A label's
  // Label Offset at 30: the label is laid out at 15 % of the way, between
  // Node A and the arrowheads, where there is no room for one at the
  // minimum clear of them. Past the arrowheads there is, on the Z colour: a
  // label there reads as the value of the other direction. It grows on its
  // side of the point where the colours meet, over the arrowheads, as on
  // main (#722).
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

    // It grows to the minimum, its middle on its side of that point.
    expect(sizes[0]).toBe(22.5);
    expect((boxes(on)[0].x1 + boxes(on)[0].x2) / 2).toBeLessThan(marks.split!.x1);
    expect(growthProblems(on, off)).toEqual([]);
    expect(hiddenOwnMarks(on, off)).toEqual([]);
  });

  // Arrow Meet Point at 35 %, the arrowheads drawn 80 apart, and the A
  // label's Label Offset at 70: the label is laid out on the point where the
  // colours meet. It grows there, its middle on that point, not past it
  // onto the Z colour, as on main (#722).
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
    expect((boxes(on)[0].x1 + boxes(on)[0].x2) / 2).toBeLessThanOrEqual((marks.split!.x1 + marks.split!.x2) / 2 + 1e-6);
    expect(growthProblems(on, off)).toEqual([]);
    expect(hiddenOwnMarks(on, off)).toEqual([]);
  });

  // Arrow Meet Point at 42 % and the A label's Label Offset at 96: the label
  // is laid out past the point where the colours meet, short of the middle
  // of the link. Between the arrowheads and the middle there is no room for
  // it at the minimum clear of them; past the middle there is, before the Z
  // label. It stays in its half, the two labels in their order, and grows
  // over its own arrowheads, as on main (#722).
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

    expect(fonts(valueLabels(on))).toEqual([22.5, 22.5]);
    expect((boxes(on)[0].x1 + boxes(on)[0].x2) / 2).toBeLessThanOrEqual(middle + 1e-6);
    expect(growthProblems(on, off)).toEqual([]);
    expect(hiddenOwnMarks(on, off)).toEqual([]);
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
    expect(hiddenOwnMarks(on, off)).toEqual([]);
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
    '%i apart: no pill is over an arrowhead of the other trunk, or where its own colours meet, and each trunk reads as one size',
    (gapBy) => {
      const { off, on } = drawBoth(trunks(gapBy));
      // The guards: four pills, all grown, and some moved along their links.
      const [before, after] = [valueLabels(off), valueLabels(on)];
      expect(after).toHaveLength(4);
      expect(Math.min(...fonts(after))).toBeGreaterThan(7);
      expect(after.some((l, k) => Math.abs(l.shapes[0].cx - before[k].shapes[0].cx) > 20)).toBe(true);

      expect(growthProblems(on, off)).toEqual([]);
      for (const room of roomAt(on)) {
        expect(room.other).toBeGreaterThanOrEqual(2.5 - 1e-6);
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

describe('thin lines on a map drawn small (#722)', () => {
  // Two links at 45 degrees, 100 units apart. A grown label keeps from
  // another link's line the gap the clearance step keeps, not a screen
  // pixel, so that line is in its way thinner than drawn: at 0.3 a line 4
  // units wide, and at 0.42 one 2 units wide, is in its way with no width.
  // Such a line was in its way as the one level box round it, which takes
  // in the other link and its labels as well: they stopped at 22.75, or
  // moved 11 to 15 units along their links to grow.
  const parallel = (stroke: number) => (min: number | undefined) =>
    baseMap(min, (wm) => {
      wm.settings.panel.panelSize = { width: 1000, height: 600 };
      const at: Array<[number, number]> = [
        [300, 450],
        [500, 250],
        [370.7, 520.7],
        [570.7, 320.7],
      ];
      wm.nodes[0].position = at[0];
      wm.nodes[1].position = at[1];
      wm.links[0].nodes[0].position = at[0];
      wm.links[0].nodes[1].position = at[1];
      const [c, d] = [generateBasicNode('C', at[2], theme), generateBasicNode('D', at[3], theme)];
      wm.nodes.push(c, d);
      const second = generateBasicLink([c, d]);
      second.sides.A.query = 'traffic';
      second.sides.Z.query = 'traffic';
      wm.links.push(second);
      wm.links.forEach((l) => (l.stroke = stroke));
    });

  test('at 0.3, with lines 4 units wide, the labels grow as with lines 6 units wide', () => {
    const { off, on } = drawBoth(parallel(4), 300, 180);
    expect(screenPixel(on)).toBeCloseTo(10 / 3, 9);
    const wide = fonts(valueLabels(drawBoth(parallel(6), 300, 180).on));
    const sizes = fonts(valueLabels(on));
    expect(sizes).toHaveLength(4);
    sizes.forEach((size, k) => expect(Math.abs(size - wide[k])).toBeLessThanOrEqual(0.25));
    expect(growthProblems(on, off)).toEqual([]);
  });

  test('at 0.42, with lines 2 units wide, the labels grow where they are laid out', () => {
    const { off, on } = drawBoth(parallel(2), 420, 252);
    const [before, after] = [valueLabels(off), valueLabels(on)];
    expect(fonts(after)).toEqual([21.5, 21.5, 21.5, 21.5]);
    after.forEach((l, k) =>
      expect(Math.hypot(l.shapes[0].cx - before[k].shapes[0].cx, l.shapes[0].cy - before[k].shapes[0].cy)).toBeLessThan(
        1e-6
      )
    );
    expect(growthProblems(on, off)).toEqual([]);
  });
});

describe("a link's value labels read as one size (#722)", () => {
  // One side with no reading: its "n/a" is shorter than the other side's
  // value. They grow together until they would leave less of their line
  // showing between them than 6 px (#722). Main drew them over their
  // arrowheads until they were a screen pixel apart, with 1 px of the line
  // showing: at 13 and 14.25 (200 apart; now 0.8 and 1.3 px smaller) and
  // 18.5 and 20 (260 apart; now 0.7 and 1.3 px smaller).
  test.each([
    [200, [11, 11]],
    [260, [16.75, 16.75]],
  ])('nodes %i apart, a longer text on one side: they grow together, leaving their line showing', (by, sizes) => {
    const { off, on } = drawBoth((min) =>
      baseMap(min, spread(by), (wm) => {
        wm.links[0].sides.Z.query = 'no such series';
      })
    );
    const pills = valueLabels(on);
    expect(pills.map((l) => l.text)).toEqual(['2  Mb/s', 'n/a']);
    expect(fonts(pills)).toEqual(sizes);
    expect(growthProblems(on, off)).toEqual([]);
    expect(hiddenOwnMarks(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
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
  // piece has room for the minimum, and is drawn within 1 / 0.85 times the
  // one at Node B (GROUP_SPREAD): the pieces are one link.
  test('a link drawn through a VIA point is one link: its pieces read as one size', () => {
    const { off, on } = drawBoth(through(700));
    const sizes = fonts(valueLabels(on));
    expect(sizes).toHaveLength(3);
    // The guards: the last grew, and has less room than the minimum.
    expect(sizes[2]).toBeGreaterThan(7);
    expect(sizes[2]).toBeLessThan(22.5 / 1.25);
    expect(sizes[0]).toBe(Math.floor((sizes[2] * GROUP_SPREAD) / 0.25 + 1e-9) * 0.25);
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
  // with no room to grow (one step at most, 7.25: main drew both at 7),
  // while the port labels, above the line, have room above them. Held to the size of the value label beside it, a port label
  // with room stayed as small as a pill with none, as most are on a map of
  // short links; held to 1.25 times it (EVEN_SPREAD) for good, it stayed at
  // 8.75, nearly as small (#722). It is held so while the pills grow, then
  // grows on as far as it has room: the two grow toward each other over the
  // middle of the link, until they are a screen pixel apart.
  test('a port label with room grows past a value label with none, as far as it has room', () => {
    const { off, on } = drawBoth((min) => baseMap(min, spread(150), portLabels));
    // The guards: the minimum applies (the nodes grew), and the pills did not.
    expect(drawnLabels(on)[0].fs).toBeGreaterThan(10);
    fonts(valueLabels(on)).forEach((size) => expect(size).toBeLessThanOrEqual(7.25));
    expect(fonts(portLabelsOf(on))).toEqual([13.5, 12.75]);
    const [a, z] = portLabelsOf(on).map((l) => shapeBounds(l.shapes[0]));
    expect(z.x1 - a.x2).toBeGreaterThanOrEqual(2.5 - 1e-6);
    expect(z.x1 - a.x2).toBeLessThan(2.5 + textWidth('Gi0/2', 0.25));
    expect(growthProblems(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });

  // Nodes 230 apart: the pills have room for 12, and the port labels for
  // the minimum. Held to 1.25 times the pills for good, they stayed at 15.
  test('where the value label grew some of the way, the port label grows on past it, to the minimum', () => {
    const { off, on } = drawBoth((min) => baseMap(min, spread(230), portLabels));
    const [values, ports] = [fonts(valueLabels(on)), fonts(portLabelsOf(on))];
    expect(values[0]).toBeGreaterThan(7);
    expect(values[0]).toBeLessThan(22.5 / EVEN_SPREAD);
    expect(values[1]).toBe(values[0]);
    expect(ports).toEqual([22.5, 22.5]);
    expect(growthProblems(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });

  // A one-way link draws one value label, its A side's, by the middle of
  // the link. Its Z port label has no value label at its end: it is held to
  // that one instead, while that grows. Nodes 120 apart: the pill stays at
  // its own size, 7, where growing would hide its line (main drew it at 7
  // here too), while a long port name above the line has room. Held to
  // 1.25 times the pill for good, it would stay at 8.75 (#722); it grows on,
  // to 13 (5.2 px), where Node B, grown, and its arrowhead drawn back
  // toward the pill leave it room (main drew it at 7, 2.8 px). The only
  // port label: no other one holds it back.
  test("on a one-way link, the Z port label grows on past the link's one value label, as far as it has room", () => {
    const { off, on } = drawBoth((min) =>
      baseMap(min, spread(120), (wm) => {
        wm.links[0].singleDirection = true;
        wm.links[0].sides.Z.portLabel = 'Ethernet0/0/2';
      })
    );
    const values = valueLabels(on);
    const z = portLabelsOf(on).find((l) => l.text === 'Ethernet0/0/2')!;
    // The guards: one pill, short of the minimum, and the port label grew past it.
    expect(values).toHaveLength(1);
    expect(values[0].fs).toBeLessThan(22.5 / EVEN_SPREAD);
    expect(z.fs).toBeGreaterThan(values[0].fs * EVEN_SPREAD);
    expect(z.fs).toBe(13);
    // It moves off its own node as that grows, and ends beside it (4.5 units
    // here). Node A, at its link's other end, does not push it on toward
    // itself: it did, by 43 units, and left it 18.6 from its node (#722).
    const [label, node] = [z, drawnLabels(on).find((l) => l.key === 'node:1')!].map((l) => shapeBounds(l.shapes[0]));
    expect(node.x1 - label.x2).toBeLessThan(8);
    expect(growthProblems(on, off)).toEqual([]);
    expect(overlapsAndClips(on)).toEqual({ overlaps: [], clipped: [] });
  });

  // With the value labels hidden, Node B grows and draws the link's one
  // arrowhead back from it just the same. The arrowhead it moves was looked
  // at only with a value label shown (#722), and a port label was then
  // cleared of it where it is laid out, not where it is drawn. Two maps
  // where that left the label less than the screen pixel (2.5 units) labels
  // keep from an arrowhead:
  // - the link's own port label, on an upright link: it grew to 18.5, 1.9
  //   units from the arrowhead. It stops at 18;
  // - the port label of another link of Node B: Node B grew until its
  //   arrowhead was 1.1 units from it. It stops sooner.
  const oneWay = (from: [number, number], edit: (wm: Weathermap) => void) => (min: number | undefined) =>
    baseMap(
      min,
      (wm) => {
        wm.settings.panel.panelSize = { width: 1000, height: 600 };
        const to: [number, number] = [500, 300];
        wm.nodes[0].position = from;
        wm.nodes[1].position = to;
        wm.links[0].nodes[0].position = from;
        wm.links[0].nodes[1].position = to;
        wm.links[0].singleDirection = true;
        wm.settings.layers = { ...wm.settings.layers, valueLabels: false };
      },
      edit
    );
  test.each([
    [
      'its own link’s port label, which grows',
      oneWay([500, 410], (wm) => {
        wm.links[0].sides.Z.portLabel = 'Te1/0/2';
      }),
      18,
    ],
    [
      'another link’s port label, which stays at its size',
      oneWay([422, 255], (wm) => {
        const c = generateBasicNode('Node C', [439, 351], theme);
        const second = generateBasicLink([c, wm.nodes[1]]);
        second.sides.A.query = 'traffic';
        second.sides.Z.query = 'traffic';
        second.sides.A.anchor = wm.links[0].sides.A.anchor;
        second.sides.Z.anchor = wm.links[0].sides.Z.anchor;
        second.sides.Z.portLabel = 'Ethernet0/0/2';
        wm.nodes.push(c);
        wm.links.push(second);
      }),
      7,
    ],
  ])('value labels hidden: a one-way arrowhead its grown node draws back is clear of %s', (_name, build, size) => {
    const { off, on } = drawBoth(build);
    const roomOf = (svg: SVGSVGElement) => {
      const [port] = portLabelsOf(svg);
      return roomBetween(cornersOf(port.shapes[0]), drawnLinkMarks(svg)[0].heads[0]);
    };
    const [[laidOut]] = drawnLinkMarks(off)[0].heads;
    const [[drawn]] = drawnLinkMarks(on)[0].heads;
    // The guards: no value label, one port label, clear of the arrowhead as
    // laid out, and the arrowhead drawn back.
    expect(valueLabels(on)).toHaveLength(0);
    expect(portLabelsOf(on)).toHaveLength(1);
    expect(roomOf(off)).toBeGreaterThan(screenPixel(off));
    expect(Math.hypot(drawn.x - laidOut.x, drawn.y - laidOut.y)).toBeGreaterThan(1);
    expect(roomOf(on)).toBeGreaterThanOrEqual(screenPixel(on) - 1e-6);
    expect(portLabelsOf(on)[0].fs).toBe(size);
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

    // Each is within a screen pixel of where it is laid out: the port
    // labels grow past them, to the minimum (the nodes take the first half
    // of their growth first, FIRST_LEVELS, and leave the value labels
    // 13.75, where they had 14.5 before and have 13.25 on main; held to
    // 1.25 times that for good, the port labels stayed at 17, #722), and
    // they keep a screen pixel from the text of the one at the other end.
    expect(fonts(after)[0]).toBe(13.75);
    expect(fonts(ports)).toEqual([20.25, 20.25]);
    after.forEach((l, k) => {
      const [is, was] = [l.shapes[0], before[k].shapes[0]];
      expect(Math.hypot(is.cx - was.cx, is.cy - was.cy)).toBeLessThan(screenPixel(on));
    });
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
    ['wm-port-label-offset.json', 6, 8],
    ['wm-wan-utilization.json', 6, 8],
    ['wm-incident-replay.json', 6, 8],
    ['wm-animated-traffic.json', 6, 8],
    ['wm-capacity-planning.json', 10, 8],
    ['wm-device-health.json', 6, 8],
    // Two of drag-arrange's: the 181.0 label is held to 1 / 0.85 times the
    // 841.0 at the other end of its link (GROUP_SPREAD), 8.74 px (#722).
    ['wm-drag-arrange.json', 2, 6],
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
      // seventeen value labels grew, and one port label of eight. And a
      // port label reaches it beside a pill that stays at 8 (9.75 is within
      // 1.25 times 8): held to the size of that pill, five of the eight
      // did, and two of drag-arrange's.
      const atMinimum = (drawn: Array<{ fs: number }>) => drawn.filter((l) => l.fs === 9.75).length;
      expect(atMinimum(valueLabels(on))).toBeGreaterThanOrEqual(values);
      expect(atMinimum(portLabelsOf(on))).toBeGreaterThanOrEqual(ports);
      // Nothing overlaps or is cut off that is not with the setting off.
      const [had, has] = [overlapsAndClips(off), overlapsAndClips(on)];
      expect(has.overlaps.filter((pair) => !had.overlaps.includes(pair))).toEqual([]);
      expect(has.clipped.filter((key) => !had.clipped.includes(key))).toEqual([]);
      // No port label is larger than 1.25 times the largest value label (EVEN_SPREAD).
      expect(Math.max(...fonts(portLabelsOf(on)))).toBeLessThanOrEqual(
        Math.max(...fonts(valueLabels(on))) * EVEN_SPREAD
      );
    }
  );
});

describe('saved maps where labels were held back for no reason of their own (#722)', () => {
  // A saved map in the panel it has on a dashboard in a browser `browser`
  // px wide, with the setting off and at 9 px.
  const drawSaved = async (name: string, browser: number, minOnScreen: number | undefined) => {
    const panel = savedMaps().find((m) => m.name === name)!.panel;
    const options = JSON.parse(JSON.stringify(corpusOptions(panel)));
    expect(options.weathermap.settings.fontSizing.minOnScreen).toBeUndefined();
    if (minOnScreen !== undefined) {
      options.weathermap.settings.fontSizing.minOnScreen = minOnScreen;
    }
    const size = panelSizeAt(browser, panel.gridPos, Boolean(panel.title));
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
  const bothAt = async (name: string, browser: number) => {
    const [off, on] = [await drawSaved(name, browser, undefined), await drawSaved(name, browser, 9)];
    // The guard: drawn below full size, so the minimum applies.
    expect(screenPixel(on)).toBeGreaterThan(1.05);
    expect(growthProblems(on, off)).toEqual([]);
    const [had, has] = [overlapsAndClips(off), overlapsAndClips(on)];
    expect(has.overlaps.filter((pair) => !had.overlaps.includes(pair))).toEqual([]);
    expect(has.clipped.filter((key) => !had.clipped.includes(key))).toEqual([]);
    return { off, on, floor: 9 * screenPixel(on) };
  };
  const textOf = (l: { text: string }) => l.text.replace(/\s+/g, ' ');

  // The clearance step puts a pill as near a line as its gap (1 unit), and
  // a pill grows keeping that gap, not a screen pixel where that is more:
  // two of the three pills of the 878.0 Mb/s links grow (they were drawn at
  // their own size, held there by a line they were already that near).
  test('the 1.5.12 rack cabling at 1440 px: a pill by a line grows', async () => {
    const { off, on } = await bothAt('corpus/v1.5.12-rack-cabling', 1440);
    const of = (svg: SVGSVGElement) => fonts(valueLabels(svg).filter((l) => textOf(l) === '878.0 Mb/s'));
    const [was, is] = [of(off), of(on)];
    expect(was).toHaveLength(3);
    expect(is.filter((size, k) => size > was[k]).length).toBeGreaterThanOrEqual(2);
  });

  // The DWDM ring at 900 px, the links at ILA-2 (#722). Grown on alone, the
  // pills of ILA-2 to ROADM-4 stopped at 9.5 and 11.75, under 0.85 of each
  // other, and read as two sizes side by side. They grow on alone now only
  // as far as 1 / 0.85 times the other (GROUP_SPREAD).
  test('the DWDM ring at 900 px: the pills of each link at ILA-2 read as one size', async () => {
    const { on } = await bothAt('demo/wm-dwdm-ring.json', 900);
    const byLink = valueLabelsByLink(on);
    // ROADM-3 to ILA-2 and ILA-2 to ROADM-4.
    for (const [k, texts] of [
      [3, ['-18.4 dBm', '-19.2 dBm']],
      [4, ['-25.9 dBm', '-28.3 dBm']],
    ] as const) {
      expect(byLink[k].map(textOf)).toEqual(texts);
      const sizes = fonts(byLink[k]);
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(Math.max(...sizes) / GROUP_SPREAD - 1e-9);
    }
  });

  // The FTTx PON demo at 900 px (#722). A node grows first, by half its
  // steps, while the labels it carries are at their own size, and a pill
  // grown by its own arrowhead does not hold it back: these three node
  // labels, held at their own size 10 before, grow as far as on main (12.75,
  // 10.75 and 10.5) or further.
  test('the FTTx PON demo at 900 px: node labels grow as far as on main', async () => {
    const { on } = await bothAt('demo/wm-fttx-pon.json', 900);
    const fontOf = (text: string) => drawnLabels(on).find((l) => textOf(l) === text)!.fs;
    const onMain = [12.75, 10.75, 10.5];
    ['Curb', 'CBU', 'SDH'].forEach((text, k) => expect(fontOf(text)).toBeGreaterThanOrEqual(onMain[k]));
  });

  // eth2 is laid out as near another link's line as its own, beside node
  // "1" of another link: it grows away from its line (#722), and holds no
  // other port label back. Node "1" moves it along its link as it grows, as
  // a node moves its own (#722), and it grows with the rest, to the size
  // they are evened out to.
  test('the layer visibility demo at 900 px: a port label laid out by another link grows, and holds no other back', async () => {
    const { off, on } = await bothAt('demo/wm-layer-visibility.json', 900);
    const eth2 = (svg: SVGSVGElement) => portLabelsOf(svg).find((l) => l.text === 'eth2')!;
    expect(eth2(on).fs).toBeGreaterThan(eth2(off).fs);
    expect(eth2(on).fs).toBe(Math.max(...fonts(portLabelsOf(on))));
  });
});

// Five small maps on which 1.8.17 did not keep a link's line or arrowhead
// showing (#722), each drawn as it is and nudged from a seed.
describe('what a link shows, where labels are pushed, far off or over a bend (#722)', () => {
  type Edit = (wm: Weathermap, by: (most: number) => number) => void;
  interface Case {
    name: string;
    min: number;
    width: number;
    height: number;
    edit: Edit;
  }
  const place = (wm: Weathermap, a: [number, number], b: [number, number]) => {
    wm.settings.panel.panelSize = { width: 1000, height: 600 };
    [a, b].forEach((at, k) => {
      wm.nodes[k].position = at;
      wm.links.forEach((l) => (l.nodes[k].position = at));
    });
  };
  const draw = ({ min, width, height, edit }: Case, by: (most: number) => number = () => 0) =>
    drawBoth((on) => baseMap(on === undefined ? undefined : min, (wm) => edit(wm, by)), width, height);
  const nodeFonts = (svg: SVGSVGElement) => fonts(drawnLabels(svg).filter((l) => l.key.startsWith('node:')));

  // A link between two others with their value labels off. Its Z value label
  // has no room to grow, and its A one grows a little. The short port label
  // P2 then grows, last, and is read with its line only beside it: it pushes
  // the Z value label, still at its own size, along the link, toward the A one.
  const pushed: Case = {
    name: 'a value label pushed at its own size by its port label',
    min: 7.25,
    width: 400,
    height: 240,
    edit: (wm, by) => {
      const [link] = wm.links;
      const [a, b] = wm.nodes;
      a.label = 'N0';
      b.label = 'N1';
      link.sides.A.query = link.sides.Z.query = 'traffic2';
      const beside = [27, -24].map((offset, k) => {
        const l = generateBasicLink([a, b]);
        l.id = `beside-${k}`;
        l.linkOffset = offset + by(1);
        l.valueLabels = false;
        l.singleDirection = k === 0;
        l.sides.A.anchor = l.sides.Z.anchor = Anchor.Center;
        return l;
      });
      link.sides.A.anchor = link.sides.Z.anchor = Anchor.Center;
      link.sides.A.portLabel = 'e1/1';
      link.sides.Z.portLabel = 'P2';
      link.sides.A.labelOffset = 33;
      link.sides.Z.labelOffset = 51;
      wm.links.push(...beside);
      place(wm, [354 + by(1), 236 + by(1)], [189 + by(1), 274 + by(1)]);
    },
  };
  // A one-way link moved off its nodes' middles (Link Offset), so that its
  // arrowhead is beside Node B, not over its edge, and its value label by it.
  const oneWay: Case = {
    name: 'a value label by the arrowhead of a one-way link',
    min: 9,
    width: 400,
    height: 240,
    edit: (wm, by) => {
      const [link] = wm.links;
      link.singleDirection = true;
      link.linkOffset = 28 + by(1);
      link.sides.A.labelOffset = 140 + Math.round(by(4));
      place(wm, [440 + by(3), 300], [560 + by(3), 300]);
    },
  };
  // A Label Offset far past the end of the link (saved in a dashboard's
  // JSON: the editor stops at 100): the value label is nowhere near the line.
  const far: Case = {
    name: 'a value label far off its line, between nodes that grow',
    min: 9,
    width: 400,
    height: 240,
    edit: (wm, by) => {
      const [link] = wm.links;
      wm.nodes[0].label = 'CORE1';
      wm.nodes[1].label = 'EDGE2';
      link.singleDirection = true;
      link.sides.A.anchor = link.sides.Z.anchor = Anchor.Center;
      link.sides.A.labelOffset = 560 + Math.round(by(10));
      place(wm, [450 + by(0.5), 300], [536 + by(0.5), 300]);
    },
  };
  // A link that turns sharply back on itself: a pill over its bends covers
  // some of each run, far more of the line than the pill is long. The
  // arrowheads are on its first run: drawn straight, one over a bend is
  // shorter than the line it is on, which hiddenOwnMarks would count.
  const bend: Case = {
    name: 'value labels over sharp bends',
    min: 9,
    width: 650,
    height: 390,
    edit: (wm, by) => {
      const [link] = wm.links;
      link.arrowMeetPercent = 18;
      link.waypoints = [
        { x: 485 + by(1), y: 280 + by(1) },
        { x: 515 + by(1), y: 330 + by(1) },
        { x: 485 + by(1), y: 330 + by(1) },
      ];
      place(wm, [415, 300], [585, 300]);
    },
  };
  // The arrowhead beside Node B moves back as that grows, and no line is
  // drawn past its tip: what shows of the line is up to there.
  const movedBack: Case = {
    name: 'a one-way arrowhead its node moves back toward the value label',
    min: 9,
    width: 400,
    height: 240,
    edit: (wm, by) => {
      const [link] = wm.links;
      wm.nodes[0].label = 'CORE1';
      wm.nodes[1].label = 'EDGE2';
      link.singleDirection = true;
      link.sides.A.anchor = link.sides.Z.anchor = Anchor.Center;
      link.linkOffset = -12.6 + by(0.5);
      link.sides.A.labelOffset = 81 + Math.round(by(2));
      place(wm, [450 + by(1), 300], [604 + by(1), 300]);
    },
  };
  const cases = [pushed, oneWay, far, bend, movedBack];

  test.each(cases)('$name: the line and the arrowhead show', (c) => {
    const { off, on } = draw(c);
    // The guard: a value label grew.
    expect(Math.max(...fonts(valueLabels(on)))).toBeGreaterThan(7);
    expect(hiddenOwnMarks(on, off)).toEqual([]);
  });

  // One-way links that run past the side of Node B (Link Offset), found among
  // seeded random maps: each breaks without one of the rules named for it.
  // `sizes` are those of the value label and the two nodes.
  interface Beside {
    name: string;
    min: number;
    a: [string, number];
    b: [string, number, number];
    offset: number;
    label: number;
    traffic: 'traffic' | 'traffic2';
    avoid?: boolean;
    sizes: number[];
  }
  const beside: Beside[] = [
    {
      name: 'the node stops where the arrowhead it moves back would leave too little of the line',
      min: 9,
      a: ['CORE-LONG', 400],
      b: ['E2', 551, 308],
      offset: -12.55,
      label: 113,
      traffic: 'traffic',
      sizes: [12.25, 16.25, 16.5],
    },
    {
      name: 'the line past a moved arrowhead is not counted in the quick estimate',
      min: 7,
      a: ['C1', 400],
      b: ['EDGE2-VERY-LONG-NAME', 603, 295],
      offset: 12.57,
      label: 66,
      traffic: 'traffic2',
      sizes: [13.5, 16.25, 14.5],
    },
    {
      name: 'a label that Avoid label collisions placed keeps off an arrowhead its node moves',
      min: 6,
      a: ['C1', 450],
      b: ['E2', 547, 243],
      offset: 22.6,
      label: 132,
      traffic: 'traffic2',
      avoid: true,
      sizes: [12.75, 15, 15],
    },
    {
      name: 'and off one that stays where it is laid out',
      min: 4,
      a: ['C1', 450],
      b: ['E2', 540, 362],
      offset: -18.31,
      label: 230,
      traffic: 'traffic2',
      avoid: true,
      sizes: [7, 10, 10],
    },
    {
      name: 'a label laid out over part of the tip does not hold its node back',
      min: 4.5,
      a: ['C1', 450],
      b: ['E2', 537, 238],
      offset: 13.84,
      label: 167,
      traffic: 'traffic',
      sizes: [11.25, 11.25, 11.25],
    },
  ];
  test.each(beside)('beside its node: $name', ({ min, a, b, offset, label, traffic, avoid, sizes }) => {
    const { off, on } = draw({
      name: '',
      min,
      width: 400,
      height: 240,
      edit: (wm) => {
        const [link] = wm.links;
        wm.nodes[0].label = a[0];
        wm.nodes[1].label = b[0];
        wm.settings.link.labelCollision = avoid;
        link.singleDirection = true;
        link.sides.A.anchor = link.sides.Z.anchor = Anchor.Center;
        link.sides.A.query = link.sides.Z.query = traffic;
        link.linkOffset = offset;
        link.sides.A.labelOffset = label;
        place(wm, [a[1], 300], [b[1], b[2]]);
      },
    });
    expect(hiddenOwnMarks(on, off)).toEqual([]);
    expect([...fonts(valueLabels(on)), ...nodeFonts(on)]).toEqual(sizes);
  });

  test('the value label by a one-way arrowhead no longer holds back the node there', () => {
    const { on } = draw(oneWay);
    // Node B was held at 17, for all its links; it has room for the minimum.
    expect(nodeFonts(on)).toEqual([22.5, 22.5]);
  });

  // At a minimum the nodes are over already, none of them grows, and the
  // arrowhead stays where it is laid out: it is kept clear all the same.
  test('nor does the label cover the arrowhead where the nodes do not grow', () => {
    const { off, on } = draw({ ...oneWay, min: 4 });
    expect(nodeFonts(on)).toEqual([10, 10]);
    // It moves back along its link off the arrowhead's tip, and grows there.
    expect(fonts(valueLabels(on))).toEqual([9.25]);
    expect(hiddenOwnMarks(on, off)).toEqual([]);
  });

  // A label laid out over all of the arrowhead covers it with the option off
  // too: it grows there, as in 1.8.17, and is not held at its own size.
  test('a label laid out over a one-way arrowhead grows there', () => {
    const { off, on } = draw({
      ...oneWay,
      edit: (wm, by) => {
        oneWay.edit(wm, by);
        wm.links[0].sides.A.labelOffset = 150;
      },
    });
    const [[head]] = drawnLinkMarks(off).map((m) => m.heads);
    expect(coversAll(valueLabels(off)[0].shapes[0], head)).toBe(true);
    expect(fonts(valueLabels(on))).toEqual([12]);
  });

  // A one-way link that passes Node B's box on its way to a last bend, and
  // comes back to the node from there (#722). As Node B grows, the arrowhead
  // moves back from the node's edge along that last stretch. It was drawn
  // where the link first passes the node instead, and the line after it,
  // with the last bend, was not drawn.
  describe('a one-way link bent round its own target node', () => {
    const last = { x: 540, y: 410 };
    const round = (by: (most: number) => number = () => 0) =>
      drawBoth((min) =>
        baseMap(min, (wm) => {
          const [link] = wm.links;
          link.singleDirection = true;
          link.sides.A.anchor = link.sides.Z.anchor = Anchor.Center;
          link.waypoints = [{ x: 510 + by(4), y: 340 + by(4) }, last];
          place(wm, [420 + by(4), 360 + by(4)], [530 + by(4), 360 + by(4)]);
        })
      );
    // What is wrong with the link as drawn, if anything.
    const problems = ({ off, on }: { off: SVGSVGElement; on: SVGSVGElement }) => {
      const [[was], [is]] = [drawnLinkMarks(off), drawnLinkMarks(on)];
      const atBend = (line: Point[]) => line.some((p) => Math.hypot(p.x - last.x, p.y - last.y) < 1e-6);
      const [laidOut, tip] = [was.heads[0][0], is.heads[0][0]];
      return [
        ...(atBend(was.lines[0]) ? [] : ['the guard: laid out, the line does not reach its last bend']),
        ...(atBend(is.lines[0]) ? [] : ['the line stops before its last bend']),
        // On the last stretch: between the bend and where it is laid out.
        ...(distanceTo(tip, last, laidOut) < 1e-6 ? [] : [`the arrowhead is at ${tip.x}, ${tip.y}`]),
      ];
    };
    const distanceTo = (p: Point, a: Point, b: Point) =>
      Math.hypot(p.x - a.x, p.y - a.y) + Math.hypot(b.x - p.x, b.y - p.y) - Math.hypot(b.x - a.x, b.y - a.y);

    const grew = ({ off, on }: { off: SVGSVGElement; on: SVGSVGElement }) => nodeFonts(on)[1] > nodeFonts(off)[1];

    test('its arrowhead moves back along its last stretch, and its line is drawn up to there', () => {
      const drawn = round();
      // The guards: Node B grew, and its arrowhead moved.
      expect(grew(drawn)).toBe(true);
      expect(drawnLinkMarks(drawn.on)[0].heads).not.toEqual(drawnLinkMarks(drawn.off)[0].heads);
      expect(problems(drawn)).toEqual([]);
    });

    test('40 maps nudged from it', () => {
      const wrong: string[] = [];
      let grown = 0;
      for (let seed = 0; seed < 40; seed++) {
        const rnd = seeded(seed);
        const nudges = Array.from({ length: 6 }, () => rnd() * 2 - 1);
        let at = 0;
        const drawn = round((most) => nudges[at++ % nudges.length] * most);
        grown += grew(drawn) ? 1 : 0;
        problems(drawn).forEach((problem) => wrong.push(`seed ${seed}: ${problem}`));
      }
      expect(wrong).toEqual([]);
      // The guard: on most of them Node B grows, and moves the arrowhead.
      expect(grown).toBeGreaterThanOrEqual(25);
    });

    // The last stretch off Node B is shorter than half an arrowhead: looked
    // for that far at a time, it was passed over, and the arrowhead drawn
    // before the last bend, 39 further back.
    test('a last stretch shorter than half an arrowhead is not passed over', () => {
      const { on } = drawBoth((min) =>
        baseMap(min, (wm) => {
          const [link] = wm.links;
          link.singleDirection = true;
          link.sides.A.anchor = link.sides.Z.anchor = Anchor.Center;
          link.waypoints = [
            { x: 578, y: 342 },
            { x: 616, y: 364 },
          ];
          place(wm, [361, 330], [619, 349]);
        })
      );
      const [tip] = drawnLinkMarks(on)[0].heads[0];
      expect(Math.hypot(tip.x - 618, tip.y - 356)).toBeLessThan(1);
    });
  });

  // Neither value label has room to grow: they are laid out as with the
  // option off, whatever shows of the line, and the nodes grow and move them
  // as in 1.8.17. Held to the rule there, the nodes stay at their own size.
  test('value labels at their own size do not hold their nodes back for the line', () => {
    const { on } = drawBoth((min) =>
      baseMap(min, (wm) => {
        place(wm, [440, 300], [560, 360]);
        wm.links[0].sides.A.query = wm.links[0].sides.Z.query = 'traffic2';
      })
    );
    expect(fonts(valueLabels(on))).toEqual([7, 7]);
    expect(nodeFonts(on)).toEqual([12.25, 12.25]);
  });

  test.each(cases)('$name: 40 maps nudged from it', (c) => {
    const wrong: string[] = [];
    for (let seed = 0; seed < 40; seed++) {
      // The same nudges with the option off and on.
      const nudges = Array.from(
        { length: 32 },
        (
          (rnd) => () =>
            rnd() * 2 - 1
        )(seeded(seed))
      );
      const next = { at: 0 };
      const { off, on } = draw(
        { ...c, edit: (wm, by) => ((next.at = 0), c.edit(wm, by)) },
        (most) => nudges[next.at++] * most
      );
      hiddenOwnMarks(on, off).forEach((problem) => wrong.push(`seed ${seed}: ${problem}`));
    }
    expect(wrong).toEqual([]);
  });
});
