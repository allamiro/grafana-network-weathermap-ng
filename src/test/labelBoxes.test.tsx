// The label checks themselves (#722): which link a label is drawn for, and
// which links are one link to it. A check that takes another link for a
// label's own reports the label on its own line and says nothing of the line
// it is really on, so these are held to what the panel does (linkChains in
// WeathermapPanel.tsx, weightOf in labelClearance.ts):
//
//   - the pieces of a link joined at a VIA point are one link, whatever
//     anchors they use there (on its left and its right they end 12 px apart);
//   - links drawn on one and the same line are one link;
//   - a value label is of the link the panel draws it for, which is not
//     always the nearest: it may sit beside its line, nearer one that crosses;
//   - another link's line counts for a value label when it runs within
//     ALONG_DEGREES (the panel's number) of the label's own link.
//
// The drawings here are written out as the panel writes its own: what the
// checks read of a map is its markup. Two saved maps drawn by the panel keep
// them to that markup.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { createTheme, ThemeContext } from '@grafana/data';
import { WeathermapPanel } from '../WeathermapPanel';
import {
  ALONG_DEGREES,
  labelBoxes,
  labelProblems,
  linkInks,
  mapSvg,
  measureTextLikeABrowser,
  oneLink,
  ownLinks,
} from './labelBoxes';
import { savedMapProps, savedMaps } from './savedMaps';
import { corpusOptions } from './upgradeCorpusData';

jest.setTimeout(120000);
measureTextLikeABrowser();

type XY = [number, number];

const along = (from: XY, to: XY, t: number): XY => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
const points = (...p: XY[]) => p.map((q) => q.join(',')).join(' ');

// A node as MapNode draws one: a group that sets display and cursor, with
// its box. A VIA point's box is transparent, and it has none without a label.
const node = (name: string, [x, y]: XY) =>
  `<g display="inline" cursor="move" transform="translate(${x},${y})">` +
  `<rect x="-20" y="-10" width="40" height="20" fill="#37872d"></rect><text>${name}</text></g>`;
const via = ([x, y]: XY, label = '', display = 'inline') =>
  `<g display="${display}" cursor="move" transform="translate(${x},${y})">` +
  (label ? `<rect x="-15" y="-8" width="30" height="16" fill="transparent"></rect><text>${label}</text>` : '') +
  `</g>`;
// A node with no label and no icon: nothing is drawn of it, and it is no VIA point.
const unseen = ([x, y]: XY) => `<g display="inline" cursor="move" transform="translate(${x},${y})"></g>`;

