// Zones (#530): labelled boxes around groups of nodes, drawn by the panel.
//
// A fit zone wraps its member nodes' boxes plus padding and follows them when
// they move, a fixed zone is drawn at its area, and both draw under the links
// and nodes in saved order. With status roll-up on, a zone turns to its down
// color and shows a ✕ when a member node is down or a link with both ends in
// it is down. A zone with a dashboard link opens it from the mouse and the
// keyboard. Maps without zones are unchanged: the render control
// (WeathermapPanel.renderControl.test.tsx) pins them, and the control cases
// below check the empty forms of the option.
import React from 'react';
import {
  colorManipulator,
  createTheme,
  dateTime,
  FieldType,
  getTimeZone,
  LoadingState,
  PanelProps,
  StandardEditorProps,
  toDataFrame,
} from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { ExportForm } from './forms/ExportForm';
import { ZonesForm } from './forms/ZonesForm';
import { Anchor, Node as WmNode, SimpleOptions, Weathermap, Zone } from './types';
import { getData, theme } from './testData';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';
import { layoutZones, ZONE_LABEL_INSET } from './zones';

// The real layoutZones, watched: which nodes each layout pass drew from.
jest.mock('./zones', () => {
  const actual = jest.requireActual('./zones');
  return { ...actual, layoutZones: jest.fn(actual.layoutZones) };
});
const layoutZonesMock = layoutZones as jest.Mock;

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'traffic', type: FieldType.number, values: [10, 20] },
      { name: 'status-up', type: FieldType.number, values: [1, 1] },
      { name: 'status-down', type: FieldType.number, values: [1, 0] },
    ],
  }),
];

const link = (a: WmNode, z: WmNode, id: string) => {
  const l = generateBasicLink([a, z]);
  l.id = id;
  a.anchors[Anchor.Right].numLinks++;
  z.anchors[Anchor.Left].numLinks++;
  return l;
};

// Core - Edge - Site - Remote, each linked to the next. The zones under test
// group some of them; Remote stays outside every zone, so Site - Remote is
// the link that leaves a zone.
const zonesMap = (zones?: Zone[], mutate?: (wm: Weathermap, n: Record<string, WmNode>) => void): Weathermap => {
  const wm = getData(theme);
  const [core, edge] = wm.nodes;
  Object.assign(core, { id: 'core', label: 'Core' });
  Object.assign(edge, { id: 'edge', label: 'Edge' });
  const site = { ...generateBasicNode('Site', [300, 450], theme), id: 'site' };
  const remote = { ...generateBasicNode('Remote', [550, 450], theme), id: 'remote' };
  wm.nodes.push(site, remote);
  wm.links[0].id = 'core-edge';
  wm.links.push(link(edge, site, 'edge-site'), link(site, remote, 'site-remote'));
  if (zones) {
    wm.zones = zones;
  }
  mutate?.(wm, { core, edge, site, remote });
  return handleVersionedStateUpdates(wm, theme);
};

const panelProps = (wm: Weathermap, extra: Partial<PanelProps<SimpleOptions>> = {}) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: series(), timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
    ...extra,
  }) as unknown as PanelProps<SimpleOptions>;

type Rect = { x: number; y: number; width: number; height: number };
const num = (el: Element, attr: string) => Number(el.getAttribute(attr));
const rectOf = (el: Element): Rect => ({
  x: num(el, 'x'),
  y: num(el, 'y'),
  width: num(el, 'width'),
  height: num(el, 'height'),
});

// The legends are HTML over the map, and their boxes on screen come back in
// map units from where the map is on screen: the svg's box, how it fits the
// map's viewBox, and the shift of the group the map is drawn in. This lays
// the svg out so that screen pixels are map units: drawn at the scale that
// undoes the fit, the map's corner at the page's. `onRead` counts the reads.
const screenIsMap = (onRead?: () => void) =>
  jest.spyOn(SVGElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: SVGElement) {
    const box = (left: number, top: number, width: number, height: number) =>
      ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
    if (!this.matches('svg[id^="nw-"]')) {
      return box(0, 0, 0, 0);
    }
    onRead?.();
    const [w, h] = [num(this, 'width'), num(this, 'height')];
    const [, , vw, vh] = (this.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
    const fit = Math.min(w / vw, h / vh);
    return box(-(w - vw * fit) / 2 / fit, -(h - vh * fit) / 2 / fit, w / fit, h / fit);
  });

const zones = () => screen.queryAllByTestId('zone');
const zoneEl = (id: string) => document.querySelector(`[data-testid="zone"][data-zone-id="${id}"]`);
const zoneRect = (id: string): Rect => rectOf(zoneEl(id)!.querySelector('rect')!);
const labelEl = (id: string) => document.querySelector(`[data-zone-label-id="${id}"]`);
const zoneStroke = (id: string) => zoneEl(id)!.querySelector('rect')!.getAttribute('stroke');

// A node's drawn box in map coordinates: its rectangle, moved to where its
// group is translated.
const nodeGroup = (label: string) => screen.getByText(label, { selector: 'text' }).closest('g')!;
const nodeBox = (label: string): Rect => {
  const g = nodeGroup(label);
  const [, x, y] = /translate\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/.exec(g.getAttribute('transform')!)!.map(Number);
  const r = rectOf(g.querySelector('rect')!);
  return { ...r, x: r.x + x, y: r.y + y };
};
const union = (boxes: Rect[]) => {
  const x1 = Math.min(...boxes.map((b) => b.x));
  const y1 = Math.min(...boxes.map((b) => b.y));
  const x2 = Math.max(...boxes.map((b) => b.x + b.width));
  const y2 = Math.max(...boxes.map((b) => b.y + b.height));
  return { x1, y1, x2, y2 };
};
// The room a label takes on its edge of a zone: the 12 px zone font (one step
// up from the 10 px node font) with its inset above and below. On that edge
// the padding is at least this.
const FONT = 12;
const LABEL_LINE = ZONE_LABEL_INSET + FONT + ZONE_LABEL_INSET;

let getSearchSpy: jest.SpyInstance | undefined;
let openSpy: jest.SpyInstance;
beforeEach(() => {
  openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
});
afterEach(() => {
  openSpy.mockRestore();
  getSearchSpy?.mockRestore();
  getSearchSpy = undefined;
});
const enterEditMode = () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
};

describe('maps without zones are unchanged (control cases: these pass on main too)', () => {
  test('no zones key, an empty list and a list of unusable entries draw the same map', () => {
    const markup = (wm: Weathermap) => {
      const { container, unmount } = render(<WeathermapPanel {...panelProps(wm)} />);
      const html = container.querySelector('svg[id^="nw-"]')!.innerHTML;
      unmount();
      return html;
    };
    const plain = markup(zonesMap());
    expect(markup(zonesMap([]))).toBe(plain);
    // Hand-edited JSON: nothing drawable, nothing drawn, nothing thrown.
    const junk = [null, 7, 'zone', { label: 'no id' }, { id: 'z', nodes: 'core' }] as unknown as Zone[];
    expect(markup(zonesMap(junk))).toBe(plain);
  });

  test('a zones value that is not a list draws nothing and does not throw', () => {
    render(<WeathermapPanel {...panelProps(zonesMap('garbage' as unknown as Zone[]))} />);
    expect(screen.getByText('Core', { selector: 'text' })).toBeInTheDocument();
    expect(screen.queryByTestId('weathermap-zones')).not.toBeInTheDocument();
  });
});

