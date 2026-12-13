// Link types (#268) with Minimum Label Size (#545). The growth pass grows the
// labels first; the type markers are placed after it, clear of the labels as
// drawn, grown ones included. So:
//   (a) a value label the type hides (Management, or the link's own Value
//       Labels = Hidden) is no label to grow: it takes no room from the
//       others and is not drawn;
//   (b) a grown label never covers a marker: the marker keeps clear of it,
//       and goes without when no clear spot is left.
import React from 'react';
import { dateTime, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import * as labelGrowthModule from './labelGrowth';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates, polygonAreaInBox } from './utils';
import { drawnLabels, measureTextLikeABrowser } from './test/labelGeometry';

// Text measured as a browser does, so a grown label is wider, as on screen.
measureTextLikeABrowser();

// growLabels as it is, watched: which labels the panel asks it to grow.
jest.mock('./labelGrowth', () => {
  const actual = jest.requireActual('./labelGrowth');
  return { ...actual, growLabels: jest.fn(actual.growLabels) };
});
const growLabels = labelGrowthModule.growLabels as jest.MockedFunction<typeof labelGrowthModule.growLabels>;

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

// Node A and Node B 800 apart on a 1000 x 600 Viewbox, one link with a value
// and a port label on each side. In a 400 x 240 panel it is drawn at 0.4, so
// a 9 px minimum grows its labels to about 22.5 units, and they have room.
const roomyMap = (...edits: Array<(wm: Weathermap) => void>) => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  (wm.settings.fontSizing as Record<string, unknown>).minOnScreen = 9;
  wm.settings.panel.panelSize = { width: 1000, height: 600 };
  wm.nodes[0].position = [100, 300];
  wm.nodes[1].position = [900, 300];
  wm.links[0].nodes[0].position = [100, 300];
  wm.links[0].nodes[1].position = [900, 300];
  wm.links[0].sides.A.query = 'traffic';
  wm.links[0].sides.Z.query = 'traffic';
  wm.links[0].sides.A.portLabel = 'Gi0/1';
  wm.links[0].sides.Z.portLabel = 'Gi0/2';
  edits.forEach((edit) => edit(wm));
  return wm;
};
const setLink = (fields: Record<string, unknown>) => (wm: Weathermap) =>
  Object.assign(wm.links[0] as unknown as Record<string, unknown>, fields);

const renderPanel = (wm: Weathermap) => {
  const utils = render(<WeathermapPanel {...panelProps(wm, 400, 240)} />);
  return { ...utils, svg: utils.container.querySelector('svg[id^="nw-"]') as SVGSVGElement };
};

// The kinds of label the last growth pass was asked to grow.
const grownKinds = () => {
  const items = growLabels.mock.calls[growLabels.mock.calls.length - 1][0];
  return items.map((it) => it.kind);
};
const count = (kinds: Array<string | undefined>, kind: string) => kinds.filter((k) => k === kind).length;

type Box = { x1: number; y1: number; x2: number; y2: number };
const overlaps = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
const markerBox = (svg: SVGSVGElement): Box | null => {
  const circle = svg.querySelector('[data-testid="link-type-marker"] circle');
  if (!circle) {
    return null;
  }
  const [cx, cy, r] = ['cx', 'cy', 'r'].map((a) => Number(circle.getAttribute(a)));
  return { x1: cx - r, y1: cy - r, x2: cx + r, y2: cy + r };
};
// Every label as drawn (grown or not), as boxes; the link is level, so
// every shape is too.
const labelBoxes = (svg: SVGSVGElement) =>
  drawnLabels(svg).flatMap((l) =>
    l.shapes.map((s) => ({ key: l.key, box: { x1: s.cx - s.hw, y1: s.cy - s.hh, x2: s.cx + s.hw, y2: s.cy + s.hh } }))
  );

beforeEach(() => growLabels.mockClear());

describe('(a) a value label the type hides is not grown (#268, #545)', () => {
  test('a typed link that shows its labels grows both, as an untyped one does', () => {
    const { svg } = renderPanel(roomyMap(setLink({ type: 'fiber' })));
    expect(count(grownKinds(), 'value')).toBe(2);
    expect(svg.querySelectorAll('[data-testid="link-value-label"]')).toHaveLength(2);
  });

  test.each([
    ['the Management type', { type: 'management' }],
    ["the link's own Value Labels = Hidden", { type: 'fiber', valueLabels: false }],
    ['Value Labels = Hidden on a link with no type', { valueLabels: false }],
  ])('%s: no value label to grow, none drawn; the port labels still grow', (_name, fields) => {
    const { svg } = renderPanel(roomyMap(setLink(fields)));
    const kinds = grownKinds();
    expect(count(kinds, 'value')).toBe(0);
    expect(count(kinds, 'port')).toBe(2);
    expect(svg.querySelectorAll('[data-testid="link-value-label"]')).toHaveLength(0);
  });

  test("the link's own Value Labels = Shown wins over Management: both grow", () => {
    renderPanel(roomyMap(setLink({ type: 'management', valueLabels: true })));
    expect(count(grownKinds(), 'value')).toBe(2);
  });
});