// An arrowhead with its tip `t` of the way from `from` to `to`.
const head = (from: XY, to: XY, t: number) => {
  const tip = along(from, to, t);
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const [ux, uy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  const back: XY = [tip[0] - 6 * ux, tip[1] - 6 * uy];
  return points(tip, [back[0] - 4 * uy, back[1] + 4 * ux], [back[0] + 4 * uy, back[1] - 4 * ux]);
};

interface Link {
  from: XY;
  to: XY;
  // it starts at a VIA point: the panel draws the junction dot there
  leavesVia?: boolean;
  // it ends at a VIA point: one line all the way, and no arrowhead
  entersVia?: boolean;
  // one line all the way to an arrowhead at Z
  oneWay?: boolean;
}

// A link as the panel draws one: the A half and its arrowhead, then the Z
// half and its own, which meet in the middle.
const link = ({ from, to, leavesVia, entersVia, oneWay }: Link) => {
  const dot = leavesVia ? `<circle cx="${from[0]}" cy="${from[1]}" r="2"></circle>` : '';
  const line = (...p: XY[]) => `<polyline points="${points(...p)}" stroke-width="4"></polyline>`;
  const arrow = (a: XY, b: XY, t: number) => `<polygon points="${head(a, b, t)}"></polygon>`;
  const drawn = entersVia
    ? line(from, to) + dot
    : oneWay
      ? line(from, along(from, to, 0.97)) + dot + arrow(from, to, 1)
      : line(from, along(from, to, 0.47)) +
        dot +
        arrow(from, to, 0.5) +
        line(to, along(to, from, 0.47)) +
        arrow(to, from, 0.5);
  return `<g data-testid="link">${drawn}</g>`;
};

// A value label, 40 by 14, centred on a point.
const pill = (text: string, [x, y]: XY) =>
  `<g data-testid="link-value-label" transform="translate(${x},${y})">` +
  `<rect x="-20" y="-7" width="40" height="14" stroke-width="0"></rect><text>${text}</text></g>`;

// The map: the links, the nodes over them, then the value labels of the A
// sides in link order and those of the Z sides in link order.
const draw = (map: { nodes: string[]; links: Link[]; a: string[]; z?: string[] }): Element => {
  const host = document.createElement('div');
  host.innerHTML =
    `<svg id="nw-drawn" viewBox="0 0 1000 700"><g>${map.links.map(link).join('')}</g><g>${map.nodes.join('')}</g>` +
    `<g>${map.a.join('')}</g><g>${(map.z ?? []).join('')}</g></svg>`;
  return host.querySelector('svg')!;
};

const chains = (svg: Element) => linkInks(svg).map((l) => l.chain);
/** The problems a value label has with the links, by its text. */
const linksOn = (svg: Element, text: string) =>
  labelProblems(svg)
    .map((p) => p.key)
    .filter((key) => key.startsWith('link ') && key.endsWith(` × value "${text}"`));

const DARK = createTheme({ colors: { mode: 'dark' } });
const saved = savedMaps();
// A saved map as the panel draws it for a viewer, as the overlap checks draw it.
const drawSaved = async (name: string): Promise<SVGSVGElement> => {
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(
      <ThemeContext.Provider value={DARK}>
        <WeathermapPanel {...savedMapProps(corpusOptions(saved.find((m) => m.name === name)!.panel), 1000, 700)} />
      </ThemeContext.Provider>
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    return mapSvg(container)!;
  } finally {
    quiet.forEach((s) => s.mockRestore());
  }
};
afterEach(cleanup);

describe('the pieces of a link joined at a VIA point are one link, whatever anchors they use (#722)', () => {
  // A to a VIA point's left anchor, and on from its right anchor to B, back
  // under the first piece: each piece's label is on the other piece's line.
  const folded = (joined: boolean) =>
    draw({
      nodes: [node('A', [100, 300]), node('B', [120, 340]), joined ? via([300, 300]) : unseen([300, 300])],
      links: [
        { from: [120, 300], to: [294, 300], entersVia: joined },
        { from: [306, 300], to: [140, 330], leavesVia: joined },
      ],
      a: [pill('in', [230, 309]), pill('out', [272.8, 306])],
      z: [pill('back', [173.2, 324])],
    });

  test('on the left and the right of a VIA point, 12 px apart: one link, and a label on its other piece has no problem', () => {
    const svg = folded(true);
    const [first, second] = linkInks(svg);
    const [end, start] = [first.path[first.path.length - 1], second.path[0]];
    expect(Math.hypot(end.x - start.x, end.y - start.y)).toBe(12);
    expect(chains(svg)).toEqual([0, 0]);
    expect(labelProblems(svg).map((p) => p.key)).toEqual([]);
  });

  test('the same two lines as two links that are not joined: each label is on the line of the other link', () => {
    const svg = folded(false);
    expect(chains(svg)).toEqual([0, 1]);
    expect(linksOn(svg, 'in')).toEqual(['link "B–B" × value "in"']);
    expect(linksOn(svg, 'out')).toEqual(['link "A–B" × value "out"']);
  });

  test('a VIA point with a label: its pieces end at the sides of its box, and are one link', () => {
    const svg = draw({
      nodes: [node('A', [100, 300]), node('B', [500, 300]), via([300, 300], 'C0')],
      links: [
        { from: [120, 300], to: [285, 300], entersVia: true },
        { from: [315, 300], to: [480, 300], leavesVia: true },
      ],
      a: [],
    });
    expect(chains(svg)).toEqual([0, 0]);
  });

  test('two VIA points close together: each link is joined at its own', () => {
    // The second has no label: its centre is nearer the end of the first
    // link's piece (10 px) than the centre of that piece's own VIA point is
    // (15 px), whose box the piece ends on.
    const svg = draw({
      nodes: [via([300, 300], 'C0'), via([275, 300])],
      links: [
        { from: [120, 300], to: [285, 300], entersVia: true },
        { from: [315, 300], to: [480, 300], leavesVia: true },
        { from: [275, 100], to: [275, 294], entersVia: true },
        { from: [275, 306], to: [275, 500], leavesVia: true },
      ],
      a: [],
    });
    expect(chains(svg)).toEqual([0, 0, 2, 2]);
  });

  test('a VIA point that is not drawn (it has no label set): its pieces are joined at it, not at the next one', () => {
    const svg = draw({
      nodes: [via([300, 300], '', 'none'), via([300, 330])],
      links: [
        { from: [120, 300], to: [294, 300], entersVia: true },
        { from: [306, 300], to: [480, 300], leavesVia: true },
        { from: [120, 330], to: [294, 330], entersVia: true },
        { from: [306, 330], to: [480, 330], leavesVia: true },
      ],
      a: [],
    });
    expect(chains(svg)).toEqual([0, 0, 2, 2]);
  });

  test('links that meet at a node that draws nothing and is no VIA point are two links, as they are to the panel', () => {
    const svg = draw({
      nodes: [node('A', [100, 300]), node('B', [500, 300]), unseen([300, 300])],
      links: [
        { from: [120, 300], to: [300, 300] },
        { from: [300, 300], to: [480, 300] },
      ],
      a: [],
    });
    expect(chains(svg)).toEqual([0, 1]);
  });

  test('the via-chains saved map, as the panel draws it: two links of two pieces each, at different anchors', async () => {
    const svg = await drawSaved('corpus/via-chains');
    const boxes = labelBoxes(svg);
    const inks = linkInks(svg, boxes);
    expect(inks).toHaveLength(4);
    // No link's pieces end at one point: the first link's on the left and the
    // right of its VIA point, the second link's on the top and the right.
    const gap = (k: number) => {
      const [end, start] = [inks[k].path[inks[k].path.length - 1], inks[k + 1].path[0]];
      return Math.hypot(end.x - start.x, end.y - start.y);
    };
    expect(gap(0)).toBeCloseTo(12, 6);
    expect(gap(2)).toBeCloseTo(Math.hypot(6, 4), 6);
    expect(inks.map((l) => l.chain)).toEqual([0, 0, 2, 2]);
    const same = oneLink(inks);
    expect([same(0, 1), same(2, 3), same(0, 2), same(1, 3)]).toEqual([true, true, false, false]);
    // The labels of the A sides are drawn first, one for every piece; then
    // those of the Z sides, one for each piece that ends at a node.
    const values = boxes.map((b, i) => ({ b, i })).filter(({ b }) => b.kind === 'value');
    expect(values.map(({ b }) => b.group)).toEqual([0, 0, 0, 0, 1, 1]);
    const owns = ownLinks(boxes, inks);
    expect(values.map(({ i }) => owns[i])).toEqual([0, 1, 2, 3, 1, 3]);
  });
});

describe("a value label's own link is the one the panel draws it for, and the same-line rule is the panel's (#722)", () => {
  // A level link, and two links drawn on one and the same line, from the
  // middle of one node to the middle of another, that cross it at `degrees`:
  // as n399–n0 crosses the rows of the 400-node generated map. The level
  // link's label sits 15 px beside its line, where the other two pass 2.5 px
  // under its centre: they are nearer it than its own link is.
  const crossed = (degrees: number, apart = 0) => {
    const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
    const on = (d: number, off = 0): XY => [220 + d * c - off * s, 317.5 + d * s + off * c];
    return draw({
      nodes: [node('HA', [80, 300]), node('HB', [520, 300]), node('DA', on(-80)), node('DB', on(360))],
      links: [
        { from: [100, 300], to: [500, 300] },
        { from: on(-80), to: on(360) },
        { from: on(-80, apart), to: on(360, apart) },
      ],
      a: [pill('h', [220, 315]), pill('d', on(70)), pill('d2', on(110, apart))],
      z: [pill('hz', [400, 300]), pill('dz', on(230)), pill('d2z', on(280, apart))],
    });
  };

  test('beside its line and nearer a link that crosses there: it is still the label of its own link', () => {
    const svg = crossed(ALONG_DEGREES + 3.69);
    const boxes = labelBoxes(svg);
    const inks = linkInks(svg, boxes);
    expect(inks.map((l) => l.name)).toEqual(['link "HA–HB"', 'link "DA–DB"', 'link "DA–DB" #2']);
    const owns = ownLinks(boxes, inks);
    const own = (text: string) => owns[boxes.findIndex((b) => b.key === `value "${text}"`)];
    expect(['h', 'd', 'd2', 'hz', 'dz', 'd2z'].map(own)).toEqual([0, 1, 2, 0, 1, 2]);
  });

  test('a line that crosses its own link at more than the panel allows along it is a crossing, not a problem', () => {
    expect(linksOn(crossed(ALONG_DEGREES + 3.69), 'h')).toEqual([]);
  });

  test('a line within what the panel allows along its own link is a problem: each of the two links on it', () => {
    expect(linksOn(crossed(ALONG_DEGREES - 1), 'h')).toEqual([
      'link "DA–DB" #2 × value "h"',
      'link "DA–DB" × value "h"',
    ]);
  });

  test('two links drawn on one and the same line are one link: a label on it is on its own line', () => {
    const svg = crossed(ALONG_DEGREES + 3.69);
    const inks = linkInks(svg);
    // not pieces of a VIA chain: one link for being on one line
    expect(inks.map((l) => l.chain)).toEqual([0, 1, 2]);
    const same = oneLink(inks);
    expect([same(1, 2), same(0, 1), same(0, 2)]).toEqual([true, false, false]);
    expect(['d', 'd2', 'dz', 'd2z'].flatMap((text) => linksOn(svg, text))).toEqual([]);
    expect(labelProblems(svg).map((p) => p.key)).toEqual([]);
  });

  test('a link on a line of its own 3 px beside it is another link: a label of either is on the line of the other', () => {
    const svg = crossed(ALONG_DEGREES + 3.69, 3);
    const same = oneLink(linkInks(svg));
    expect(same(1, 2)).toBe(false);
    expect(linksOn(svg, 'd')).toEqual(['link "DA–DB" #2 × value "d"']);
    expect(linksOn(svg, 'd2')).toEqual(['link "DA–DB" × value "d2"']);
  });

  test('a label moved off its own line onto the line of a link beside it is reported, on that link', () => {
    // Two level links 20 px apart. The label of the first is centred on the
    // line of the second: nearest that one, and clear of its own.
    const svg = draw({
      nodes: [node('PA', [80, 310]), node('PB', [520, 310])],
      links: [
        { from: [100, 300], to: [500, 300] },
        { from: [100, 320], to: [500, 320] },
      ],
      a: [pill('p1', [200, 320]), pill('p2', [260, 320])],
      z: [pill('p1z', [400, 300]), pill('p2z', [400, 320])],
    });
    expect(linksOn(svg, 'p1')).toEqual(['link "PA–PB" #2 × value "p1"']);
    expect(['p2', 'p1z', 'p2z'].flatMap((text) => linksOn(svg, text))).toEqual([]);
  });

  test("a Z side's label is of a link that draws its Z half", () => {
    // The first link is one way. The only Z label is nearer its line (12 px)
    // than the line of the second link (18 px), whose label it is.
    const svg = draw({
      nodes: [node('A', [80, 115]), node('B', [520, 115])],
      links: [
        { from: [100, 100], to: [500, 100], oneWay: true },
        { from: [100, 130], to: [500, 130] },
      ],
      a: [pill('a1', [200, 100]), pill('a2', [200, 130])],
      z: [pill('z2', [400, 112])],
    });
    const boxes = labelBoxes(svg);
    const owns = ownLinks(boxes, linkInks(svg, boxes));
    expect(boxes.filter((b) => b.kind === 'value').map((b) => [b.text, b.group])).toEqual([
      ['a1', 0],
      ['a2', 0],
      ['z2', 1],
    ]);
    expect(boxes.map((b, i) => (b.kind === 'value' ? owns[i] : null)).filter((k) => k !== null)).toEqual([0, 1, 1]);
  });

  test('a link that shows no label is passed over: each label goes to the link it is nearest, in the order drawn', () => {
    const svg = draw({
      nodes: [node('A', [80, 250]), node('B', [520, 250])],
      links: [100, 200, 300, 400].map((y): Link => ({ from: [100, y], to: [500, y], oneWay: true })),
      a: [pill('second', [200, 215]), pill('fourth', [200, 385])],
    });
    const boxes = labelBoxes(svg);
    const owns = ownLinks(boxes, linkInks(svg, boxes));
    expect(boxes.map((b, i) => (b.kind === 'value' ? owns[i] : null)).filter((k) => k !== null)).toEqual([1, 3]);
  });

  test('the 400-node generated map, as the panel draws it: the two n399–n0 links are one line, and their labels are on it', async () => {
    const svg = await drawSaved('corpus/huge-generated-400x600');
    const boxes = labelBoxes(svg);
    const inks = linkInks(svg, boxes);
    const pair = inks.map((l, k) => ({ l, k })).filter(({ l }) => l.name.startsWith('link "n399–n0"'));
    expect(pair.map(({ l }) => l.name)).toEqual(['link "n399–n0"', 'link "n399–n0" #2']);
    expect(pair[0].l.chain).not.toBe(pair[1].l.chain);
    expect(oneLink(inks)(pair[0].k, pair[1].k)).toBe(true);
    // Every link of this map shows both its labels: each label is of the link in its place.
    const owns = ownLinks(boxes, inks);
    const values = boxes.map((b, i) => ({ b, i })).filter(({ b }) => b.kind === 'value');
    expect(values).toHaveLength(2 * inks.length);
    expect(values.every(({ i }, n) => owns[i] === n % inks.length)).toBe(true);
    // The pair's four labels are on their own line: none is reported on the line of the other of the two.
    const theirs = values.filter(({ i }) => pair.some(({ k }) => k === owns[i])).map(({ b }) => b.key);
    expect(theirs).toHaveLength(4);
    const reported = labelProblems(svg)
      .map((p) => p.key)
      .filter((key) => key.startsWith('link "n399–n0"') && theirs.some((label) => key.endsWith(` × ${label}`)));
    expect(reported).toEqual([]);
  });
});
