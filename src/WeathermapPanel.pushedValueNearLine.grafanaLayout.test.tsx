// A value label pushed off its node keeps reading as its own link's (#722),
// on saved maps laid out as Grafana lays them out in Chrome: in the panel a
// 900, a 1440 and a 1728 px wide browser give them (panelSizeAt), with text
// measured in Helvetica's widths, as Chrome measures the panel's sans-serif.
//
// On drag-arrange the INET → CORE-B value labels, pushed off INET and CORE-B
// by the nodes and each other, sat 63 to 66 px right of their short link at
// 1440 px (#722): the nearest clear spot straight across, beside the node,
// won over a clear spot along the link within a pill's height of its line.
// On global-backbone the FRA → DXB value pushed off DXB has no clear spot
// nearer its line than the one it takes (the other value of its link, DXB's
// flag, and the LON → DXB line are round it): it stays there, a pill's
// height from its line and nearer it than any other.
import React from 'react';
import { act, render } from '@testing-library/react';
import { FieldType, toDataFrame } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMapsAtOwnSizes } from './test/savedMaps';
import { panelSizeAt } from './test/legendBoxes';
import { LabelBox, labelBoxes, LinkInk, linkInks, mapSvg, nearestOnPath, ownLinks, Point } from './test/labelBoxes';

jest.setTimeout(60000);

// Helvetica's widths, a thousandth of an em a character (the rest 556), as
// Chrome measures the panel's text in Grafana: most labels narrower than the
// 0.55 em a character the other tests measure with.
const HELVETICA: Record<string, number> = {};
(
  [
    [191, "'"],
    [222, 'ijl'],
    [278, ' !,./:;[\\]Ift'],
    [333, '()-`r'],
    [500, 'Jcksvxyz'],
    [584, '+<=>~'],
    [611, 'FTZ'],
    [667, '&ABEKPSVXY'],
    [722, 'CDHNRUw'],
    [778, 'GOQ'],
    [833, 'Mm'],
    [889, '%'],
    [944, 'W'],
  ] as Array<[number, string]>
).forEach(([width, chars]) => chars.split('').forEach((c) => (HELVETICA[c] = width)));
const helveticaWidth = (text: string, fs: number) =>
  (text.split('').reduce((sum, c) => sum + (HELVETICA[c] ?? 556), 0) * fs) / 1000;
const originalGetContext = HTMLCanvasElement.prototype.getContext;
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
    const ctx = (originalGetContext as (...a: unknown[]) => unknown).apply(
      this,
      args
    ) as CanvasRenderingContext2D | null;
    if (ctx && args[0] === '2d') {
      ctx.measureText = (text: string) => {
        const fs = parseFloat(ctx.font);
        return { width: helveticaWidth(text, fs), actualBoundingBoxAscent: 0.72 * fs } as TextMetrics;
      };
    }
    return ctx;
  } as typeof HTMLCanvasElement.prototype.getContext;
});
afterAll(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext;
});

type Json = any;

// global-backbone with the values it showed in Grafana when FRA → DXB's was
// pushed (#722), bits/s by query.
const BACKBONE: Record<string, number> = {
  'nyc<->lon tx': 62.2e9,
  'nyc<->lon rx': 33.6e9,
  'nyc<->fra tx': 50.3e9,
  'nyc<->fra rx': 54.4e9,
  'lon<->dxb tx': 100e9,
  'lon<->dxb rx': 41.5e9,
  'fra<->dxb tx': 42e9,
  'fra<->dxb rx': 56.9e9,
};

const drawn = async (name: string, browser: number, values: Record<string, number> = {}) => {
  const panel: Json = savedMapsAtOwnSizes().find((m) => m.name === name)!.panel;
  const { width, height } = panelSizeAt(browser, panel.gridPos, Boolean(panel.title));
  const props: Json = savedMapProps(corpusOptions(panel), width, height);
  props.data.series = props.data.series.map((f: Json) =>
    values[f.name] === undefined
      ? f
      : toDataFrame({
          name: f.name,
          refId: 'A',
          fields: [
            { name: 'Time', type: FieldType.time, values: [1000, 1500, 2000] },
            {
              name: 'Value',
              type: FieldType.number,
              values: [1, 2, 3].map(() => values[f.name]),
              config: { displayNameFromDS: f.name },
            },
          ],
        })
  );
  const { container } = render(<WeathermapPanel {...props} />);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return mapSvg(container)!;
};