describe('fit zones wrap their nodes', () => {
  test('a fit zone is its nodes plus padding, with room for its label above them', () => {
    render(<WeathermapPanel {...panelProps(zonesMap([{ id: 'campus', label: 'Campus', nodes: ['core', 'edge'] }]))} />);
    const u = union([nodeBox('Core'), nodeBox('Edge')]);
    expect(LABEL_LINE).toBeGreaterThan(24);
    expect(zoneRect('campus')).toEqual({
      x: u.x1 - 24,
      y: u.y1 - LABEL_LINE,
      width: u.x2 - u.x1 + 48,
      height: u.y2 - u.y1 + 24 + LABEL_LINE,
    });
    // The label sits inside the top-left corner, clear of the nodes.
    const label = screen.getByText('Campus');
    expect(num(label, 'x')).toBe(u.x1 - 24 + ZONE_LABEL_INSET);
    expect(num(label, 'y') + FONT / 2 + ZONE_LABEL_INSET).toBeLessThanOrEqual(u.y1);
  });

  test('padding is the zone’s own; a bottom label makes room for itself under the nodes', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([
            { id: 'rack', label: 'Rack', nodes: ['site'], padding: 10, style: { labelPosition: 'bottom-right' } },
          ])
        )}
      />
    );
    const u = union([nodeBox('Site')]);
    const r = zoneRect('rack');
    expect(r.y).toBe(u.y1 - 10);
    expect(r.y + r.height).toBe(u.y2 + LABEL_LINE);
    // Right-aligned in the bottom-right corner.
    const label = screen.getByText('Rack');
    expect(label).toHaveAttribute('text-anchor', 'end');
    expect(num(label, 'x')).toBe(r.x + r.width - ZONE_LABEL_INSET);
    expect(num(label, 'y') - FONT / 2).toBeGreaterThanOrEqual(u.y2 + ZONE_LABEL_INSET);
  });

  test('Remove Node on a member: every layout pass uses the nodes built in that render, and the zone refits', () => {
    enterEditMode();
    const wm = zonesMap([{ id: 'pair', label: 'Pair', nodes: ['core', 'edge', 'site'] }]);
    const { rerender } = render(<WeathermapPanel {...panelProps(wm)} />);
    const before = zoneRect('pair');
    layoutZonesMock.mockClear();
    // What Remove Node saves: the node gone, with its links.
    const next: Weathermap = {
      ...wm,
      nodes: wm.nodes.filter((n) => n.id !== 'core'),
      links: wm.links.filter((l) => l.nodes.every((n) => n.id !== 'core')),
    };
    rerender(<WeathermapPanel {...panelProps(next)} />);
    const passes = layoutZonesMock.mock.calls.map(([ctx]) => ({
      drawn: ctx.nodes.map((n: { id: string }) => n.id),
      saved: ctx.wm.nodes.map((n: WmNode) => n.id),
    }));
    expect(passes.length).toBeGreaterThan(0);
    passes.forEach(({ drawn, saved }) => expect(drawn).toEqual(saved));
    expect(screen.queryByText('Core', { selector: 'text' })).toBeNull();
    const after = zoneRect('pair');
    const u = union([nodeBox('Edge'), nodeBox('Site')]);
    expect(inside({ x: u.x1, y: u.y1, width: u.x2 - u.x1, height: u.y2 - u.y1 }, after)).toBe(true);
    expect(after).not.toEqual(before);
  });

  test('a fit zone follows a node dragged in edit mode, live; a fixed zone stays put', () => {
    enterEditMode();
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([
            { id: 'campus', label: 'Campus', nodes: ['core', 'edge'] },
            { id: 'room', label: 'Room', area: { x: 120, y: 240, width: 360, height: 140 } },
          ])
        )}
      />
    );
    const before = zoneRect('campus');
    const nodeBefore = nodeBox('Core');
    fireEvent.mouseDown(nodeGroup('Core'), { clientX: 0, clientY: 0, button: 0 });
    fireEvent.mouseMove(document, { clientX: -40, clientY: -30 });
    // Mid-drag, before anything is saved: the box has moved with the node.
    const nodeAfter = nodeBox('Core');
    const dx = nodeAfter.x - nodeBefore.x;
    const dy = nodeAfter.y - nodeBefore.y;
    expect(dx).toBeLessThan(0);
    expect(dy).toBeLessThan(0);
    const after = zoneRect('campus');
    expect(after.x).toBe(before.x + dx);
    expect(after.y).toBe(before.y + dy);
    expect(after.x + after.width).toBe(before.x + before.width);
    expect(zoneRect('room')).toEqual({ x: 120, y: 240, width: 360, height: 140 });
    fireEvent.mouseUp(document);
  });

  test('a fit zone encloses its nodes’ icons as well as their boxes', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([{ id: 'z', label: 'Z', nodes: ['core'] }], (_, n) => {
            n.core.nodeIcon = {
              src: 'https://example.com/icon.svg',
              name: 'custom_icon',
              size: { width: 80, height: 40 },
              padding: { vertical: 0, horizontal: 0 },
              drawInside: false,
            };
          })
        )}
      />
    );
    const g = nodeGroup('Core');
    const [, tx, ty] = /translate\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/.exec(g.getAttribute('transform')!)!.map(Number);
    const img = rectOf(g.querySelector('image')!);
    const icon = { ...img, x: img.x + tx, y: img.y + ty };
    const box = nodeBox('Core');
    // The icon is wider than the box and sits above it, so it sets three edges.
    expect(icon.x).toBeLessThan(box.x);
    expect(icon.y).toBeLessThan(box.y);
    const u = union([box, icon]);
    expect(zoneRect('z')).toEqual({
      x: u.x1 - 24,
      y: u.y1 - LABEL_LINE,
      width: u.x2 - u.x1 + 48,
      height: u.y2 - u.y1 + 24 + LABEL_LINE,
    });
  });

  test('with grid snapping on, a dragged node’s zone fits where the node is drawn: on the grid', () => {
    enterEditMode();
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([{ id: 'z', label: 'Z', nodes: ['site'] }], (wm) => {
            wm.settings.panel.grid = { enabled: true, size: 40, guidesEnabled: false };
          })
        )}
      />
    );
    fireEvent.mouseDown(nodeGroup('Site'), { clientX: 0, clientY: 0, button: 0 });
    fireEvent.mouseMove(document, { clientX: 1, clientY: 1 });
    // Held at about (302, 452), drawn snapped to (320, 480).
    expect(nodeGroup('Site').getAttribute('transform')!.replace(/\s+/g, '')).toBe('translate(320,480)');
    const u = union([nodeBox('Site')]);
    expect(zoneRect('z')).toEqual({
      x: u.x1 - 24,
      y: u.y1 - LABEL_LINE,
      width: u.x2 - u.x1 + 48,
      height: u.y2 - u.y1 + 24 + LABEL_LINE,
    });
    fireEvent.mouseUp(document);
  });

  test('unknown node ids are ignored, and a fit zone with no node it can find is not drawn', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([
            { id: 'with-ghost', label: 'Edge site', nodes: ['edge', 'no-such-node'] },
            { id: 'ghosts', label: 'Ghosts', nodes: ['gone', 'also-gone'] },
            { id: 'empty', label: 'Empty', nodes: [] },
          ])
        )}
      />
    );
    const u = union([nodeBox('Edge')]);
    expect(zoneRect('with-ghost').x).toBe(u.x1 - 24);
    expect(zoneRect('with-ghost').width).toBe(u.x2 - u.x1 + 48);
    expect(zoneEl('ghosts')).toBeNull();
    expect(zoneEl('empty')).toBeNull();
    expect(screen.queryByText('Ghosts')).not.toBeInTheDocument();
  });

  test('a node may be in several zones; zones nest and draw in list order, under the links and nodes', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([
            { id: 'campus', label: 'Campus', nodes: ['core', 'edge', 'site'], padding: 40 },
            { id: 'building', label: 'Building', nodes: ['core', 'edge'], style: { fill: 'rgba(80, 120, 200, 0.15)' } },
          ])
        )}
      />
    );
    expect(zones().map((z) => z.getAttribute('data-zone-id'))).toEqual(['campus', 'building']);
    const outer = zoneRect('campus');
    const inner = zoneRect('building');
    expect(inner.x).toBeGreaterThan(outer.x);
    expect(inner.y).toBeGreaterThan(outer.y);
    expect(inner.x + inner.width).toBeLessThan(outer.x + outer.width);
    expect(inner.y + inner.height).toBeLessThan(outer.y + outer.height);
    expect(zoneEl('building')!.querySelector('rect')).toHaveAttribute('fill', 'rgba(80, 120, 200, 0.15)');
    expect(zoneEl('campus')!.querySelector('rect')).toHaveAttribute('fill', 'none');
    // Painted before the first link and the first node.
    const layer = screen.getByTestId('weathermap-zones');
    const following = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(following(layer, screen.getAllByTestId('link')[0])).toBe(true);
    expect(following(layer, nodeGroup('Core'))).toBe(true);
  });

  test('line styles: dashed by default, dotted and solid on request', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([
            { id: 'a', label: 'A', nodes: ['core'] },
            { id: 'b', label: 'B', nodes: ['edge'], style: { line: 'dotted' } },
            { id: 'c', label: 'C', nodes: ['site'], style: { line: 'solid', color: '#ff8800' } },
          ])
        )}
      />
    );
    const rect = (id: string) => zoneEl(id)!.querySelector('rect')!;
    expect(rect('a')).toHaveAttribute('stroke-dasharray', '8 6');
    expect(rect('b')).toHaveAttribute('stroke-dasharray', '1 5');
    expect(rect('b')).toHaveAttribute('stroke-linecap', 'round');
    expect(rect('c')).not.toHaveAttribute('stroke-dasharray');
    expect(rect('c')).toHaveAttribute('stroke', '#ff8800');
    expect(screen.getByText('C')).toHaveAttribute('fill', '#ff8800');
  });

  test('template variables in the label resolve through the panel', () => {
    const replaceVariables = (s: string) => s.replace('$site', 'Dallas');
    render(
      <WeathermapPanel
        {...panelProps(zonesMap([{ id: 'z', label: 'Site $site', nodes: ['core'] }]), {
          replaceVariables,
        } as Partial<PanelProps<SimpleOptions>>)}
      />
    );
    expect(screen.getByText('Site Dallas')).toBeInTheDocument();
  });
});

// Label boxes as drawn: each label's background chip.
const chips = () =>
  Array.from(document.querySelectorAll('[data-testid="zone-label-chip"]')).map((c) => ({
    id: c.closest('[data-zone-label-id]')!.getAttribute('data-zone-label-id')!,
    ...rectOf(c),
  }));
const meet = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const inside = (a: Rect, b: Rect) =>
  a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;
// Every label stays in its own zone, clear of every other label and node.
const labelsClear = (nodeLabels: string[]) => {
  const all = chips();
  all.forEach((c, i) => {
    expect([c.id, inside(c, zoneRect(c.id))]).toEqual([c.id, true]);
    all.slice(i + 1).forEach((d) => expect([c.id, d.id, meet(c, d)]).toEqual([c.id, d.id, false]));
    nodeLabels.forEach((n) => expect([c.id, n, meet(c, nodeBox(n))]).toEqual([c.id, n, false]));
  });
  return all;
};
const NODES = ['Core', 'Edge', 'Site', 'Remote'];

