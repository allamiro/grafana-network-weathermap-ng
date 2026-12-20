// Minimum Label Size and the label layout that is kept (#545, #722).
//
// The link labels are cleared first, at their own sizes, exactly as with the
// option off (labelClearance.ts): that layout is kept from render to render,
// and held while a node or a waypoint is dragged. The labels then grow from
// where it left them (labelGrowth.ts), and the growth is kept too. So the
// growth must be worked out again whenever the layout it grew from is
// another one, and must read nothing from a kept layout that the layout is
// not worked out again for.
//
// Each map here is drawn small, so its labels grow, and is taken through
// what keeps a layout: a render with nothing new, a data refresh, a node
// drag and a waypoint drag. What is drawn at the end is what a panel opened
// on the same map draws: every label at the same size, in the same place.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { Anchor, Link, Node, SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';
import { labelBoxes, mapSvg, measureTextLikeABrowser } from './test/labelBoxes';

jest.mock('@grafana/ui', () => ({ ...jest.requireActual('@grafana/ui'), TooltipPlugin: () => null }));
// How often the labels are cleared, and how often they are grown.
const worked = { cleared: 0, grown: 0 };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    clearLabels: (...args: unknown[]) => {
      worked.cleared++;
      return actual.clearLabels(...args);
    },
  };
});
jest.mock('./labelGrowth', () => {
  const actual = jest.requireActual('./labelGrowth');
  return {
    ...actual,
    growLabels: (...args: unknown[]) => {
      worked.grown++;
      return actual.growLabels(...args);
    },
  };
});
// Text as wide as measureTextLikeABrowser makes it, or, with `wideW`, in a
// font whose W is as wide as its other letters at 8 px and wider above: two
// texts as wide as each other at the labels' own size, and not when grown.
// With `narrow1`, a 1 is half as wide as the other digits, as in most fonts.
const font = { wideW: false, narrow1: false };
jest.mock('./utils', () => {
  const actual = jest.requireActual('./utils');
  return {
    ...actual,
    measureText: (text: string, fontSize: number) => {
      const measured = actual.measureText(text, fontSize);
      if (font.narrow1) {
        return { ...measured, width: measured.width - 0.275 * fontSize * (text.match(/1/g)?.length ?? 0) };
      }
      return font.wideW && text.includes('W')
        ? { ...measured, width: measured.width + 4 * Math.max(0, fontSize - 8) }
        : measured;
    },
  };
});
measureTextLikeABrowser();

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
const series = (values: { in: number; out: number }) => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'in', type: FieldType.number, values: [values.in, values.in] },
      { name: 'out', type: FieldType.number, values: [values.out, values.out] },
    ],
  }),
];
const DATA = { in: 553.2e6, out: 259e6 };

const nodeAt = (label: string, position: [number, number]): Node => generateBasicNode(label, position, theme);
const link = (a: Node, z: Node, edit: (l: Link) => void = () => {}): Link => {
  const l = generateBasicLink([a, z]);
  l.id = `${a.label}-${z.label}-${a.anchors[Anchor.Center].numLinks}`;
  l.sides.A = { ...l.sides.A, anchor: Anchor.Center, query: 'in', bandwidth: 1e9 };
  l.sides.Z = { ...l.sides.Z, anchor: Anchor.Center, query: 'out', bandwidth: 1e9 };
  a.anchors[Anchor.Center].numLinks++;
  z.anchors[Anchor.Center].numLinks++;
  edit(l);
  return l;
};
// An 800 x 600 map, drawn at 0.6 in the 480 x 360 panel of these tests: with
// the minimum at 9 px its labels may grow to 15 units.
const mapOf = (nodes: Node[], links: Link[], minOnScreen: number | undefined = 9): Weathermap => {
  const wm = handleVersionedStateUpdates({ ...getData(theme), nodes, links }, theme);
  wm.settings.animation = { enabled: false };
  wm.settings.panel.panelSize = { width: 800, height: 600 };
  if (minOnScreen !== undefined) {
    wm.settings.fontSizing.minOnScreen = minOnScreen;
  }
  return wm;
};
// EDGE-1 to SITE-ATL, SITE-DFW sitting on the link where its value label
// goes: the clearance step moves that label off it. And a node of its own
// that no link ends at.
const passedNode = (minOnScreen?: number) => {
  const edge = nodeAt('EDGE-1', [560, 160]);
  const atl = nodeAt('SITE-ATL', [140, 440]);
  const dfw = nodeAt('SITE-DFW', [258, 370]);
  return mapOf([edge, atl, dfw, nodeAt('SPARE', [650, 500])], [link(edge, atl)], minOnScreen);
};