// How far a box is from a line drawn `width` wide, edge to edge.
const boxToLine = (corners: Point[], points: Point[], width: number) => {
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [p, q] = [points[i - 1], points[i]];
    const n = Math.max(2, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 0.25));
    for (let s = 0; s <= n; s++) {
      const x = p.x + ((q.x - p.x) * s) / n;
      const y = p.y + ((q.y - p.y) * s) / n;
      best = Math.min(best, Math.hypot(Math.max(x1 - x, 0, x - x2), Math.max(y1 - y, 0, y - y2)));
    }
  }
  return best - width / 2;
};

interface Reading {
  key: string;
  link: string;
  // edge to edge from its own line, in pill heights
  heights: number;
  // centre to its own link's line, and to the nearest other link's
  own: number;
  other: number;
}
// Every value label: how far it is from its own line, and whether another
// link's is nearer.
const readings = (svg: SVGSVGElement): Reading[] => {
  const boxes = labelBoxes(svg);
  const inks = linkInks(svg, boxes);
  const own = ownLinks(boxes, inks);
  return boxes.flatMap((b: LabelBox, i: number) => {
    if (b.kind !== 'value' || own[i] < 0) {
      return [];
    }
    const mine: LinkInk = inks[own[i]];
    const height = Math.hypot(b.corners[3].x - b.corners[0].x, b.corners[3].y - b.corners[0].y);
    const gap = Math.min(...mine.lines.map((l) => boxToLine(b.corners, l.points, l.width)));
    const other = Math.min(
      ...inks.filter((l) => l.chain !== mine.chain).map((l) => nearestOnPath(b.at!, l.path).distance)
    );
    return [
      {
        key: b.key,
        link: mine.name,
        heights: gap / height,
        own: nearestOnPath(b.at!, mine.path).distance,
        other,
      },
    ];
  });
};
const show = (r: Reading) =>
  `${r.key} on ${r.link}: ${r.heights.toFixed(2)} pill heights off its line, centre ${r.own.toFixed(1)} from it, ${r.other.toFixed(1)} from another`;
// About one pill height: measured on the drawn pill and line, a quarter
// more than the clearance step's `near` allows for.
const ABOUT_ONE = 1.25;

describe.each([900, 1440, 1728])('laid out as in Grafana at %i px (#722)', (browser) => {
  test('drag-arrange: the INET → CORE-B value labels are within a pill height of their line, and nearer it than any other', async () => {
    const all = readings(await drawn('corpus/v1.6.8-drag-arrange', browser));
    const inet = all.filter((r) => r.link === 'link "CORE-B–INET"');
    // Guard: both of them, pushed off their homes.
    expect(inet).toHaveLength(2);
    expect(inet.filter((r) => r.heights > ABOUT_ONE || !(r.own < r.other)).map(show)).toEqual([]);
    // And every other value label on the map.
    expect(all.filter((r) => r.heights > ABOUT_ONE || !(r.own < r.other)).map(show)).toEqual([]);
  });

  test('global-backbone: the FRA → DXB value pushed off DXB is within a pill height of its line, and nearer it than any other', async () => {
    const all = readings(await drawn('demo/wm-global-backbone.json', browser, BACKBONE));
    const fraDxb = all.filter((r) => r.link === 'link "FRA–DXB"');
    expect(fraDxb.map((r) => r.key)).toEqual(['value "42.0  Gb/s"', 'value "56.9  Gb/s"']);
    expect(fraDxb.filter((r) => r.heights > ABOUT_ONE || !(r.own < r.other)).map(show)).toEqual([]);
  });
});