describe('zone labels never cover each other or a node', () => {
  test('two zones with the same corner: the later label moves to a free corner', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([
            { id: 'west', label: 'Site West', nodes: ['core', 'site'] },
            { id: 'core', label: 'Core ring', nodes: ['core', 'edge'] },
          ])
        )}
      />
    );
    // Both boxes start at Core's top-left corner.
    expect(zoneRect('west').x).toBe(zoneRect('core').x);
    expect(zoneRect('west').y).toBe(zoneRect('core').y);
    const [west, core] = labelsClear(NODES);
    // The first zone keeps the corner it asked for.
    expect(west.x).toBeLessThan(zoneRect('west').x + ZONE_LABEL_INSET);
    expect(core.x + core.width).toBeGreaterThan(zoneRect('core').x + zoneRect('core').width - ZONE_LABEL_INSET);
  });

  test('three nested zones sharing a corner each get their own spot', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([
            { id: 'campus', label: 'Campus', nodes: ['core', 'edge', 'site'] },
            { id: 'building', label: 'Building', nodes: ['core', 'edge'] },
            { id: 'room', label: 'Room', nodes: ['core'] },
          ])
        )}
      />
    );
    expect(labelsClear(NODES)).toHaveLength(3);
  });

  test('with every corner taken, a label is stacked a line further out, and its zone grows to keep it', () => {
    render(
      <WeathermapPanel
        {...panelProps(zonesMap(['A', 'B', 'C', 'D', 'E', 'F'].map((l) => ({ id: l, label: l, nodes: ['core'] }))))}
      />
    );
    expect(labelsClear(NODES)).toHaveLength(6);
    // The first four take the four corners; the fifth and sixth grow outward.
    expect(zoneRect('E').height).toBeGreaterThan(zoneRect('A').height);
  });

  test('Fixed Area keeps the box as drawn, a stacked label’s extra room included', async () => {
    enterEditMode();
    const wm = zonesMap(['A', 'B', 'C', 'D', 'E', 'F'].map((l) => ({ id: l, label: l, nodes: ['core'] })));
    render(<WeathermapPanel {...panelProps(wm)} />);
    const drawn = zoneRect('E');
    // Stacked: taller than the first zone, whose label took its own corner.
    expect(drawn.height).toBeGreaterThan(zoneRect('A').height);

    const onChange = jest.fn();
    render(
      <ZonesForm
        {...({ value: wm, onChange, context: { data: [] }, item: { settings: {} } } as unknown as StandardEditorProps<
          Weathermap,
          { placeholder: string }
        >)}
      />
    );
    fireEvent.keyDown(document.getElementById('nwm-zone-picker')!, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'E' }));
    fireEvent.click(screen.getByLabelText('Fixed area'));
    const saved: Weathermap = onChange.mock.calls[onChange.mock.calls.length - 1][0];
    expect(saved.zones!.find((z) => z.id === 'E')!.area).toEqual({
      x: Math.round(drawn.x),
      y: Math.round(drawn.y),
      width: Math.round(drawn.width),
      height: Math.round(drawn.height),
    });
  });

  // A fixed zone doesn't grow, so a stacked label moves inward, and only as
  // far as its area has room. Here every corner is taken by the third label
  // and a line inward is past the far edge, so it goes in the free gap on its
  // row, between the first two.
  test.each(['top-left', 'bottom-left'] as const)(
    'a stacked label never leaves its fixed area (labels at %s)',
    (labelPosition) => {
      const area = { x: 20, y: 20, width: 100, height: 30 };
      render(
        <WeathermapPanel
          {...panelProps(zonesMap(['A', 'B', 'C'].map((l) => ({ id: l, label: l, area, style: { labelPosition } }))))}
        />
      );
      expect(labelsClear(NODES)).toHaveLength(3);
    }
  );

  // Three labels in a strip one line high: the first two take its corners,
  // and the third never lands on either. jsdom measures 1.05 px a character,
  // and a chip is its text plus 4 px each side, so a strip this wide leaves
  // 5.9 px of text between Rack A and Rack B: room for "Rack…" (5.25 px).
  const crowded = (width: number) =>
    zonesMap(
      ['Rack A', 'Rack B', 'Rack C'].map((label, i) => ({
        id: `r${i}`,
        label,
        area: { x: 20, y: 20, width, height: 30 },
      }))
    );

  test('in a crowded fixed area, a label is cut short into the free gap on its row, never over an earlier one', () => {
    render(<WeathermapPanel {...panelProps(crowded(54.5))} />);
    expect(labelsClear(NODES)).toHaveLength(3);
    const [a, b, c] = chips();
    // Rack A and Rack B keep their corners; Rack C is between them.
    expect(a.x).toBeLessThan(b.x);
    expect(c.x).toBeGreaterThan(a.x + a.width);
    expect(c.x + c.width).toBeLessThan(b.x);
    const text = labelEl('r2')!.querySelector('text')!;
    expect(text.lastChild!.textContent).toBe('Rack…');
    // The full name stays: the title shown on hover, and the screen-reader name.
    expect(text.querySelector('title')).toHaveTextContent('Rack C');
    expect(screen.getByRole('img', { name: 'Zone Rack C' })).toBeInTheDocument();
  });

  test('with no room in the gap for two letters and the ellipsis, the label is not drawn; the outline and its name stay', () => {
    render(<WeathermapPanel {...panelProps(crowded(50))} />);
    expect(labelsClear(NODES).map((c) => c.id)).toEqual(['r0', 'r1']);
    expect(labelEl('r2')).toBeNull();
    expect(zoneRect('r2')).toEqual({ x: 20, y: 20, width: 50, height: 30 });
    expect(zoneEl('r2')!.querySelector('title')).toHaveTextContent('Rack C');
    expect(screen.getByRole('img', { name: 'Zone Rack C' })).toBeInTheDocument();
  });

  // The boundary: jsdom measures 1.05 px a character, so a 51.2 px strip leaves
  // Rack C 2.6 px for text between Rack A and Rack B. That holds one letter
  // and the ellipsis (2.1 px), not two (3.15 px), and one is not enough to read.
  test.each([
    [51.2, 'not drawn', null],
    [52.2, 'cut to two letters', 'Ra…'],
  ])('a %f px strip: the third label is %s', (width, _, shown) => {
    render(<WeathermapPanel {...panelProps(crowded(width))} />);
    const text = labelEl('r2')?.querySelector('text');
    expect(text ? text.lastChild!.textContent : null).toBe(shown);
    expect(labelsClear(NODES)).toHaveLength(shown ? 3 : 2);
  });

  test('a fixed area with room stacks its labels inward, clear of each other', () => {
    const area = { x: 20, y: 20, width: 100, height: 120 };
    render(
      <WeathermapPanel
        {...panelProps(zonesMap(['A', 'B', 'C', 'D', 'E', 'F'].map((l) => ({ id: l, label: l, area }))))}
      />
    );
    expect(labelsClear(NODES)).toHaveLength(6);
  });

  test('on a fixed area too short for its label, the label still moves off a node to another corner', () => {
    // 16 px tall: the label's chip comes out of every corner, a little.
    // Its top-left corner is on Core, centred at (200, 300).
    render(
      <WeathermapPanel
        {...panelProps(zonesMap([{ id: 'strip', label: 'Strip', area: { x: 180, y: 292, width: 300, height: 16 } }]))}
      />
    );
    const [strip] = chips();
    NODES.forEach((n) => expect([n, meet(strip, nodeBox(n))]).toEqual([n, false]));
  });

  test('a fixed zone’s label leaves a corner where a node sits', () => {
    const area = { x: 180, y: 282, width: 300, height: 200 };
    render(<WeathermapPanel {...panelProps(zonesMap([{ id: 'room', label: 'Room', area }]))} />);
    // In its top-left corner (jsdom measures 1 px per character) the label's
    // chip would sit on Core, centred at (200, 300).
    const topLeft = {
      x: area.x + ZONE_LABEL_INSET - 4,
      y: area.y + ZONE_LABEL_INSET - 2,
      width: 4 * 1.05 + 8,
      height: FONT + 4,
    };
    expect(meet(topLeft, nodeBox('Core'))).toBe(true);
    expect(labelsClear(NODES)).toHaveLength(1);
  });

  test('a label that would overlap a node by only a few pixels moves too', () => {
    // The top-left chip would overlap Core's box by 3 px each way.
    render(<WeathermapPanel {...panelProps(zonesMap())} />);
    const core = nodeBox('Core');
    const chip = { width: 4 * 1.05 + 8, height: FONT + 4 };
    const area = {
      x: core.x + 3 - chip.width - (ZONE_LABEL_INSET - 4),
      y: core.y + 3 - chip.height - (ZONE_LABEL_INSET - 2),
      width: 300,
      height: 200,
    };
    cleanup();
    render(<WeathermapPanel {...panelProps(zonesMap([{ id: 'room', label: 'Room', area }]))} />);
    const topLeft = { x: area.x + ZONE_LABEL_INSET - 4, y: area.y + ZONE_LABEL_INSET - 2, ...chip };
    expect(meet(topLeft, core)).toBe(true);
    expect(labelsClear(NODES)).toHaveLength(1);
  });

  // The legends are HTML over the map. Their rendered boxes come back into
  // map coordinates through the screen transform of the zones layer; here an
  // identity transform, so screen pixels are map units.
  describe('labels keep clear of the legends drawn over the map', () => {
    let rectSpy: jest.SpyInstance;
    let svgSpy: jest.SpyInstance;
    beforeEach(() => {
      svgSpy = screenIsMap();
      // The color scale covers the zone's top-left corner, where its label
      // would go: placed from the zone as first drawn, and then kept there,
      // as a legend at a fixed spot on the panel is.
      let legend: DOMRect | null = null;
      rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement
      ) {
        const zone = document.querySelector('[data-zone-id="z"] rect');
        if (this.dataset.testid !== 'color-scale' || !zone) {
          return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } as DOMRect;
        }
        if (!legend) {
          const r = rectOf(zone);
          legend = {
            x: r.x,
            y: r.y,
            left: r.x,
            top: r.y,
            right: r.x + 30,
            bottom: r.y + 20,
            width: 30,
            height: 20,
          } as DOMRect;
        }
        return legend;
      });
    });
    afterEach(() => {
      rectSpy.mockRestore();
      svgSpy.mockRestore();
    });

    test('a label moves off the color scale to a free corner', () => {
      render(<WeathermapPanel {...panelProps(zonesMap([{ id: 'z', label: 'Rack A1', nodes: ['core'] }]))} />);
      const legend = screen.getByTestId('color-scale').getBoundingClientRect();
      const [chip] = chips();
      expect(meet(chip, { x: legend.left, y: legend.top, width: legend.width, height: legend.height })).toBe(false);
      expect(inside(chip, zoneRect('z'))).toBe(true);
      // It moved from the top-left corner, under the legend, to the top-right.
      expect(chip.x).toBeGreaterThan(legend.right);
      expect(chip.y).toBeLessThan(legend.bottom);
    });
  });

  // Under an ancestor that scales the panel on screen, a label keeps clear of
  // a legend where the legend really is, in Firefox too, whose screen CTM
  // leaves out an ancestor's CSS zoom. Here laid out as on screen: the
  // 600 × 400 panel shows the 600 × 600 map at 2/3 px per map unit, 100 px in
  // from each side, and the ancestor scales it all on screen.
  describe('labels keep clear of the legends under a scaled panel', () => {
    const FIT = 2 / 3;
    const MARGIN = 100;
    let rectSpy: jest.SpyInstance;
    let svgSpy: jest.SpyInstance;
    const domRect = (left: number, top: number, width: number, height: number) =>
      ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
    afterEach(() => {
      rectSpy.mockRestore();
      svgSpy.mockRestore();
      delete (window.SVGElement.prototype as unknown as { getScreenCTM?: unknown }).getScreenCTM;
    });

    test.each([
      // Firefox's CTM: the zoom left out.
      ['zoom: 1.1, in Firefox', { x: 1.1, y: 1.1 }, { a: FIT, d: FIT }],
      // A CTM that counts the scale, as every browser's does for a transform.
      ['transform: scale(0.8, 1)', { x: 0.8, y: 1 }, { a: FIT * 0.8, d: FIT }],
    ])('%s: a label moves off the color scale to a free corner', (_label, k, ctm) => {
      Object.defineProperty(window.SVGElement.prototype, 'getScreenCTM', {
        configurable: true,
        value: () => ({ a: ctm.a, b: 0, c: 0, d: ctm.d, e: MARGIN * k.x, f: 0 }),
      });
      svgSpy = jest.spyOn(SVGElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: SVGElement
      ) {
        return this.matches('svg[id^="nw-"]') ? domRect(0, 0, 600 * k.x, 400 * k.y) : domRect(0, 0, 0, 0);
      });
      // The color scale over the zone's top-left corner, where its label
      // would go: 30 × 20 map units there, drawn on screen as the map is.
      let onMap: Rect | null = null;
      rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement
      ) {
        const zone = document.querySelector('[data-zone-id="z"] rect');
        if (this.dataset.testid !== 'color-scale' || !zone) {
          return domRect(0, 0, 0, 0);
        }
        const r = rectOf(zone);
        onMap ??= { x: r.x, y: r.y, width: 30, height: 20 };
        return domRect(
          k.x * (MARGIN + onMap.x * FIT),
          k.y * onMap.y * FIT,
          k.x * onMap.width * FIT,
          k.y * onMap.height * FIT
        );
      });
      render(<WeathermapPanel {...panelProps(zonesMap([{ id: 'z', label: 'Rack A1', nodes: ['core'] }]))} />);
      const [chip] = chips();
      expect(onMap).not.toBeNull();
      expect(meet(chip, onMap!)).toBe(false);
      expect(inside(chip, zoneRect('z'))).toBe(true);
      // It moved from the top-left corner, under the legend, to the top-right.
      expect(chip.x).toBeGreaterThan(onMap!.x + onMap!.width);
      expect(chip.y).toBeLessThan(onMap!.y + onMap!.height);
    });
  });

  // The legends are measured again when one scrolls, and not while the map
  // pans: a pan renders once per move, and the labels hold their places
  // until it ends.
  describe('when the legends are measured', () => {
    let rects: Record<string, DOMRect>;
    let measured: string[];
    let rectSpy: jest.SpyInstance;
    let svgSpy: jest.SpyInstance;
    const domRect = (r: Rect) =>
      ({ ...r, left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height }) as DOMRect;
    const none = domRect({ x: 0, y: 0, width: 0, height: 0 });
    // A legend over the label's chip, with a little to spare.
    const over = (c: Rect) => domRect({ x: c.x - 2, y: c.y - 2, width: c.width + 4, height: c.height + 4 });
    const chip = () => {
      const { id, ...r } = chips()[0];
      return r;
    };
    beforeEach(() => {
      svgSpy = screenIsMap();
      rects = {};
      measured = [];
      rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement
      ) {
        const id = this.dataset.testid ?? '';
        if (rects[id]) {
          measured.push(id);
        }
        return rects[id] ?? none;
      });
    });
    afterEach(() => {
      rectSpy.mockRestore();
      svgSpy.mockRestore();
    });

    test('a stack of legend blocks counts as its column, and is measured again when it scrolls', () => {
      render(<WeathermapPanel {...panelProps(zonesMap([{ id: 'z', label: 'Rack A1', nodes: ['core'] }]))} />);
      const before = chip();
      // A column of legend blocks over the label, as scale profiles draw it.
      // Its block is scrolled away from the label, so only the column covers
      // the label.
      const stack = document.createElement('div');
      stack.dataset.testid = 'color-scale-stack';
      const block = document.createElement('div');
      block.dataset.testid = 'color-scale';
      stack.append(block);
      screen.getByTestId('color-scale').parentElement!.append(stack);
      rects['color-scale-stack'] = over(before);
      act(() => {
        fireEvent.scroll(block);
      });
      const after = chip();
      const column = rects['color-scale-stack'];
      expect(meet(after, column)).toBe(false);
      expect(inside(after, zoneRect('z'))).toBe(true);
      expect(after).not.toEqual(before);
      stack.remove();
    });

    test('while the map pans the labels hold their places, and settle when it ends', () => {
      let commits = 0;
      const { container } = render(
        <React.Profiler id="map" onRender={() => commits++}>
          <WeathermapPanel {...panelProps(zonesMap([{ id: 'z', label: 'Rack A1', nodes: ['core'] }]))} />
        </React.Profiler>
      );
      const svg = container.querySelector('svg[id^="nw-"]') as SVGSVGElement;
      const pan = () => container.querySelectorAll('svg[id^="nw-"] > g')[1].getAttribute('transform');
      const before = chip();
      const panBefore = pan();
      fireEvent.mouseDown(svg, { ctrlKey: true, buttons: 1 });
      // Mid-pan, the color scale comes over the label. The pan is a short
      // one, so the color scale is still over the label once the pan has
      // moved it on screen.
      rects['color-scale'] = over(before);
      measured = [];
      commits = 0;
      const move = new MouseEvent('mousemove', { bubbles: true, ctrlKey: true, buttons: 1 });
      Object.defineProperty(move, 'movementX', { value: 4 });
      Object.defineProperty(move, 'movementY', { value: 2 });
      fireEvent(svg, move);
      expect(pan()).not.toBe(panBefore);
      // One render for the move, with no measuring: the label stays put.
      expect(commits).toBe(1);
      expect(measured).toEqual([]);
      expect(chip()).toEqual(before);
      // Released: measured again, and the label moves off the color scale.
      // On screen the map moved by the pan, so the color scale covers the
      // map that much up and to the left of where it is on the page.
      fireEvent.mouseUp(svg, { ctrlKey: true });
      expect(measured).toContain('color-scale');
      const [, dx, dy] = /translate\(\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*\)/.exec(pan()!)!.map(Number);
      const legend = rects['color-scale'];
      const onMap = { x: legend.x - dx, y: legend.y - dy, width: legend.width, height: legend.height };
      expect(meet(before, onMap)).toBe(true);
      expect(meet(chip(), onMap)).toBe(false);
      expect(inside(chip(), zoneRect('z'))).toBe(true);
    });
  });

  // The legends are measured after every render: a legend can move or change
  // size in a render where nothing the panel could list changed. Here the
  // animation legend, on the panel's bottom-left corner: 250 px wide, 40 px
  // tall, 20 px more with its moving-dots row, and raised above the timeline
  // bar while the bar shows.
  describe('the legends are measured after every render', () => {
    const W = 600;
    const H = 400;
    const BAR = 46;
    let mapReads = 0;
    let rectSpy: jest.SpyInstance;
    let svgSpy: jest.SpyInstance;
    const domRect = (left: number, top: number, width: number, height: number) =>
      ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
    beforeEach(() => {
      mapReads = 0;
      svgSpy = screenIsMap(() => mapReads++);
      rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement
      ) {
        if (this.querySelector(':scope > svg[id^="nw-"]')) {
          return domRect(0, 0, W, H);
        }
        if (this.dataset.testid === 'weathermap-timeline') {
          return domRect(0, H - BAR, W, BAR);
        }
        if (this.dataset.testid === 'animation-legend') {
          const height = 40 + (this.textContent?.includes('moving dots') ? 20 : 0);
          const raised = /\d+px/.test(this.getAttribute('style') ?? '') ? BAR : 0;
          return domRect(0.01 * W, 0.99 * H - raised - height, 250, height);
        }
        return domRect(0, 0, 0, 0);
      });
    });
    afterEach(() => {
      rectSpy.mockRestore();
      svgSpy.mockRestore();
      window.matchMedia = savedMatchMedia;
    });
    const savedMatchMedia = window.matchMedia;
    const setReducedMotion = (on: boolean) => {
      window.matchMedia = ((query: string) => ({
        matches: on && query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
      })) as unknown as typeof window.matchMedia;
    };
    // A zone left of Core with its label at the bottom-left corner, ending
    // `bottom` px down the map.
    const map = (bottom: number, mutate?: (wm: Weathermap) => void) =>
      zonesMap(
        [
          {
            id: 'z',
            label: 'Rack A1',
            area: { x: 20, y: 150, width: 160, height: bottom - 150 },
            style: { labelPosition: 'bottom-left' },
          },
        ],
        (wm) => {
          wm.settings.animation = { enabled: true };
          mutate?.(wm);
        }
      );
    const obstacles = () =>
      layoutZonesMock.mock.calls[layoutZonesMock.mock.calls.length - 1][0].obstacles() as Array<{
        x1: number;
        y1: number;
        x2: number;
        y2: number;
      }>;
    // A box as the labels get it: screen pixels are map units here, to within
    // the float noise of undoing the svg's fit.
    const asMeasured = (b: { x1: number; y1: number; x2: number; y2: number }) => ({
      x1: expect.closeTo(b.x1, 6),
      y1: expect.closeTo(b.y1, 6),
      x2: expect.closeTo(b.x2, 6),
      y2: expect.closeTo(b.y2, 6),
    });
    const legendBox = () => {
      const r = screen.getByTestId('animation-legend').getBoundingClientRect();
      return { x1: r.left, y1: r.top, x2: r.right, y2: r.bottom };
    };
    const asRect = (b: { x1: number; y1: number; x2: number; y2: number }): Rect => ({
      x: b.x1,
      y: b.y1,
      width: b.x2 - b.x1,
      height: b.y2 - b.y1,
    });

    // Measuring after every render costs nothing it need not: no render when
    // the boxes are the same, and no read of the page while no zone has a
    // label to keep clear.
    const commitCounter = () => {
      let commits = 0;
      const onRender = () => commits++;
      return { onRender, count: () => commits, reset: () => (commits = 0) };
    };
    const hoverTenTimes = () => {
      const link = screen.getAllByTestId('link')[0].firstChild!;
      for (let i = 0; i < 10; i++) {
        fireEvent.mouseMove(link, { clientX: 100 + i, clientY: 150 });
      }
    };

    test('with a labelled zone, 10 hover moves render the panel 10 times, measuring the legends each time', () => {
      const commits = commitCounter();
      render(
        <React.Profiler id="map" onRender={commits.onRender}>
          <WeathermapPanel {...panelProps(map(330), { width: W, height: H })} />
        </React.Profiler>
      );
      expect(obstacles()).toContainEqual(asMeasured(legendBox()));
      commits.reset();
      mapReads = 0;
      hoverTenTimes();
      expect(commits.count()).toBe(10);
      expect(mapReads).toBe(10);
    });

    test.each([
      ['a map without zones', () => map(330, (wm) => delete wm.zones)],
      ['zones without labels', () => map(330, (wm) => (wm.zones![0].label = ''))],
    ])('%s: the legends are never read, on the first draw or on 10 hover moves', (_, wm) => {
      render(<WeathermapPanel {...panelProps(wm(), { width: W, height: H })} />);
      expect(screen.getByTestId('animation-legend')).toBeInTheDocument();
      hoverTenTimes();
      expect(mapReads).toBe(0);
    });

    // A browser can read a box a hundredth of a pixel differently from one
    // read to the next. Across a rounding boundary (6.495, then 6.505) a
    // rounded compare saw a new box on every read, stored it and rendered
    // again, until React gave up ("Maximum update depth exceeded"). Within a
    // pixel of the box held is the same box. The control stays inside one
    // pixel, which a rounded compare got right too.
    test.each([
      ['across a rounding boundary (6.495, then 6.505)', 6.495],
      ['inside one pixel (6.30, then 6.31)', 6.3],
    ])('a legend whose box jitters %s settles: 2 commits to draw, 1 per hover move', (_, base) => {
      let reads = 0;
      rectSpy.mockImplementation(function (this: HTMLElement) {
        if (this.querySelector(':scope > svg[id^="nw-"]')) {
          return domRect(0, 0, W, H);
        }
        if (this.dataset.testid === 'animation-legend') {
          reads++;
          return domRect(base + (reads % 2) * 0.01, 300, 250, 40);
        }
        return domRect(0, 0, 0, 0);
      });
      const commits = commitCounter();
      render(
        <React.Profiler id="map" onRender={commits.onRender}>
          <WeathermapPanel {...panelProps(map(330), { width: W, height: H })} />
        </React.Profiler>
      );
      // The first draw, then once more for the boxes measured after it.
      expect(commits.count()).toBe(2);
      // The labels keep clear of the legend, wherever in its pixel it read.
      expect(obstacles().some((o) => Math.abs(o.x1 - base) < 1 && o.y1 === 300 && o.y2 === 340)).toBe(true);
      commits.reset();
      reads = 0;
      hoverTenTimes();
      expect(commits.count()).toBe(10);
      // Read twice a render: for the zone labels, and by the legend
      // placement, which keeps it clear of the map's content (#557).
      expect(reads).toBe(20);
    });

    test('the timeline bar appears with a new time range, and the animation legend rises above it', () => {
      const wm = map(330, (m) => {
        m.settings.link.timeline = { ...m.settings.link.timeline, enabled: true };
      });
      // A range that ends where it starts: no bar.
      const empty = { from: dateTime(1000), to: dateTime(1000), raw: { from: 'now', to: 'now' } };
      const { rerender } = render(<WeathermapPanel {...panelProps(wm, { width: W, height: H, timeRange: empty })} />);
      expect(screen.queryByTestId('weathermap-timeline')).toBeNull();
      const low = legendBox();
      expect(obstacles()).toContainEqual(asMeasured(low));
      const before = chips()[0];
      expect(meet(before, asRect(low))).toBe(false);
      // The dashboard's range changes: the bar shows, and the legend rises
      // above it, over the label.
      rerender(<WeathermapPanel {...panelProps(wm, { width: W, height: H, timeRange })} />);
      expect(screen.getByTestId('weathermap-timeline')).toBeInTheDocument();
      const raised = legendBox();
      expect(raised.y1).toBe(low.y1 - BAR);
      expect(meet(before, asRect(raised))).toBe(true);
      expect(obstacles()).toContainEqual(asMeasured(raised));
      expect(obstacles()).not.toContainEqual(asMeasured(low));
      const [chip] = chips();
      expect(meet(chip, asRect(raised))).toBe(false);
      expect(inside(chip, zoneRect('z'))).toBe(true);
    });

    test('reduced motion turned off: the animation legend gains its moving-dots row', () => {
      setReducedMotion(true);
      const wm = map(355);
      const { rerender } = render(<WeathermapPanel {...panelProps(wm, { width: W, height: H })} />);
      expect(screen.getByTestId('animation-legend')).not.toHaveTextContent('moving dots');
      const short = legendBox();
      expect(obstacles()).toContainEqual(asMeasured(short));
      const before = chips()[0];
      expect(meet(before, asRect(short))).toBe(false);
      // The viewer turns reduced motion off; the next refresh draws the dots,
      // and the legend explains them: a row taller, over the label.
      setReducedMotion(false);
      rerender(
        <WeathermapPanel
          {...panelProps(wm, { width: W, height: H })}
          data={{ ...panelProps(wm).data, series: series() }}
        />
      );
      expect(screen.getByTestId('animation-legend')).toHaveTextContent('moving dots');
      const tall = legendBox();
      expect(meet(before, asRect(tall))).toBe(true);
      expect(obstacles()).toContainEqual(asMeasured(tall));
      expect(obstacles()).not.toContainEqual(asMeasured(short));
      const [chip] = chips();
      expect(meet(chip, asRect(tall))).toBe(false);
      expect(inside(chip, zoneRect('z'))).toBe(true);
    });
  });

  // A color scale saved where it doesn't fit is moved into the panel (#620)
  // after it is first laid out, in a render of its own. The labels must keep
  // clear of it where it shows, not where it was saved.
  describe('a color scale moved into the panel (#620)', () => {
    const W = 600;
    const H = 400;
    // The color scale's size; it is saved at 92 % / 92 % of the panel, so it
    // runs off its bottom-right corner and is moved up and left.
    let legendSize = { width: 200, height: 150 };
    let rectSpy: jest.SpyInstance;
    let svgSpy: jest.SpyInstance;
    const domRect = (left: number, top: number, width: number, height: number) =>
      ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
    beforeEach(() => {
      legendSize = { width: 200, height: 150 };
      svgSpy = screenIsMap();
      // The panel at the page's top-left corner, so panel pixels are screen
      // pixels and, through the identity transform, map units. The color
      // scale is at its moved spot once it has one, else where it was saved.
      rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement
      ) {
        if (this.querySelector(':scope > svg[id^="nw-"]')) {
          return domRect(0, 0, W, H);
        }
        if (this.dataset.testid === 'color-scale') {
          const left = this.style.left ? parseFloat(this.style.left) : 0.92 * W;
          const top = this.style.top ? parseFloat(this.style.top) : 0.92 * H;
          return domRect(left, top, legendSize.width, legendSize.height);
        }
        return domRect(0, 0, 0, 0);
      });
    });
    afterEach(() => {
      rectSpy.mockRestore();
      svgSpy.mockRestore();
    });
    // A zone right of Edge, its label at the bottom-left corner: under the
    // color scale moved to the panel's corner, never under where it was saved.
    const map = () =>
      zonesMap(
        [
          {
            id: 'z',
            label: 'Rack A1',
            area: { x: 450, y: 60, width: 140, height: 230 },
            style: { labelPosition: 'bottom-left' },
          },
        ],
        (wm) => {
          wm.settings.scale.position = { x: 92, y: 92 };
        }
      );
    const props = (wm: Weathermap) => panelProps(wm, { width: W, height: H });
    const box = (r: DOMRect) => ({ x1: r.left, y1: r.top, x2: r.right, y2: r.bottom });
    const asRect = (r: DOMRect): Rect => ({ x: r.left, y: r.top, width: r.width, height: r.height });
    // The boxes the last layout pass kept the labels clear of.
    const obstacles = () =>
      layoutZonesMock.mock.calls[layoutZonesMock.mock.calls.length - 1][0].obstacles() as Array<{
        x1: number;
        y1: number;
        x2: number;
        y2: number;
      }>;

    test('on the first draw, the labels keep clear of the color scale where it was moved, not where it was saved', () => {
      render(<WeathermapPanel {...props(map())} />);
      const legend = screen.getByTestId('color-scale');
      // Moved, so the panel shows it at its right edge: into the corner, at
      // y 250, and from there up off the Remote node, which is under that
      // corner (its box from y 294), to end the gap above it (#557).
      expect(legend.style.left).toBe('400px');
      expect(legend.style.top).toBe('140px');
      const shown = legend.getBoundingClientRect();
      expect(obstacles()).toContainEqual(box(shown));
      // Not where it was saved, off the panel's corner.
      expect(obstacles()).not.toContainEqual({ x1: 552, y1: 368, x2: 752, y2: 518 });
      const [chip] = chips();
      expect(meet(chip, asRect(shown))).toBe(false);
      expect(inside(chip, zoneRect('z'))).toBe(true);
    });

    // Measured again with nothing moved, the boxes are the ones held: no
    // render for them.
    test('a resize that leaves the legend where it was renders the panel once', () => {
      let commits = 0;
      const wm = map();
      // Designed no wider than the panel is resized to, so the legend stays
      // the full one rather than turning compact (#545).
      wm.settings.panel.panelSize = { ...wm.settings.panel.panelSize, width: W - 1 };
      const tree = (width: number) => (
        <React.Profiler id="map" onRender={() => commits++}>
          <WeathermapPanel {...props(wm)} width={width} />
        </React.Profiler>
      );
      const { rerender } = render(tree(W));
      // Where it is moved to: the right edge, above the Remote node (#557).
      expect(obstacles()).toContainEqual({ x1: 400, y1: 140, x2: 600, y2: 290 });
      commits = 0;
      rerender(tree(W - 1));
      expect(commits).toBe(1);
      expect(obstacles()).toContainEqual({ x1: 400, y1: 140, x2: 600, y2: 290 });
    });

    test('a color scale that grows and is moved again, with nothing else changed, is measured again', () => {
      legendSize = { width: 130, height: 60 };
      const wm = map();
      const { rerender } = render(<WeathermapPanel {...props(wm)} />);
      const before = chips()[0];
      // At first the label sits at its own corner, clear of the color scale.
      expect(meet(before, asRect(screen.getByTestId('color-scale').getBoundingClientRect()))).toBe(false);
      expect(before.y).toBeGreaterThan(200);
      expect(obstacles()).toContainEqual({ x1: 470, y1: 340, x2: 600, y2: 400 });
      // New data, the same map: the color scale grows (its content, or a
      // font that loaded), so it is moved further up and left.
      legendSize = { width: 200, height: 150 };
      rerender(<WeathermapPanel {...props(wm)} data={{ ...props(wm).data, series: series() }} />);
      const legend = screen.getByTestId('color-scale');
      expect(legend.style.left).toBe('400px');
      const shown = legend.getBoundingClientRect();
      // Where it shows now, it covers the label's old place.
      expect(meet(before, asRect(shown))).toBe(true);
      expect(obstacles()).toContainEqual(box(shown));
      expect(obstacles()).not.toContainEqual({ x1: 470, y1: 340, x2: 600, y2: 400 });
      const [chip] = chips();
      expect(meet(chip, asRect(shown))).toBe(false);
      expect(inside(chip, zoneRect('z'))).toBe(true);
    });
  });

  test('a label in a filled zone on a see-through map background sits on the fill over the panel, not over black', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap(
            [
              {
                id: 'campus',
                label: 'Campus',
                nodes: ['core', 'edge', 'site'],
                padding: 60,
                style: { fill: 'rgba(80, 120, 200, 0.5)' },
              },
              { id: 'far', label: 'Far', area: { x: 520, y: 520, width: 60, height: 60 } },
            ],
            (wm) => {
              // What the color picker saves for Transparent.
              wm.settings.panel.backgroundColor = '#00000000';
            }
          )
        )}
      />
    );
    const panel = createTheme().colors.background.primary;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(panel.slice(i, i + 2), 16));
    const half = (top: number, under: number) => Math.round(top * 0.5 + under * 0.5);
    const chipFill = (id: string) =>
      labelEl(id)!.querySelector('[data-testid="zone-label-chip"]')!.getAttribute('fill');
    expect(chipFill('campus')).toBe(`rgb(${half(80, r)}, ${half(120, g)}, ${half(200, b)})`);
    // Outside any fill: the panel itself.
    expect(chipFill('far')).toBe(panel);
  });

  test('a label too long for its zone is cut short with an ellipsis; the full name stays in its title and name', () => {
    const long = 'Campus boundary - Building 7, floors 1-4 (north wing)';
    render(
      <WeathermapPanel
        {...panelProps(zonesMap([{ id: 'campus', label: long, area: { x: 600, y: 100, width: 40, height: 60 } }]))}
      />
    );
    const text = labelEl('campus')!.querySelector('text')!;
    const shown = text.lastChild!.textContent!;
    expect(shown.endsWith('…')).toBe(true);
    expect(shown.length).toBeLessThan(long.length);
    expect(text.querySelector('title')!.textContent).toBe(long);
    expect(inside(chips()[0], zoneRect('campus'))).toBe(true);
    expect(screen.getByRole('img', { name: `Zone ${long}` })).toBeInTheDocument();
  });

  test('a label in a filled zone sits on the fill laid over the background, not a hole in it', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap(
            [
              {
                id: 'campus',
                label: 'Campus',
                nodes: ['core', 'edge', 'site'],
                padding: 60,
                style: { fill: 'rgba(80, 120, 200, 0.5)' },
              },
              { id: 'room', label: 'Room', nodes: ['core'] },
              { id: 'far', label: 'Far', area: { x: 520, y: 520, width: 60, height: 60 } },
            ],
            (wm) => {
              wm.settings.panel.backgroundColor = '#ffffff';
            }
          )
        )}
      />
    );
    const chipFill = (id: string) =>
      labelEl(id)!.querySelector('[data-testid="zone-label-chip"]')!.getAttribute('fill');
    // 80/120/200 at half over white.
    expect(chipFill('campus')).toBe('rgb(168, 188, 228)');
    // An unfilled zone inside the filled one: the same tint behind its label.
    expect(chipFill('room')).toBe('rgb(168, 188, 228)');
    // Outside any fill: the background.
    expect(chipFill('far')).toBe('#ffffff');
  });

  test('labels draw over the links, on a chip of the map’s background, under the nodes, one step up from node labels', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([{ id: 'z', label: 'Campus', nodes: ['core', 'edge'] }], (wm) => {
            wm.settings.panel.backgroundColor = '#111217';
          })
        )}
      />
    );
    const layer = screen.getByTestId('weathermap-zone-labels');
    const following = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(following(screen.getAllByTestId('link')[0], layer)).toBe(true);
    expect(following(layer, nodeGroup('Core'))).toBe(true);
    expect(labelEl('z')!.querySelector('[data-testid="zone-label-chip"]')).toHaveAttribute('fill', '#111217');
    const label = screen.getByText('Campus');
    expect(label).toHaveAttribute('font-size', `${FONT}px`);
    expect(label).toHaveAttribute('font-weight', '500');
  });
});

