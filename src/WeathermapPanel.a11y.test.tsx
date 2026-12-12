// Keyboard and screen-reader access to the map in view mode.
//
// The map <svg> is a named group. Every node and link has a focus target, so
// Tab reaches the nodes in saved order and then the links; each target is
// named after what it shows. Focus opens the same tooltip as hover, at the
// element; blur and Escape close it; Enter and Space open the drill-down link
// as a click does. The mouse, edit mode and Export SVG see none of this.
import React from 'react';
import {
  dateTime,
  FieldType,
  getTimeZone,
  LoadingState,
  PanelProps,
  StandardEditorProps,
  toDataFrame,
} from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { ExportForm } from './forms/ExportForm';
import { SimpleOptions, Weathermap } from './types';
import { getConnectedLinkData, getData, theme } from './testData';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'out', type: FieldType.number, values: [10, 20] },
      { name: 'in', type: FieldType.number, values: [30, 40] },
      { name: 'status-up', type: FieldType.number, values: [1, 1] },
      { name: 'status-down', type: FieldType.number, values: [1, 0] },
    ],
  }),
];

// Three nodes and two links. Saved order is Core, Edge, Site, but Core is
// painted last (z-index 1), so DOM paint order alone would visit it last.
const a11yMap = (): Weathermap => {
  const wm = getData(theme);
  const [core, edge] = wm.nodes;
  core.label = 'Core';
  core.statusQuery = 'status-up';
  core.zIndex = 1;
  core.tooltipMetrics = [{ label: 'Traffic', query: 'out' }];
  edge.label = 'Edge';
  edge.statusQuery = 'status-down';
  edge.dashboardLink = 'https://example.com/edge';
  edge.openInSameTab = true;
  const site = generateBasicNode('Site', [400, 450], theme);
  wm.nodes.push(site);

  const uplink = wm.links[0];
  uplink.sides.A.query = 'out';
  uplink.sides.Z.query = 'in';
  const access = generateBasicLink([edge, site]);
  access.id = 'nw-link-access';
  access.statusQuery = 'status-down';
  wm.links.push(access);
  return handleVersionedStateUpdates(wm, theme);
};

const panelProps = (wm: Weathermap = a11yMap()) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: series(), timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

// The order Tab visits the map's focusable elements. With no positive
// tabindex (asserted below) that is document order.
const tabOrder = (container: Element) =>
  Array.from(container.querySelectorAll('[tabindex]'))
    .filter((el) => el.getAttribute('tabindex') !== '-1')
    .map((el) => el.getAttribute('aria-label'));

// A focus target: a named graphic, or a link when it has a drill-down.
const target = (name: string | RegExp) =>
  (screen.queryByRole('img', { name }) ?? screen.getByRole('link', { name })) as unknown as SVGElement;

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