const propsOf = (wm: Weathermap, data = DATA) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: series(data), timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: structuredClone(wm) },
    width: 480,
    height: 360,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

const fontOf = (el: Element | null | undefined) => parseFloat(el?.getAttribute('font-size') ?? '') || 0;
// Every label as drawn: where its box is, and for a link label its font size.
const drawing = (container: HTMLElement) => {
  const svg = mapSvg(container)!;
  const boxes = labelBoxes(svg);
  const fonts = [
    ...Array.from(svg.querySelectorAll('g[data-testid="link-value-label"]')).map((g) =>
      fontOf(g.querySelector('text'))
    ),
    ...Array.from(svg.querySelectorAll('text[dominant-baseline="auto"]')).map((t) => fontOf(t)),
  ];
  return Object.fromEntries(
    boxes.map((b, k) => [
      b.key,
      `${b.kind === 'value' || b.kind === 'port' ? `${fonts[k]} px ` : ''}${b.corners
        .map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`)
        .join(' ')}`,
    ])
  );
};
const linkLabels = (d: Record<string, string>) =>
  Object.fromEntries(Object.entries(d).filter(([k]) => /^(value|port) /.test(k)));
const sizes = (d: Record<string, string>) => Object.values(linkLabels(d)).map((v) => parseFloat(v));
// The map as a panel opened on it draws it.
const fresh = (wm: Weathermap, data = DATA) => {
  const view = render(<WeathermapPanel {...propsOf(wm, data)} />);
  const out = drawing(view.container);
  view.unmount();
  return out;
};

afterEach(() => {
  cleanup();
  font.wideW = false;
  font.narrow1 = false;
});

describe('the growth is kept with the layout it grew from (#722)', () => {
  test('guard: on these maps the labels grow, and the clearance step moves one', () => {
    const [off, on] = [fresh(passedNode(0)), fresh(passedNode())];
    expect(Math.max(...sizes(off))).toBe(7);
    expect(Math.min(...sizes(on))).toBeGreaterThan(7);
  });

  test('a hover, or a render with nothing new, works out neither again', () => {
    const props = propsOf(passedNode());
    const { container, rerender } = render(<WeathermapPanel {...props} />);
    const first = drawing(container);
    const { cleared, grown } = worked;
    rerender(<WeathermapPanel {...props} />);
    fireEvent.mouseMove(container.querySelector('[data-testid="link-value-label"]')!);
    fireEvent.mouseOut(container.querySelector('[data-testid="link-value-label"]')!);
    expect(worked).toEqual({ cleared, grown });
    expect(drawing(container)).toEqual(first);
  });

  test('a data refresh: the layout is kept, the labels grow again, and are drawn as a new panel draws them', () => {
    const wm = passedNode();
    const { container, rerender } = render(<WeathermapPanel {...propsOf(wm, { in: 111e6, out: 444e6 })} />);
    const { cleared, grown } = worked;
    // Longer texts: wider pills, which have less room.
    const next = { in: 888.8e6, out: 77e6 };
    rerender(<WeathermapPanel {...propsOf(wm, next)} />);
    // Guard: the new data is drawn.
    expect(container.textContent).toContain('889');
    expect(worked.grown).toBeGreaterThan(grown);
    const now = drawing(container);
    cleanup();
    expect(now).toEqual(fresh(wm, next));
    expect(cleared).toBeGreaterThan(0);
  });
});

// A label that grows may move along its link to where it has the room, and
// how far depends on how wide it is. Its width for that is the clearance
// step's (a pill as wide as its text with every digit a 0), so a refresh
// that changes the digits and not how many there are moves nothing: taken
// at the width of the text itself, a pill moved along its link jumped each
// time its value changed, in a font whose digits are not all one width.
describe('a data refresh that changes only the digits (#722)', () => {
  // A to Z, the arrowheads a fifth of the way along, node C just above
  // them: the A label is laid out clear of C, and grown it meets it, so it
  // moves along.
  const meetNearA = (minOnScreen?: number) => {
    const [a, z] = [nodeAt('A', [100, 300]), nodeAt('Z', [700, 300])];
    return mapOf([a, z, nodeAt('C', [215, 280])], [link(a, z, (l) => (l.arrowMeetPercent = 20))], minOnScreen);
  };
  const pill = (d: Record<string, string>, n: number) => {
    const [, ...corners] = Object.values(d)
      .filter((v) => / px /.test(v))
      [n].split(' px ');
    const xs = corners
      .join(' ')
      .split(' ')
      .map((c) => parseFloat(c.split(',')[0]));
    return {
      fs: parseFloat(Object.values(d).filter((v) => / px /.test(v))[n]),
      mid: (Math.min(...xs) + Math.max(...xs)) / 2,
      wide: Math.max(...xs) - Math.min(...xs),
    };
  };

  test('a label that moved along its link as it grew stays where it is', () => {
    font.narrow1 = true;
    const [narrow, wide] = [
      { in: 111e6, out: 259e6 },
      { in: 888e6, out: 259e6 },
    ];
    const off = pill(fresh(meetNearA(0), narrow), 0);
    const wm = meetNearA();
    const { container, rerender } = render(<WeathermapPanel {...propsOf(wm, narrow)} />);
    const before = pill(drawing(container), 0);
    // The guards: the label grew to the minimum, and moved along its link.
    expect(container.textContent).toContain('111  Mb/s');
    expect(before.fs).toBe(15);
    expect(Math.abs(before.mid - off.mid)).toBeGreaterThan(5);
    rerender(<WeathermapPanel {...propsOf(wm, wide)} />);
    const after = pill(drawing(container), 0);
    // The guard: the new text is drawn, in a wider pill.
    expect(container.textContent).toContain('888  Mb/s');
    expect(after.wide).toBeGreaterThan(before.wide + 5);
    expect(after.fs).toBe(15);
    // Where it was: the corners are read to 0.01, so the middle of the wider
    // pill can read up to 0.005 off.
    expect(Math.abs(after.mid - before.mid)).toBeLessThanOrEqual(0.005 + 1e-9);
    cleanup();
    // And each is where a panel opened on it draws it.
    expect(pill(fresh(wm, wide), 0).mid).toBeCloseTo(after.mid, 6);
    expect(pill(fresh(wm, narrow), 0).mid).toBeCloseTo(before.mid, 6);
  });
});

describe('a node drag with the labels grown (#722)', () => {
  const nodeOf = (container: HTMLElement, label: string) =>
    Array.from(container.querySelectorAll('text'))
      .find((t) => t.textContent === label)!
      .closest('g')!;
  let editing: jest.SpyInstance;
  beforeEach(() => {
    editing = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  });
  afterEach(() => editing.mockRestore());
  const held = (label: string, dx: number, dy: number) => {
    const props = propsOf(passedNode());
    const view = render(<WeathermapPanel {...props} />);
    const first = drawing(view.container);
    const from = nodeOf(view.container, label).getAttribute('transform');
    const { cleared } = worked;
    fireEvent.mouseDown(nodeOf(view.container, label), { clientX: 0, clientY: 0, button: 0 });
    fireEvent.mouseMove(document, { clientX: dx / 2, clientY: dy / 2 });
    fireEvent.mouseMove(document, { clientX: dx, clientY: dy });
    // Guard: the node is dragged, and the labels were not cleared again for it.
    expect(nodeOf(view.container, label).getAttribute('transform')).not.toBe(from);
    expect(worked.cleared).toBe(cleared);
    return { ...view, props, first, during: drawing(view.container) };
  };

  test('a node no link ends at: every link label keeps its size and its spot while it moves', () => {
    const drag = held('SPARE', 30, -20);
    expect(linkLabels(drag.during)).toEqual(linkLabels(drag.first));
    fireEvent.mouseUp(document);
  });

  test('dropped: the labels are cleared and grown for where the node is now, as a new panel draws them', () => {
    const drag = held('EDGE-1', -24, 18);
    fireEvent.mouseUp(document);
    const dropped = drawing(drag.container);
    const saved = (drag.props.onOptionsChange as jest.Mock).mock.calls.at(-1)![0].weathermap as Weathermap;
    // Guard: the node was saved where it was dropped.
    expect(saved.nodes.find((n) => n.label === 'EDGE-1')!.position).not.toEqual([560, 160]);
    cleanup();
    expect(dropped).toEqual(fresh(saved));
  });
});

describe('a waypoint drag with the labels grown (#722)', () => {
  const firePointer = (el: Element, type: string, opts: MouseEventInit = {}) =>
    fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...opts }));
  // The link past SITE-DFW with a waypoint on its line, where it bends nothing.
  const withWaypoint = () => {
    const wm = passedNode();
    wm.links[0].waypoints = [{ x: 350, y: 300 }];
    return wm;
  };
  let editing: jest.SpyInstance;
  beforeEach(() => {
    editing = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
  });
  afterEach(() => editing.mockRestore());
  const held = (dx: number, dy: number) => {
    const props = propsOf(withWaypoint());
    const view = render(<WeathermapPanel {...props} />);
    const first = drawing(view.container);
    const handle = view.container.querySelector('[data-testid="waypoint-handle"]')!;
    const line = () =>
      view.container.querySelector('g[data-testid="link"] > polyline:not([data-testid])')!.getAttribute('points');
    const straight = line();
    firePointer(handle, 'pointerdown', { clientX: 100, clientY: 100 });
    firePointer(handle, 'pointermove', { clientX: 100 + dx / 2, clientY: 100 + dy / 2 });
    firePointer(handle, 'pointermove', { clientX: 100 + dx, clientY: 100 + dy });
    // Guard: the link is drawn through the waypoint where it is now.
    expect(line()).not.toBe(straight);
    const release = () => firePointer(handle, 'pointerup', { clientX: 100 + dx, clientY: 100 + dy });
    return { ...view, props, first, during: drawing(view.container), release };
  };

  // The panel is not given the saved map back here: it draws the released
  // link from what it holds, with the layout cleared for the new line.
  test('released: the labels are grown from the layout cleared for the new line, as a new panel draws them', () => {
    const drag = held(24, 18);
    const { cleared, grown } = worked;
    drag.release();
    expect(worked.cleared).toBeGreaterThan(cleared);
    expect(worked.grown).toBeGreaterThan(grown);
    const released = drawing(drag.container);
    const saved = (drag.props.onOptionsChange as jest.Mock).mock.calls.at(-1)![0].weathermap as Weathermap;
    // Guard: the waypoint was saved where it was let go.
    expect(saved.links[0].waypoints).not.toEqual([{ x: 350, y: 300 }]);
    cleanup();
    expect(linkLabels(released)).toEqual(linkLabels(fresh(saved)));
    // Guard: while it was held, a label was somewhere else.
    expect(linkLabels(drag.during)).not.toEqual(linkLabels(released));
  });

  test('a drag that is called off: every label is back at its size, in its place', () => {
    const drag = held(24, 18);
    firePointer(drag.container.querySelector('[data-testid="waypoint-handle"]')!, 'pointercancel');
    expect(linkLabels(drawing(drag.container))).toEqual(linkLabels(drag.first));
  });
});

describe('the growth reads a port label from its link, not from the layout kept (#722)', () => {
  // Two nodes with room, a port label at each end: no label has a problem,
  // so the layout is what it was for as long as every label is as wide.
  const ported = (text: string) => {
    const a = nodeAt('A', [150, 300]);
    const z = nodeAt('Z', [650, 300]);
    return mapOf(
      [a, z],
      [
        link(a, z, (l) => {
          l.sides.A.portLabel = text;
          l.sides.Z.portLabel = 'Gi0/2';
        }),
      ]
    );
  };

  test('a port label renamed to a text as wide at its own size: grown as that text, as a new panel draws it', () => {
    font.wideW = true;
    const { container, rerender } = render(<WeathermapPanel {...propsOf(ported('Gi0/1'))} />);
    const { cleared } = worked;
    const before = drawing(container);
    rerender(<WeathermapPanel {...propsOf(ported('GW0/1'))} />);
    // Guard: the layout was not worked out again, and the label grew.
    expect(worked.cleared).toBe(cleared);
    const now = drawing(container);
    expect(parseFloat(now['port "GW0/1"'])).toBeGreaterThan(7);
    expect(Object.keys(before)).toContain('port "Gi0/1"');
    cleanup();
    expect(now).toEqual(fresh(ported('GW0/1')));
  });
});