describe('labels read on dark and light maps', () => {
  test.each([
    ['dark', '#111217'],
    ['light', '#ffffff'],
  ])('the default color contrasts with a %s background', (_, background) => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([{ id: 'z', label: 'Zone', nodes: ['core'] }], (wm) => {
            wm.settings.panel.backgroundColor = background;
          })
        )}
      />
    );
    const color = screen.getByText('Zone').getAttribute('fill')!;
    expect(zoneStroke('z')).toBe(color);
    // Text contrast (4.5:1), which more than covers the outline (3:1).
    expect(colorManipulator.getContrastRatio(color, background)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the Zones layer switch', () => {
  test('hiding zones removes them, and their screen-reader targets, and nothing else', () => {
    const wm = zonesMap([{ id: 'z', label: 'Zone', nodes: ['core'], dashboardLink: 'https://example.com/z' }]);
    const { rerender } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(zones()).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Zone Zone, 1 node' })).toBeInTheDocument();
    const hidden = { ...wm, settings: { ...wm.settings, layers: { zones: false } } };
    rerender(<WeathermapPanel {...panelProps(hidden)} />);
    expect(zones()).toHaveLength(0);
    expect(screen.queryByTestId('weathermap-zone-a11y')).not.toBeInTheDocument();
    expect(screen.getByText('Core', { selector: 'text' })).toBeInTheDocument();
    expect(screen.getAllByTestId('link')).toHaveLength(3);
  });
});