describe('(b) a grown label never covers a type marker (#268, #545)', () => {
  // The A value label at 30 % to 44 % of the link: drawn at its own size it
  // is clear of where the marker goes (40 %, or the nearest clear spot), but
  // grown it reaches over that spot.
  test.each([60, 64, 68, 72, 76, 80, 84, 88])(
    'A label at offset %i: the marker is clear of every label as drawn',
    (offset) => {
      const { svg } = renderPanel(
        roomyMap(setLink({ type: 'fiber' }), (wm) => {
          wm.links[0].sides.A.labelOffset = offset;
        })
      );
      // The labels did grow.
      const pill = drawnLabels(svg).find((l) => l.key === 'value:0')!;
      expect(pill.fs).toBeGreaterThan(wm7());
      const marker = markerBox(svg);
      expect(marker).not.toBeNull();
      expect(labelBoxes(svg).filter((l) => overlaps(marker!, l.box))).toEqual([]);
    }
  );

  test('the marker is placed against the grown labels, not where it would sit without growth', () => {
    const without = renderPanel(
      roomyMap(setLink({ type: 'fiber' }), (wm) => {
        delete (wm.settings.fontSizing as Record<string, unknown>).minOnScreen;
        wm.links[0].sides.A.labelOffset = 72;
      })
    );
    const before = markerBox(without.svg)!;
    without.unmount();
    const { svg } = renderPanel(
      roomyMap(setLink({ type: 'fiber' }), (wm) => {
        wm.links[0].sides.A.labelOffset = 72;
      })
    );
    const grownPill = labelBoxes(svg).find((l) => l.key === 'value:0')!.box;
    // Where the marker sat without growth, the grown A label now is ...
    expect(overlaps(before, grownPill)).toBe(true);
    // ... so the marker moved off it.
    expect(overlaps(markerBox(svg)!, grownPill)).toBe(false);
  });
});

// The link font the testData map draws its value labels in, unscaled.
const wm7 = () => handleVersionedStateUpdates(getData(theme), theme).settings.fontSizing.link;

describe('(c) a type change works the growth out again (#268, #545)', () => {
  test('Fiber to Management, then the link back to Shown: the value labels leave and rejoin the growth', () => {
    const fiber = roomyMap(setLink({ type: 'fiber' }));
    const { rerender } = render(<WeathermapPanel {...panelProps(fiber, 400, 240)} />);
    expect(count(grownKinds(), 'value')).toBe(2);
    // The editor hands the panel a new map for every edit.
    const management = structuredClone(fiber);
    management.links[0].type = 'management';
    rerender(<WeathermapPanel {...panelProps(management, 400, 240)} />);
    expect(count(grownKinds(), 'value')).toBe(0);
    const shown = structuredClone(management);
    shown.links[0].valueLabels = true;
    rerender(<WeathermapPanel {...panelProps(shown, 400, 240)} />);
    expect(count(grownKinds(), 'value')).toBe(2);
  });
});

describe('(d) a type marker keeps clear of a one-way arrowhead moved off its grown node (#268, #545, #722)', () => {
  // A Power link, one-way by its type, into a node with a long label: grown,
  // the node would cover the arrowhead at its edge, so the arrowhead moves
  // back along the link. The A label near the Z end and the link short
  // enough that the marker's nearest clear spot is just short of the
  // arrowhead as laid out, which is where the moved arrowhead is drawn. No
  // port labels, which would take that spot first.
  const LABEL = 'Node B, a core switch';
  const map = (gap: number, offset: number, minOnScreen?: number) =>
    roomyMap(setLink({ type: 'power' }), (wm) => {
      (wm.settings.fontSizing as Record<string, unknown>).minOnScreen = minOnScreen;
      wm.nodes[1].label = LABEL;
      wm.nodes[0].position = [300, 300];
      wm.nodes[1].position = [450 + gap, 300];
      wm.links[0].nodes[0].position = [300, 300];
      wm.links[0].nodes[1].position = [450 + gap, 300];
      wm.links[0].sides.A.labelOffset = offset;
      wm.links[0].sides.A.portLabel = '';
      wm.links[0].sides.Z.portLabel = '';
    });
  const geometry = (svg: SVGSVGElement) => {
    const text = Array.from(svg.querySelectorAll('text')).find((t) => t.textContent === LABEL)!;
    const g = text.closest('g')!;
    const m = /translate\(\s*([-0-9.e]+)\s*,?\s*([-0-9.e]+)/.exec(g.getAttribute('transform') ?? '')!;
    const r = g.querySelector(':scope > rect')!;
    const [x, y] = [parseFloat(m[1]) + Number(r.getAttribute('x')), parseFloat(m[2]) + Number(r.getAttribute('y'))];
    const node: Box = {
      x1: x,
      y1: y,
      x2: x + Number(r.getAttribute('width')),
      y2: y + Number(r.getAttribute('height')),
    };
    const v = (svg.querySelector('[data-testid="link"] polygon')?.getAttribute('points') ?? '')
      .trim()
      .split(/\s+/)
      .map(Number);
    const arrow = [0, 2, 4].map((k) => ({ x: v[k], y: v[k + 1] }));
    return { node, arrow };
  };

  test.each([
    [220, 90],
    [220, 92],
    [230, 94],
    [240, 98],
  ])(
    'link %i apart, A label at offset %i: the arrowhead is out from under the node, the marker clear of it',
    (gap, offset) => {
      const off = renderPanel(map(gap, offset));
      const laidOut = geometry(off.svg);
      off.unmount();
      const { svg } = renderPanel(map(gap, offset, 9));
      const drawn = geometry(svg);
      expect(polygonAreaInBox(drawn.arrow, drawn.node)).toBeLessThanOrEqual(
        polygonAreaInBox(laidOut.arrow, laidOut.node) + 1e-6
      );
      // The guard: the arrowhead moved, and the marker found a spot.
      expect(drawn.arrow[0].x).toBeLessThan(laidOut.arrow[0].x - 1);
      const marker = markerBox(svg);
      expect(marker).not.toBeNull();
      expect(polygonAreaInBox(drawn.arrow, marker!)).toBe(0);
    }
  );
});