describe('keyboard and screen-reader access to the map (view mode)', () => {
  test('the map is a group named after its size', () => {
    render(<WeathermapPanel {...panelProps()} />);
    expect(screen.getByRole('group', { name: 'Network map: 3 nodes, 2 links' })).toBeInstanceOf(SVGSVGElement);
  });

  test('screen readers get the named targets, not the loose label text of the drawing', () => {
    const { container } = render(<WeathermapPanel {...panelProps()} />);
    const svg = container.querySelector('svg[id^="nw-"]')!;
    const drawing = Array.from(svg.children).filter((el) => el.tagName === 'g' && !el.hasAttribute('data-wm-a11y'));
    expect(drawing.length).toBeGreaterThan(0);
    drawing.forEach((g) => expect(g).toHaveAttribute('aria-hidden', 'true'));
    // Nothing focusable may sit under aria-hidden: it would be reachable by
    // Tab but nameless to a screen reader.
    container.querySelectorAll('[tabindex]').forEach((el) => expect(el.closest('[aria-hidden]')).toBeNull());
  });

  test('Tab reaches every node in saved order, then every link', () => {
    const { container } = render(<WeathermapPanel {...panelProps()} />);
    expect(tabOrder(container)).toEqual([
      'Core, up',
      'Edge, down',
      'Site',
      'Core to Edge, 20 b/s; Edge to Core, 40 b/s',
      'Edge to Site, DOWN',
    ]);
    // Order comes from the DOM, never from positive tabindex values, which
    // would pull the map ahead of the rest of the dashboard.
    container
      .querySelectorAll('[tabindex]')
      .forEach((el) => expect(Number(el.getAttribute('tabindex'))).toBeLessThan(1));
  });

  test('the Timeline Slider handle is named Timeline', () => {
    const wm = a11yMap();
    wm.settings.link.timeline = { enabled: true };
    render(<WeathermapPanel {...panelProps(wm)} />);
    // Without a name, Grafana 12.4 reads it as "Use arrow keys to change the
    // value" and older versions give it none.
    expect(screen.getByRole('slider', { name: 'Timeline' })).toHaveAttribute('aria-valuenow');
  });

  test('names: a node is its label plus its status; a link is A to Z, both values, and DOWN', () => {
    render(<WeathermapPanel {...panelProps()} />);
    // Status only where a status query is set.
    expect(target('Core, up')).toBeTruthy();
    expect(target('Edge, down')).toBeTruthy();
    expect(target('Site')).toBeTruthy();
    // Values as the link's value labels show them (runs of spaces read as one).
    const labels = screen.getAllByTestId('link-value-label').map((g) => g.textContent!.replace(/\s+/g, ' '));
    // A down link's labels read DOWN with or without animation (#506), and the
    // name says DOWN once rather than repeating it per direction.
    expect(labels).toEqual(['20 b/s', 'DOWN', '40 b/s', 'DOWN']);
    expect(target('Core to Edge, 20 b/s; Edge to Core, 40 b/s')).toBeTruthy();
    expect(target('Edge to Site, DOWN')).toBeTruthy();
    // Targets with a drill-down are links; the rest are named graphics.
    expect(target('Edge, down').getAttribute('role')).toBe('link');
    expect(target('Core to Edge, 20 b/s; Edge to Core, 40 b/s').getAttribute('role')).toBe('link');
    expect(target('Site').getAttribute('role')).toBe('img');
  });

  test('a link through a VIA point is one stop, named after its real ends', () => {
    const wm = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    wm.links[0].sides.A.query = 'out';
    wm.links[1].sides.Z.query = 'in';
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(screen.getByRole('group', { name: 'Network map: 2 nodes, 1 link' })).toBeInTheDocument();
    // The VIA point itself is a bend, not a device: no stop of its own.
    expect(tabOrder(container)).toEqual(['Node A', 'Node B', 'Node A to Node B, 20 b/s; Node B to Node A, 40 b/s']);
  });

  test('a down link whose labels already read DOWN does not repeat it', () => {
    const wm = a11yMap();
    wm.settings.animation = { ...wm.settings.animation, enabled: true };
    render(<WeathermapPanel {...panelProps(wm)} />);
    expect(target('Edge to Site, DOWN')).toBeTruthy();
  });

  test('focus on a link shows its tooltip at the link; Escape hides it and keeps focus', () => {
    render(<WeathermapPanel {...panelProps()} />);
    const link = target(/^Core to Edge/);
    act(() => link.focus());
    expect(document.activeElement).toBe(link);

    const tooltip = screen.getByTestId('weathermap-link-tooltip');
    expect(tooltip).toHaveTextContent('Core → Edge');
    expect(tooltip).toHaveAttribute('role', 'tooltip');
    expect(link).toHaveAttribute('aria-describedby', tooltip.id);

    // Escape is consumed while it closes something, so Grafana does not also
    // leave panel view on the same press...
    const onDocumentKey = jest.fn();
    document.addEventListener('keydown', onDocumentKey);
    fireEvent.keyDown(link, { key: 'Escape' });
    expect(screen.queryByTestId('weathermap-link-tooltip')).not.toBeInTheDocument();
    expect(link).not.toHaveAttribute('aria-describedby');
    expect(document.activeElement).toBe(link);
    expect(onDocumentKey).not.toHaveBeenCalled();
    // ...and passed on when there is nothing left to close.
    fireEvent.keyDown(link, { key: 'Escape' });
    expect(onDocumentKey).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', onDocumentKey);
  });

  test('blur hides the tooltip; moving focus moves it', () => {
    render(<WeathermapPanel {...panelProps()} />);
    act(() => target('Core, up').focus());
    expect(screen.getByTestId('weathermap-node-tooltip')).toHaveTextContent('Core');

    act(() => target(/^Core to Edge/).focus());
    expect(screen.queryByTestId('weathermap-node-tooltip')).not.toBeInTheDocument();
    expect(screen.getByTestId('weathermap-link-tooltip')).toBeInTheDocument();

    act(() => (document.activeElement as HTMLElement).blur());
    expect(screen.queryByTestId('weathermap-link-tooltip')).not.toBeInTheDocument();
  });

  test('the tooltip is placed at the focused element', () => {
    const { container } = render(<WeathermapPanel {...panelProps()} />);
    const node = target('Core, up');
    // jsdom has no layout: give the wrapper and the node a place on screen.
    jest
      .spyOn(container.firstElementChild!, 'getBoundingClientRect')
      .mockReturnValue({ left: 10, top: 20, right: 610, bottom: 420, width: 600, height: 400 } as DOMRect);
    jest
      .spyOn(node, 'getBoundingClientRect')
      .mockReturnValue({ left: 110, top: 220, right: 170, bottom: 250, width: 60, height: 30 } as DOMRect);
    act(() => node.focus());
    const tooltip = screen.getByTestId('weathermap-node-tooltip');
    // Right edge, vertical middle, relative to the panel: (160, 215).
    expect(tooltip.style.left).toBe(`${160 + 14}px`);
    expect(tooltip.style.top).toBe(`${215 - 10}px`);
  });

  test('Enter and Space open the drill-down exactly as a click does', () => {
    render(<WeathermapPanel {...panelProps()} />);

    // A node opens its link in the tab it asks for (same tab here).
    const edge = target('Edge, down');
    expect(fireEvent.keyDown(edge, { key: 'Enter' })).toBe(false);
    expect(openSpy).toHaveBeenLastCalledWith('https://example.com/edge', '_self', 'noopener,noreferrer');
    fireEvent.click(screen.getAllByText('Edge')[0]);
    expect(openSpy.mock.calls[1]).toEqual(openSpy.mock.calls[0]);

    // A link opens its A side's link, in a new tab, like a click on its line.
    const uplink = target(/^Core to Edge/);
    fireEvent.keyDown(uplink, { key: ' ' });
    expect(openSpy).toHaveBeenLastCalledWith('https://example.com/', '_blank', 'noopener,noreferrer');
    expect(openSpy).toHaveBeenCalledTimes(3);

    // Without a drill-down nothing opens, and Enter is left alone; Space is
    // still kept from scrolling the dashboard.
    const site = target('Site');
    expect(fireEvent.keyDown(site, { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(site, { key: ' ' })).toBe(false);
    expect(openSpy).toHaveBeenCalledTimes(3);
  });

  test('keyboard focus on a link draws a ring under it; blur removes it', () => {
    render(<WeathermapPanel {...panelProps()} />);
    expect(screen.queryByTestId('weathermap-link-focus-ring')).not.toBeInTheDocument();
    act(() => target(/^Core to Edge/).focus());
    const ring = screen.getByTestId('weathermap-link-focus-ring');
    // Under the lines: drawn before the first link, so the line stays on top.
    const firstLink = screen.getAllByTestId('link')[0];
    expect(ring.compareDocumentPosition(firstLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    act(() => (document.activeElement as HTMLElement).blur());
    expect(screen.queryByTestId('weathermap-link-focus-ring')).not.toBeInTheDocument();
  });
});

// A click opens the drill-down of the half of a link it lands on. When the
// two halves open different pages, the keyboard reached only A's: the link
// was one stop, and Enter opened A's link. Now each half is a stop of its own.
describe('a link whose halves open different drill-downs', () => {
  const twoLinkMap = () => {
    const wm = a11yMap();
    wm.links[0].sides.A.dashboardLink = 'https://example.com/a';
    wm.links[0].sides.Z.dashboardLink = 'https://example.com/z';
    return wm;
  };
  // Moving focus from one link to another redraws the tooltip's graph, whose
  // tooltip plugin updates once more after the focus event: let it settle.
  const focus = async (el: HTMLElement) => {
    await act(async () => {
      el.focus();
      await new Promise((r) => setTimeout(r, 0));
    });
  };
  // The drawn halves of the first link: A's line, then Z's.
  const halves = () => {
    const [a, z] = Array.from(screen.getAllByTestId('link')[0].querySelectorAll('polyline'));
    return { a, z };
  };

  test("is two stops, A's direction first, each named after its own direction", () => {
    const { container } = render(<WeathermapPanel {...panelProps(twoLinkMap())} />);
    expect(tabOrder(container)).toEqual([
      'Core, up',
      'Edge, down',
      'Site',
      'Core to Edge, 20 b/s',
      'Edge to Core, 40 b/s',
      'Edge to Site, DOWN',
    ]);
    expect(screen.getByRole('link', { name: 'Core to Edge, 20 b/s' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Edge to Core, 40 b/s' })).toBeTruthy();
  });

  test('Enter on each stop opens its own side, exactly as a click on that half does', () => {
    render(<WeathermapPanel {...panelProps(twoLinkMap())} />);
    const { a, z } = halves();

    fireEvent.click(a);
    expect(fireEvent.keyDown(screen.getByRole('link', { name: 'Core to Edge, 20 b/s' }), { key: 'Enter' })).toBe(false);
    expect(openSpy.mock.calls[1]).toEqual(openSpy.mock.calls[0]);
    expect(openSpy).toHaveBeenLastCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer');

    fireEvent.click(z);
    fireEvent.keyDown(screen.getByRole('link', { name: 'Edge to Core, 40 b/s' }), { key: ' ' });
    expect(openSpy.mock.calls[3]).toEqual(openSpy.mock.calls[2]);
    expect(openSpy).toHaveBeenLastCalledWith('https://example.com/z', '_blank', 'noopener,noreferrer');
    expect(openSpy).toHaveBeenCalledTimes(4);
  });

  test('focus on each stop shows the tooltip of its own side, which describes it alone', async () => {
    render(<WeathermapPanel {...panelProps(twoLinkMap())} />);
    const aStop = screen.getByRole('link', { name: 'Core to Edge, 20 b/s' });
    const zStop = screen.getByRole('link', { name: 'Edge to Core, 40 b/s' });

    await focus(zStop);
    let tooltip = screen.getByTestId('weathermap-link-tooltip');
    // The same tooltip a hover on Z's half shows.
    expect(tooltip).toHaveTextContent('Core ← Edge');
    expect(zStop).toHaveAttribute('aria-describedby', tooltip.id);
    expect(aStop).not.toHaveAttribute('aria-describedby');

    await focus(aStop);
    tooltip = screen.getByTestId('weathermap-link-tooltip');
    expect(tooltip).toHaveTextContent('Core → Edge');
    expect(aStop).toHaveAttribute('aria-describedby', tooltip.id);
    expect(zStop).not.toHaveAttribute('aria-describedby');
  });

  test("each stop's focus ring outlines its own half", async () => {
    render(<WeathermapPanel {...panelProps(twoLinkMap())} />);
    const { a, z } = halves();
    const ringPoints = () =>
      Array.from(screen.getByTestId('weathermap-link-focus-ring').querySelectorAll('polyline')).map((p) =>
        p.getAttribute('points')!.replace(/\s+/g, ' ').trim()
      );
    const pointsOf = (el: Element) => el.getAttribute('points')!.replace(/\s+/g, ' ').trim();

    await focus(screen.getByRole('link', { name: 'Edge to Core, 40 b/s' }));
    // A ring and its gap, both along Z's half.
    expect(ringPoints()).toEqual([pointsOf(z), pointsOf(z)]);
    await focus(screen.getByRole('link', { name: 'Core to Edge, 20 b/s' }));
    expect(ringPoints()).toEqual([pointsOf(a), pointsOf(a)]);
  });

  test("through a VIA point: A is the first segment's, Z the last segment's", () => {
    const wm = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    wm.links[0].sides.A.query = 'out';
    wm.links[1].sides.Z.query = 'in';
    wm.links[0].sides.A.dashboardLink = 'https://example.com/a';
    wm.links[1].sides.Z.dashboardLink = 'https://example.com/z';
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(tabOrder(container)).toEqual(['Node A', 'Node B', 'Node A to Node B, 20 b/s', 'Node B to Node A, 40 b/s']);
    fireEvent.keyDown(screen.getByRole('link', { name: 'Node A to Node B, 20 b/s' }), { key: 'Enter' });
    expect(openSpy).toHaveBeenLastCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer');
    fireEvent.keyDown(screen.getByRole('link', { name: 'Node B to Node A, 40 b/s' }), { key: 'Enter' });
    expect(openSpy).toHaveBeenLastCalledWith('https://example.com/z', '_blank', 'noopener,noreferrer');
  });

  test("through a VIA point, Z's stop is described by Z's tooltip, which it opens on the last segment", async () => {
    const wm = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    wm.links[0].sides.A.query = 'out';
    wm.links[1].sides.Z.query = 'in';
    wm.links[0].sides.A.dashboardLink = 'https://example.com/a';
    wm.links[1].sides.Z.dashboardLink = 'https://example.com/z';
    render(<WeathermapPanel {...panelProps(wm)} />);
    const aStop = screen.getByRole('link', { name: 'Node A to Node B, 20 b/s' });
    const zStop = screen.getByRole('link', { name: 'Node B to Node A, 40 b/s' });

    await focus(zStop);
    let tooltip = screen.getByTestId('weathermap-link-tooltip');
    expect(tooltip).toHaveTextContent('Node A ← Node B');
    // Z's stop is the last segment's, not the chain's first: the open tooltip
    // is keyed by the segment it was opened on.
    expect(zStop).toHaveAttribute('aria-describedby', tooltip.id);
    expect(aStop).not.toHaveAttribute('aria-describedby');

    await focus(aStop);
    tooltip = screen.getByTestId('weathermap-link-tooltip');
    expect(tooltip).toHaveTextContent('Node A → Node B');
    expect(aStop).toHaveAttribute('aria-describedby', tooltip.id);
    expect(zStop).not.toHaveAttribute('aria-describedby');
  });

  // A chain that stops at a VIA point has no Z end node: it is one-way to the
  // reader, so it stays one stop whatever its halves open.
  test('a link that dead-ends at a VIA point stays one stop', () => {
    const wm = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    wm.links = [wm.links[0]];
    wm.links[0].sides.A.query = 'out';
    wm.links[0].sides.Z.query = 'in';
    wm.links[0].sides.A.dashboardLink = 'https://example.com/a';
    wm.links[0].sides.Z.dashboardLink = 'https://example.com/z';
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    const linkStops = Array.from(container.querySelectorAll('[data-a11y-target^="link:"]'));
    expect(linkStops.map((el) => el.getAttribute('data-a11y-target'))).toEqual([`link:${wm.links[0].id}`]);
    fireEvent.keyDown(linkStops[0], { key: 'Enter' });
    expect(openSpy).toHaveBeenLastCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer');
  });

  test("through a VIA point, Z's ring is the last segment's Z half alone; A's covers every segment", async () => {
    const wm = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    wm.links[0].sides.A.query = 'out';
    wm.links[1].sides.Z.query = 'in';
    wm.links[0].sides.A.dashboardLink = 'https://example.com/a';
    wm.links[1].sides.Z.dashboardLink = 'https://example.com/z';
    render(<WeathermapPanel {...panelProps(wm)} />);
    const pointsOf = (el: Element) => el.getAttribute('points')!.replace(/\s+/g, ' ').trim();
    const ringPoints = () =>
      Array.from(screen.getByTestId('weathermap-link-focus-ring').querySelectorAll('polyline')).map(pointsOf);
    // Each segment's drawn halves: A's line, then Z's.
    const [first, last] = screen.getAllByTestId('link').map((g) => {
      const [a, z] = Array.from(g.querySelectorAll('polyline')).map(pointsOf);
      return { a, z };
    });
    // The last segment draws both halves, so the rings below compare real,
    // different lines (a segment ending at the VIA point draws one).
    expect(last.z).toEqual(expect.any(String));
    expect(last.z).not.toBe(last.a);

    await focus(screen.getByRole('link', { name: 'Node B to Node A, 40 b/s' }));
    // A ring and its gap, along the last segment's Z half only: the Z stop
    // opens that half's page, not the first segment's.
    expect(ringPoints()).toEqual([last.z, last.z]);

    await focus(screen.getByRole('link', { name: 'Node A to Node B, 20 b/s' }));
    // A's direction runs the whole chain: a ring and a gap per segment.
    expect(ringPoints()).toEqual([first.a, last.a, first.a, last.a]);
  });

  test.each([
    ['the same page on both halves', 'https://example.com/', 'https://example.com/'],
    ['a page on A only', 'https://example.com/a', ''],
    ['a page on Z only', '', 'https://example.com/z'],
  ])('with %s the link stays one stop, as before', (_, aHref, zHref) => {
    const wm = a11yMap();
    wm.links[0].sides.A.dashboardLink = aHref;
    wm.links[0].sides.Z.dashboardLink = zHref;
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(tabOrder(container)).toContain('Core to Edge, 20 b/s; Edge to Core, 40 b/s');
    fireEvent.keyDown(screen.getByRole('link', { name: 'Core to Edge, 20 b/s; Edge to Core, 40 b/s' }), {
      key: 'Enter',
    });
    expect(openSpy).toHaveBeenLastCalledWith(aHref || zHref, '_blank', 'noopener,noreferrer');
  });

  // Enter on a single stop with a page on Z only opens Z's page, so focus
  // shows Z's tooltip, the one that offers it ("Click to see more."), and is
  // described by it. With no page, or one on A, focus shows A's as before.
  test("with a page on Z only, focus shows Z's tooltip, the page Enter opens", async () => {
    const wm = a11yMap();
    wm.links[0].sides.A.dashboardLink = '';
    wm.links[0].sides.Z.dashboardLink = 'https://example.com/z';
    render(<WeathermapPanel {...panelProps(wm)} />);
    const stop = screen.getByRole('link', { name: 'Core to Edge, 20 b/s; Edge to Core, 40 b/s' });
    await focus(stop);
    const tooltip = screen.getByTestId('weathermap-link-tooltip');
    expect(tooltip).toHaveTextContent('Core ← Edge');
    expect(tooltip).toHaveTextContent('Click to see more.');
    expect(stop).toHaveAttribute('aria-describedby', tooltip.id);
    // The ring is the whole link's: the stop stands for both halves.
    expect(screen.getByTestId('weathermap-link-focus-ring').querySelectorAll('polyline')).toHaveLength(2);
    fireEvent.keyDown(stop, { key: 'Enter' });
    expect(openSpy).toHaveBeenLastCalledWith('https://example.com/z', '_blank', 'noopener,noreferrer');
  });

  test("through a VIA point with a page on Z only, focus shows the chain's Z tooltip", async () => {
    const wm = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    wm.links[0].sides.A.query = 'out';
    wm.links[1].sides.Z.query = 'in';
    wm.links[1].sides.Z.dashboardLink = 'https://example.com/z';
    render(<WeathermapPanel {...panelProps(wm)} />);
    const stop = screen.getByRole('link', { name: 'Node A to Node B, 20 b/s; Node B to Node A, 40 b/s' });
    await focus(stop);
    const tooltip = screen.getByTestId('weathermap-link-tooltip');
    expect(tooltip).toHaveTextContent('Node A ← Node B');
    expect(tooltip).toHaveTextContent('Click to see more.');
    expect(stop).toHaveAttribute('aria-describedby', tooltip.id);
  });

  test.each([
    ['no page', '', 'Core → Edge'],
    ['a page on A only', 'https://example.com/a', 'Core → Edge'],
  ])("with %s, focus shows A's tooltip, as before", async (_, aHref, header) => {
    const wm = a11yMap();
    wm.links[0].sides.A.dashboardLink = aHref;
    wm.links[0].sides.Z.dashboardLink = '';
    render(<WeathermapPanel {...panelProps(wm)} />);
    const stop = target(/^Core to Edge/);
    await focus(stop as unknown as HTMLElement);
    const tooltip = screen.getByTestId('weathermap-link-tooltip');
    expect(tooltip).toHaveTextContent(header);
    expect(stop).toHaveAttribute('aria-describedby', tooltip.id);
  });

  test("a single stop stays described when the mouse moves onto its Z half's tooltip", async () => {
    const wm = a11yMap();
    wm.links[0].sides.A.dashboardLink = 'https://example.com/';
    wm.links[0].sides.Z.dashboardLink = 'https://example.com/';
    render(<WeathermapPanel {...panelProps(wm)} />);
    const stop = screen.getByRole('link', { name: 'Core to Edge, 20 b/s; Edge to Core, 40 b/s' });
    await focus(stop);
    expect(screen.getByTestId('weathermap-link-tooltip')).toHaveTextContent('Core → Edge');

    // The open tooltip is now Z's, and it is still this stop's.
    await act(async () => {
      fireEvent.mouseMove(halves().z, { clientX: 100, clientY: 150 });
      await new Promise((r) => setTimeout(r, 0));
    });
    const tooltip = screen.getByTestId('weathermap-link-tooltip');
    expect(tooltip).toHaveTextContent('Core ← Edge');
    expect(stop).toHaveAttribute('aria-describedby', tooltip.id);
  });

  // Each stop is named the way the single stop names its direction: the
  // side's second reading by its name (#470), and the link's status, which
  // belongs to the whole link, on both stops. Unknown (#568), not DOWN: a
  // down link's labels read DOWN, which would hide the readings.
  test("each stop says its own side's second reading and the link's status", () => {
    const wm = twoLinkMap();
    wm.links[0].statusQuery = 'status-missing';
    wm.links[0].missingData = 'unknown';
    // Crossed, so a stop that took the other side's second reading reads wrong.
    wm.links[0].sides.A.secondaryQuery = 'in';
    wm.links[0].sides.Z.secondaryQuery = 'out';
    wm.links[0].secondaryLabel = 'Peer';
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(tabOrder(container)).toEqual([
      'Core, up',
      'Edge, down',
      'Site',
      'Core to Edge, status unknown, 20 b/s, Peer 40 b/s',
      'Edge to Core, status unknown, 40 b/s, Peer 20 b/s',
      'Edge to Site, DOWN',
    ]);
  });

  test('a one-way link draws no Z half, so it stays one stop that opens A', () => {
    const wm = twoLinkMap();
    wm.links[0].singleDirection = true;
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(tabOrder(container)).toContain('Core to Edge, 20 b/s');
    expect(tabOrder(container)).not.toContain('Edge to Core, 40 b/s');
    fireEvent.keyDown(screen.getByRole('link', { name: 'Core to Edge, 20 b/s' }), { key: 'Enter' });
    expect(openSpy).toHaveBeenLastCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer');
  });
});

// A focus target can be swapped or dropped while it has focus: a variable
// change can make a link's two halves open the same page again (two stops
// become one, with a new key), or a link or node can leave the map. React then
// removes the focused element. Focus falls to the page, but no blur event
// reaches the layer, so the ring and the tooltip it opened stayed (#722).
describe('a focused stop that is redrawn or removed', () => {
  const focus = async (el: Element) => {
    await act(async () => {
      (el as HTMLElement).focus();
      await new Promise((r) => setTimeout(r, 0));
    });
  };
  const rerenderWith = async (rerender: (ui: React.ReactElement) => void, wm: Weathermap) => {
    await act(async () => {
      rerender(<WeathermapPanel {...panelProps(wm)} />);
      await new Promise((r) => setTimeout(r, 0));
    });
  };
  const splitMap = (zHref: string) => {
    const wm = a11yMap();
    wm.links[0].sides.A.dashboardLink = 'https://example.com/a';
    wm.links[0].sides.Z.dashboardLink = zHref;
    return wm;
  };

  test("a link's two stops becoming one clear the ring and the tooltip", async () => {
    const { rerender } = render(<WeathermapPanel {...panelProps(splitMap('https://example.com/z'))} />);
    await focus(screen.getByRole('link', { name: 'Core to Edge, 20 b/s' }));
    expect(screen.getByTestId('weathermap-link-tooltip')).toBeInTheDocument();
    expect(screen.getByTestId('weathermap-link-focus-ring')).toBeInTheDocument();

    // Z now opens A's page too: the link is one stop again, a new element.
    await rerenderWith(rerender, splitMap('https://example.com/a'));
    expect(screen.getByRole('link', { name: 'Core to Edge, 20 b/s; Edge to Core, 40 b/s' })).not.toBe(
      document.activeElement
    );
    expect(screen.queryByTestId('weathermap-link-tooltip')).toBeNull();
    expect(screen.queryByTestId('weathermap-link-focus-ring')).toBeNull();
  });

  test('a focused link removed from the map takes its ring and tooltip with it', async () => {
    const wm = a11yMap();
    const { rerender } = render(<WeathermapPanel {...panelProps(wm)} />);
    await focus(target(/^Core to Edge/));
    expect(screen.getByTestId('weathermap-link-tooltip')).toBeInTheDocument();
    expect(screen.getByTestId('weathermap-link-focus-ring')).toBeInTheDocument();

    const without = a11yMap();
    without.links = without.links.filter((l) => l.id !== wm.links[0].id);
    await rerenderWith(rerender, without);
    expect(screen.queryByRole('link', { name: /^Core to Edge/ })).toBeNull();
    expect(screen.queryByTestId('weathermap-link-tooltip')).toBeNull();
    expect(screen.queryByTestId('weathermap-link-focus-ring')).toBeNull();
  });

  test('a focused node removed from the map takes its tooltip with it', async () => {
    const { rerender } = render(<WeathermapPanel {...panelProps()} />);
    await focus(target('Core, up'));
    expect(screen.getByTestId('weathermap-node-tooltip')).toBeInTheDocument();

    const without = a11yMap();
    without.links = without.links.filter((l) => !l.nodes.some((n) => n.id === without.nodes[0].id));
    without.nodes = without.nodes.slice(1);
    await rerenderWith(rerender, without);
    expect(screen.queryByRole('img', { name: 'Core, up' })).toBeNull();
    expect(screen.queryByTestId('weathermap-node-tooltip')).toBeNull();
  });

  test('a focused stop that stays keeps its ring and tooltip through a redraw', async () => {
    const { rerender } = render(<WeathermapPanel {...panelProps()} />);
    const stop = target(/^Core to Edge/);
    await focus(stop);
    await rerenderWith(rerender, a11yMap());
    expect(document.activeElement).toBe(stop);
    expect(screen.getByTestId('weathermap-link-tooltip')).toBeInTheDocument();
    expect(screen.getByTestId('weathermap-link-focus-ring')).toBeInTheDocument();
  });
});

describe('what the mouse, edit mode and Export SVG see is unchanged', () => {
  test('hover still opens the tooltip at the cursor and draws no focus ring', () => {
    render(<WeathermapPanel {...panelProps()} />);
    const line = screen.getAllByTestId('link')[0].querySelector('polyline')!;
    fireEvent.mouseMove(line, { clientX: 100, clientY: 150 });
    const tooltip = screen.getByTestId('weathermap-link-tooltip');
    expect(tooltip.style.left).toBe('114px');
    expect(tooltip.style.top).toBe('140px');
    expect(screen.queryByTestId('weathermap-link-focus-ring')).not.toBeInTheDocument();
    fireEvent.mouseOut(line);
    expect(screen.queryByTestId('weathermap-link-tooltip')).not.toBeInTheDocument();
  });

  test('the focus targets take no pointer events, so clicks and hovers reach the map as before', () => {
    render(<WeathermapPanel {...panelProps()} />);
    expect(screen.getByTestId('weathermap-a11y-layer')).toHaveAttribute('pointer-events', 'none');
  });

  test('edit mode has no focus targets; its waypoint handles are untouched', () => {
    getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    render(<WeathermapPanel {...panelProps()} />);
    expect(screen.queryByTestId('weathermap-a11y-layer')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    // ...and the drawing stays exposed as before.
    expect(screen.getByRole('group').querySelector('[aria-hidden]')).toBeNull();
  });

  test('Export SVG leaves out the map role, its name and any focus markup', async () => {
    getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    const wm = a11yMap();
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    // The live map is named in edit mode too.
    expect(container.querySelector('svg[id^="nw-"]')).toHaveAttribute('role', 'group');

    (URL as unknown as { createObjectURL: unknown }).createObjectURL = jest.fn(() => 'blob:mock');
    let exported = '';
    const RealBlob = global.Blob;
    const blobSpy = jest.spyOn(global, 'Blob').mockImplementation((parts?: BlobPart[], opts?: BlobPropertyBag) => {
      exported = ((parts ?? []) as string[]).join('');
      return new RealBlob(parts, opts);
    });
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<ExportForm {...({ value: wm, onChange: jest.fn() } as unknown as StandardEditorProps<Weathermap>)} />);
    await act(async () => {
      fireEvent.click(screen.getByText('Export SVG'));
      await new Promise((r) => setTimeout(r, 0));
    });
    blobSpy.mockRestore();

    expect(exported).toContain('<svg');
    expect(exported).not.toMatch(/role=|aria-|tabindex|data-wm-a11y/);
    // The live map keeps its name: only the copy was stripped.
    expect(container.querySelector('svg[id^="nw-"]')).toHaveAttribute('aria-label');
  });
});