describe('status roll-up', () => {
  const statusZone = (extra: Partial<Zone> = {}): Zone => ({
    id: 'edge-site',
    label: 'Access',
    nodes: ['edge', 'site'],
    showStatus: true,
    statusDownColor: '#e02f44',
    ...extra,
  });
  const isDown = () => ({
    stroke: zoneStroke('edge-site'),
    badge: labelEl('edge-site')!.querySelector('[data-testid="zone-down-badge"]') !== null,
  });

  test('off by default: a down member changes nothing', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([statusZone({ showStatus: undefined })], (_, n) => {
            n.site.statusQuery = 'status-down';
          })
        )}
      />
    );
    expect(isDown()).toEqual({ stroke: screen.getByText('Access').getAttribute('fill'), badge: false });
    expect(screen.getByRole('img', { name: 'Zone Access, 2 nodes' })).toBeInTheDocument();
  });

  test('on and healthy: the zone keeps its color and has no ✕', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([statusZone()], (wm, n) => {
            n.site.statusQuery = 'status-up';
            wm.links.find((l) => l.id === 'edge-site')!.statusQuery = 'status-up';
          })
        )}
      />
    );
    expect(isDown().badge).toBe(false);
    expect(isDown().stroke).not.toBe('#e02f44');
  });

  test('a down member node turns the zone to its down color, with a ✕ by the label and "down" in its name', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([statusZone()], (_, n) => {
            n.site.statusQuery = 'status-down';
          })
        )}
      />
    );
    expect(isDown()).toEqual({ stroke: '#e02f44', badge: true });
    // The ✕ sits after the label, on its line.
    const label = screen.getByText('Access');
    const badge = labelEl('edge-site')!.querySelector('[data-testid="zone-down-badge"] circle')!;
    expect(num(badge, 'cx')).toBeGreaterThan(num(label, 'x'));
    expect(num(badge, 'cy')).toBe(num(label, 'y'));
    expect(screen.getByRole('img', { name: 'Zone Access, 2 nodes, down' })).toBeInTheDocument();
  });

  test('a down link with both ends in the zone turns it down', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([statusZone()], (wm) => {
            wm.links.find((l) => l.id === 'edge-site')!.statusQuery = 'status-down';
          })
        )}
      />
    );
    expect(isDown()).toEqual({ stroke: '#e02f44', badge: true });
  });

  test('a down link that leaves the zone is not the zone’s, nor is a down node outside it', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([statusZone()], (wm, n) => {
            // Site - Remote: one end in the zone. Core - Edge: one end in too.
            wm.links.find((l) => l.id === 'site-remote')!.statusQuery = 'status-down';
            wm.links.find((l) => l.id === 'core-edge')!.statusQuery = 'status-down';
            n.remote.statusQuery = 'status-down';
          })
        )}
      />
    );
    // The links themselves are down: the ✕ badges on them say so.
    expect(screen.getAllByTestId('link-down-marker').length).toBeGreaterThan(0);
    expect(isDown().badge).toBe(false);
    expect(isDown().stroke).not.toBe('#e02f44');
  });
});

