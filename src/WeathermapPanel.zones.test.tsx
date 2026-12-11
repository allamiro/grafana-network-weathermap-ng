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
    beforeEach(() => {
      Object.defineProperty(window.SVGElement.prototype, 'getScreenCTM', {
        configurable: true,
        value: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      });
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
      delete (window.SVGElement.prototype as unknown as { getScreenCTM?: unknown }).getScreenCTM;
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

  // The legends are measured again when one scrolls, and not while the map
  // pans: a pan renders once per move, and the labels hold their places
  // until it ends.
  describe('when the legends are measured', () => {
    let rects: Record<string, DOMRect>;
    let measured: string[];
    let rectSpy: jest.SpyInstance;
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
      Object.defineProperty(window.SVGElement.prototype, 'getScreenCTM', {
        configurable: true,
        value: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      });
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
      delete (window.SVGElement.prototype as unknown as { getScreenCTM?: unknown }).getScreenCTM;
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
      // Mid-pan, the color scale comes over the label.
      rects['color-scale'] = over(before);
      measured = [];
      commits = 0;
      const move = new MouseEvent('mousemove', { bubbles: true, ctrlKey: true, buttons: 1 });
      Object.defineProperty(move, 'movementX', { value: 40 });
      Object.defineProperty(move, 'movementY', { value: 25 });
      fireEvent(svg, move);
      expect(pan()).not.toBe(panBefore);
      // One render for the move, with no measuring: the label stays put.
      expect(commits).toBe(1);
      expect(measured).toEqual([]);
      expect(chip()).toEqual(before);
      // Released: measured again, and the label moves off the color scale.
      fireEvent.mouseUp(svg, { ctrlKey: true });
      expect(measured).toContain('color-scale');
      expect(meet(chip(), rects['color-scale'])).toBe(false);
      expect(inside(chip(), zoneRect('z'))).toBe(true);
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

describe('Export SVG', () => {
  test('the exported file draws the zones, without their screen-reader markup', async () => {
    enterEditMode();
    const wm = zonesMap([
      { id: 'z', label: 'Campus', nodes: ['core', 'edge'], dashboardLink: 'https://example.com/campus' },
    ]);
    render(<WeathermapPanel {...panelProps(wm)} />);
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