// Export SVG of `wm`, drawn in edit mode (the panel must be rendered), as
// the file's text.
const exportSvg = async (wm: Weathermap) => {
  (URL as unknown as { createObjectURL: unknown }).createObjectURL = jest.fn(() => 'blob:mock');
  let exported = '';
  const RealBlob = global.Blob;
  const blobSpy = jest.spyOn(global, 'Blob').mockImplementation((parts?: BlobPart[], opts?: BlobPropertyBag) => {
    exported = ((parts ?? []) as string[]).join('');
    return new RealBlob(parts, opts);
  });
  const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  render(<ExportForm {...({ value: wm, onChange: jest.fn() } as unknown as StandardEditorProps<Weathermap>)} />);
  await act(async () => {
    fireEvent.click(screen.getByText('Export SVG'));
    await new Promise((r) => setTimeout(r, 0));
  });
  blobSpy.mockRestore();
  clickSpy.mockRestore();
  return exported;
};

describe('Export SVG', () => {
  test('the exported file draws the zones, without their screen-reader markup', async () => {
    enterEditMode();
    const wm = zonesMap([
      { id: 'z', label: 'Campus', nodes: ['core', 'edge'], dashboardLink: 'https://example.com/campus' },
    ]);
    render(<WeathermapPanel {...panelProps(wm)} />);
    const exported = await exportSvg(wm);

    // Read back as HTML: jsdom's serializer writes the map's xmlns twice,
    // which an XML parser rejects (browsers write it once).
    const doc = new DOMParser().parseFromString(exported, 'text/html');
    const zone = doc.querySelector('[data-zone-id="z"]')!;
    expect(zone).not.toBeNull();
    expect(rectOf(zone.querySelector('rect')!)).toEqual(zoneRect('z'));
    expect(zone.querySelector('rect')!.getAttribute('stroke-dasharray')).toBe('8 6');
    expect(doc.querySelector('[data-zone-label-id="z"] text')!.textContent).toBe('Campus');
    expect(exported).not.toMatch(/role=|aria-|tabindex|data-wm-a11y/);
  });
});

describe('opening a zone’s dashboard link', () => {
  const linked = () =>
    zonesMap([
      {
        id: 'campus',
        label: 'Campus',
        nodes: ['core', 'edge'],
        dashboardLink: 'https://example.com/campus',
        openInSameTab: true,
      },
      { id: 'rack', label: 'Rack', nodes: ['site'], dashboardLink: 'https://example.com/rack' },
      { id: 'plain', label: 'Plain', nodes: ['remote'] },
    ]);

  // A zone's link opens from its label. Its area is mostly empty map, where a
  // double-click resets the viewer's zoom and pan, and must never navigate.
  const chipOf = (id: string) => labelEl(id)!.querySelector('[data-testid="zone-label-chip"]')!;

  test('a click on the label opens the link at once, the way a node’s opens; a pan that ends on it does not', () => {
    render(<WeathermapPanel {...panelProps(linked())} />);
    expect(labelEl('campus')).toHaveAttribute('cursor', 'pointer');
    fireEvent.mouseDown(chipOf('campus'), { clientX: 10, clientY: 10, detail: 1 });
    fireEvent.mouseUp(chipOf('campus'), { clientX: 11, clientY: 10, detail: 1 });
    fireEvent.click(chipOf('campus'), { clientX: 11, clientY: 10, detail: 1 });
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenLastCalledWith('https://example.com/campus', '_self', 'noopener,noreferrer');
    // The label text takes the click as well as its chip.
    fireEvent.click(screen.getByText('Rack'), { detail: 1 });
    expect(openSpy).toHaveBeenLastCalledWith('https://example.com/rack', '_blank', 'noopener,noreferrer');
    expect(openSpy).toHaveBeenCalledTimes(2);

    fireEvent.mouseDown(chipOf('campus'), { clientX: 10, clientY: 10, detail: 1 });
    fireEvent.click(chipOf('campus'), { clientX: 60, clientY: 40, detail: 1 });
    expect(openSpy).toHaveBeenCalledTimes(2);
    // A zone without a link: its label takes no clicks.
    expect(labelEl('plain')).toHaveAttribute('pointer-events', 'none');
  });

  describe('the zone’s area never opens the link', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());
    const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));
    // One click of a (possibly slow) double-click, as a browser sends it.
    const clickAt = (el: Element, detail: number) => {
      fireEvent.mouseDown(el, { clientX: 10, clientY: 10, detail });
      fireEvent.mouseUp(el, { clientX: 10, clientY: 10, detail });
      fireEvent.click(el, { clientX: 10, clientY: 10, detail });
    };

    test.each([0, 400, 700])('clicks %i ms apart, then a dblclick: nothing opens', (gap) => {
      render(<WeathermapPanel {...panelProps(linked())} />);
      const area = zoneEl('campus')!.querySelector('rect')!;
      expect(area.closest('[pointer-events="none"]')).not.toBeNull();
      clickAt(area, 1);
      wait(gap);
      clickAt(area, 2);
      fireEvent.doubleClick(area, { clientX: 10, clientY: 10, detail: 2 });
      wait(5000);
      expect(openSpy).not.toHaveBeenCalled();
    });

    test('a double-click inside a linked zone resets the view', () => {
      const wm = linked();
      wm.settings.panel.viewZoomPan = true;
      const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
      const svg = container.querySelector('svg[id^="nw-"]')!;
      const saved = svg.getAttribute('viewBox');
      fireEvent.wheel(svg, { deltaY: 100 });
      expect(svg.getAttribute('viewBox')).not.toBe(saved);

      const area = zoneEl('campus')!.querySelector('rect')!;
      clickAt(area, 1);
      wait(700);
      clickAt(area, 2);
      fireEvent.doubleClick(area, { clientX: 10, clientY: 10, detail: 2 });
      wait(5000);

      expect(openSpy).not.toHaveBeenCalled();
      expect(svg.getAttribute('viewBox')).toBe(saved);
    });
  });

  test('the keyboard reaches a linked zone before the nodes, and Enter or Space opens it', () => {
    const { container } = render(<WeathermapPanel {...panelProps(linked())} />);
    const order = Array.from(container.querySelectorAll('[tabindex]'))
      .filter((el) => el.getAttribute('tabindex') !== '-1')
      .map((el) => el.getAttribute('aria-label'));
    expect(order.slice(0, 3)).toEqual(['Zone Campus, 2 nodes', 'Zone Rack, 1 node', 'Core']);
    // Without a link a zone is a named graphic, not a tab stop.
    const plain = screen.getByRole('img', { name: 'Zone Plain, 1 node' });
    expect(plain).not.toHaveAttribute('tabindex');

    const campus = screen.getByRole('link', { name: 'Zone Campus, 2 nodes' });
    expect(fireEvent.keyDown(campus, { key: 'Enter' })).toBe(false);
    expect(openSpy).toHaveBeenLastCalledWith('https://example.com/campus', '_self', 'noopener,noreferrer');
    expect(fireEvent.keyDown(screen.getByRole('link', { name: 'Zone Rack, 1 node' }), { key: ' ' })).toBe(false);
    expect(openSpy).toHaveBeenLastCalledWith('https://example.com/rack', '_blank', 'noopener,noreferrer');
    expect(openSpy).toHaveBeenCalledTimes(2);
    // The targets take no pointer events: the mouse reaches the drawing.
    expect(screen.getByTestId('weathermap-zone-a11y')).toHaveAttribute('pointer-events', 'none');
  });

  test('edit mode: zones take no clicks and have no screen-reader targets', () => {
    enterEditMode();
    render(<WeathermapPanel {...panelProps(linked())} />);
    expect(labelEl('campus')).toHaveAttribute('pointer-events', 'none');
    fireEvent.click(chipOf('campus'));
    expect(openSpy).not.toHaveBeenCalled();
    expect(screen.queryByTestId('weathermap-zone-a11y')).not.toBeInTheDocument();
  });

  test('an unsafe link is not offered as a link', () => {
    render(
      <WeathermapPanel
        {...panelProps(zonesMap([{ id: 'z', label: 'Bad', nodes: ['core'], dashboardLink: 'javascript:alert(1)' }]))}
      />
    );
    expect(screen.getByRole('img', { name: 'Zone Bad, 1 node' })).toBeInTheDocument();
    expect(labelEl('z')).toHaveAttribute('pointer-events', 'none');
  });
});

// Port labels and down links' ✕ badges are drawn on the map like the value
// labels, so a zone's label keeps clear of them too.
describe('zone labels keep clear of port labels and ✕ badges', () => {
  const PORT = 'HundredGigE0/0/9';
  const portOnSite = (wm: Weathermap) => {
    wm.links.find((l) => l.id === 'site-remote')!.sides.A.portLabel = PORT;
  };
  const siteRemoteDown = (wm: Weathermap) => {
    wm.links.find((l) => l.id === 'site-remote')!.statusQuery = 'status-down';
  };
  // A port label's text as the panel lays it out (jsdom measures 1 px a
  // character): centred on its point, 1 em tall, its middle 0.3 em above the
  // baseline. Site - Remote runs straight across, so the label isn't turned.
  const portLabelBox = (text: string): Rect => {
    const el = screen.getByText(text, { selector: 'text' });
    const [, x, y] = /translate\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/
      .exec(el.parentElement!.getAttribute('transform')!)!
      .map(Number);
    const fs = parseFloat(el.getAttribute('font-size')!);
    const middle = y + num(el, 'y') - 0.3 * fs;
    const hw = text.length / 2 + 1;
    return { x: x - hw, y: middle - fs / 2, width: 2 * hw, height: fs };
  };
  // Each ✕ badge's disc, left to right.
  const badgeBoxes = (): Rect[] =>
    screen
      .getAllByTestId('link-down-marker')
      .map((g) => {
        const c = g.querySelector('circle')!;
        const r = num(c, 'r');
        return { x: num(c, 'cx') - r, y: num(c, 'cy') - r, width: 2 * r, height: 2 * r };
      })
      .sort((a, b) => a.x - b.x);
  // Room, a fixed zone whose top-left label (a 12.2 × 16 chip) is centred on
  // the middle of `box`.
  const CHIP = { width: 4 * 1.05 + 8, height: FONT + 4 };
  const roomOn = (box: Rect): Zone => ({
    id: 'room',
    label: 'Room',
    area: {
      x: box.x + box.width / 2 - CHIP.width / 2 - (ZONE_LABEL_INSET - 4),
      y: box.y + box.height / 2 - CHIP.height / 2 - (ZONE_LABEL_INSET - 2),
      width: 80,
      height: 80,
    },
  });
  const topLeftOf = (zone: Zone): Rect => ({
    x: zone.area!.x + ZONE_LABEL_INSET - 4,
    y: zone.area!.y + ZONE_LABEL_INSET - 2,
    ...CHIP,
  });

  test('a label moves off a port label', () => {
    render(<WeathermapPanel {...panelProps(zonesMap(undefined, portOnSite))} />);
    const port = portLabelBox(PORT);
    cleanup();
    const room = roomOn(port);
    render(<WeathermapPanel {...panelProps(zonesMap([room], portOnSite))} />);
    // The zone doesn't move the port label, and its label's first corner is on it.
    expect(portLabelBox(PORT)).toEqual(port);
    expect(meet(topLeftOf(room), port)).toBe(true);
    const [chip] = labelsClear(NODES);
    expect(meet(chip, port)).toBe(false);
  });

  // Turned with its link, a port label counts as its text, in pieces about
  // as long as it is tall, not as one box around it. Site - Remote runs down
  // at about 45° here, so that box has two empty corners: a label in one
  // keeps it.
  test('a label keeps its corner beside a turned port label, clear of its text', () => {
    const LONG = 'HundredGigE0/0/9 uplink to the remote site, on the diagonal run';
    const diagonal = (wm: Weathermap, n: Record<string, WmNode>) => {
      n.remote.position = [550, 700];
      wm.links.find((l) => l.id === 'site-remote')!.sides.A.portLabel = LONG;
    };
    render(<WeathermapPanel {...panelProps(zonesMap(undefined, diagonal))} />);
    // The text's turned box, as the panel lays it out (see portLabelBox).
    const el = screen.getByText(LONG, { selector: 'text' });
    const [, x, y, angle] = /translate\(([-\d.]+),([-\d.]+)\) rotate\(([-\d.]+)\)/
      .exec(el.parentElement!.getAttribute('transform')!)!
      .map(Number);
    const fs = parseFloat(el.getAttribute('font-size')!);
    const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
    const across = num(el, 'y') - 0.3 * fs;
    const center = { x: x - across * sin, y: y + across * cos };
    const [hw, hh] = [LONG.length / 2 + 1, fs / 2];
    const [rx, ry] = [hw * Math.abs(cos) + hh * Math.abs(sin), hw * Math.abs(sin) + hh * Math.abs(cos)];
    cleanup();
    expect([angle > 30, angle < 60]).toEqual([true, true]);
    // A chip in the top-right corner of the box around the text: inside that
    // box, and clear of the text by more than a line.
    const corner: Rect = { x: center.x + rx - CHIP.width, y: center.y - ry, ...CHIP };
    const room: Zone = {
      id: 'room',
      label: 'Room',
      area: { x: corner.x - (ZONE_LABEL_INSET - 4), y: corner.y - (ZONE_LABEL_INSET - 2), width: 80, height: 80 },
    };
    expect(topLeftOf(room)).toEqual(corner);
    expect(meet(corner, { x: center.x - rx, y: center.y - ry, width: 2 * rx, height: 2 * ry })).toBe(true);
    const fromLine = (px: number, py: number) => (py - center.y) * cos - (px - center.x) * sin;
    const nearest = Math.max(
      ...[corner.x, corner.x + corner.width].flatMap((px) =>
        [corner.y, corner.y + corner.height].map((py) => fromLine(px, py))
      )
    );
    expect(nearest).toBeLessThan(-hh - FONT);

    render(<WeathermapPanel {...panelProps(zonesMap([room], diagonal))} />);
    const [chip] = labelsClear(NODES);
    (['x', 'y', 'width', 'height'] as const).forEach((k) =>
      expect([k, chip[k]]).toEqual([k, expect.closeTo(corner[k])])
    );
  });

  test('with the port labels hidden, the label keeps its corner', () => {
    render(<WeathermapPanel {...panelProps(zonesMap(undefined, portOnSite))} />);
    const port = portLabelBox(PORT);
    cleanup();
    const room = roomOn(port);
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([room], (wm) => {
            portOnSite(wm);
            wm.settings.layers = { portLabels: false };
          })
        )}
      />
    );
    expect(screen.queryByText(PORT, { selector: 'text' })).toBeNull();
    const [chip] = labelsClear(NODES);
    const corner = topLeftOf(room);
    (['x', 'y', 'width', 'height'] as const).forEach((k) =>
      expect([k, chip[k]]).toEqual([k, expect.closeTo(corner[k])])
    );
  });

  test('a label moves off a down link’s ✕ badge', () => {
    render(<WeathermapPanel {...panelProps(zonesMap(undefined, siteRemoteDown))} />);
    const badges = badgeBoxes();
    // The middle one, half way along Site - Remote.
    const middle = badges[Math.floor(badges.length / 2)];
    cleanup();
    const room = roomOn(middle);
    render(<WeathermapPanel {...panelProps(zonesMap([room], siteRemoteDown))} />);
    // The zone doesn't move the badges, and its label's first corner is on one.
    expect(badgeBoxes()).toEqual(badges);
    expect(meet(topLeftOf(room), middle)).toBe(true);
    const [chip] = labelsClear(NODES);
    badges.forEach((b) => expect(meet(chip, b)).toBe(false));
  });

  // The editor draws a down link's static badges hidden, for Export SVG to
  // show. Its zone labels keep clear of them all the same, so a label sits
  // where a viewer sees it, in the editor and in the exported file alike.
  test('a label by a ✕ badge sits in the same spot in view mode, in the editor and in Export SVG', async () => {
    render(<WeathermapPanel {...panelProps(zonesMap(undefined, siteRemoteDown))} />);
    const badges = badgeBoxes();
    const middle = badges[Math.floor(badges.length / 2)];
    cleanup();
    const room = roomOn(middle);
    render(<WeathermapPanel {...panelProps(zonesMap([room], siteRemoteDown))} />);
    const [viewed] = labelsClear(NODES);
    // Guard: its first corner is on the badge, so the badge moved it.
    expect(meet(topLeftOf(room), middle)).toBe(true);
    expect(meet(viewed, middle)).toBe(false);
    cleanup();

    enterEditMode();
    const wm = zonesMap([room], siteRemoteDown);
    render(<WeathermapPanel {...panelProps(wm)} />);
    // The editor shows no badge, and draws them hidden where a viewer sees them.
    expect(screen.queryAllByTestId('link-down-marker')).toHaveLength(0);
    const hidden = Array.from(document.querySelectorAll('[data-wm-view-only] circle'))
      .map((c) => [num(c, 'cx'), num(c, 'cy')])
      .sort((a, b) => a[0] - b[0]);
    expect(hidden).toEqual(badges.map((b) => [b.x + b.width / 2, b.y + b.height / 2]));
    expect(chips()).toEqual([viewed]);
    const doc = new DOMParser().parseFromString(await exportSvg(wm), 'text/html');
    expect({ id: 'room', ...rectOf(doc.querySelector('[data-zone-label-id="room"] rect')!) }).toEqual(viewed);
  });
});

// On a narrow panel the legends can take both sides of a zone. Here the color
// scale covers its left corners and every line above and below them, the
// status legend its top-right corner and every line above it, and the
// animation legend only its bottom-right corner. The one clear spot is a line
// below that corner.
describe('a label is stacked at whichever corner has room', () => {
  const LINE_STEP = FONT + 2 * 2 + 2;
  let first: Rect | null;
  let rectSpy: jest.SpyInstance;
  let svgSpy: jest.SpyInstance;
  const legend = (left: number, right: number, top: number, bottom: number) =>
    ({ x: left, y: top, left, top, right, bottom, width: right - left, height: bottom - top }) as DOMRect;
  const asRect = (l: DOMRect): Rect => ({ x: l.left, y: l.top, width: l.width, height: l.height });
  beforeEach(() => {
    first = null;
    svgSpy = screenIsMap();
    // Placed from the zone as first drawn, then kept there, as legends at
    // fixed spots on the panel are.
    rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      const zone = document.querySelector('[data-zone-id="z"] rect');
      const id = this.dataset.testid;
      if (!zone || !['color-scale', 'status-legend', 'animation-legend'].includes(id ?? '')) {
        return legend(0, 0, 0, 0);
      }
      first ??= rectOf(zone);
      const r = first;
      const [x2, y2] = [r.x + r.width, r.y + r.height];
      if (id === 'color-scale') {
        return legend(r.x - 100, r.x + 40, r.y - 1000, y2 + 1000);
      }
      if (id === 'status-legend') {
        return legend(x2 - 40, x2 + 100, r.y - 1000, r.y + 20);
      }
      // The bottom-right label's row, and not the line below it.
      return legend(x2 - 40, x2 + 100, y2 - 24, y2 - 8);
    });
  });
  afterEach(() => {
    rectSpy.mockRestore();
    svgSpy.mockRestore();
  });

  test('a label stacked a line below its bottom-right corner, the only clear spot', () => {
    render(
      <WeathermapPanel
        {...panelProps(
          zonesMap([{ id: 'z', label: 'Rack A1', nodes: ['core', 'edge'] }], (wm) => {
            wm.settings.statusLegend = {
              enabled: true,
              position: { x: 80, y: 1 },
              items: [{ color: '#f00', label: 'Down' }],
            };
            wm.settings.animation = { enabled: true };
          }),
          { width: 390 }
        )}
      />
    );
    const legends = ['color-scale', 'status-legend', 'animation-legend'].map((id) =>
      asRect(screen.getByTestId(id).getBoundingClientRect())
    );
    const [chip] = labelsClear(NODES);
    legends.forEach((l, i) => expect([i, meet(chip, l)]).toEqual([i, false]));
    // It sits in the zone's bottom-right corner, a line below the corner's
    // row. The label line moved from the zone's top to its bottom, a line
    // further out, so the zone is a line taller.
    const z = zoneRect('z');
    expect([z.x, z.width]).toEqual([first!.x, first!.width]);
    expect(z.height).toBeCloseTo(first!.height + LINE_STEP);
    expect(chip.y).toBeGreaterThan(legends[2].y + legends[2].height);
    expect(chip.x + chip.width).toBeCloseTo(z.x + z.width - (ZONE_LABEL_INSET - 4));
    expect(chip.y + chip.height).toBeCloseTo(z.y + z.height - (ZONE_LABEL_INSET - 2));
  });
});
