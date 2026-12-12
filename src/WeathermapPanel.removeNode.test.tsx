// Removing a node while the map is open in the panel editor. On the WAN demo,
// Remove Node on CORE-A crashed the panel: "Cannot read properties of
// undefined (reading 'isConnection')".
//
// The panel rebuilds its drawn nodes and links during render when the options
// change. The links were rebuilt in the same pass as the nodes, but from the
// node list being replaced, so each link kept its ends' OLD indexes. React
// then re-ran the render with the new, shorter node list and those links: a
// link to a node after the removed one pointed one past it, and a link to the
// last node pointed past the end of the array.
//
// The editor here is the panel and the real NodeForm sharing one options
// object, the way Grafana's panel editor wires them, so Delete Node and
// Clear All run exactly as a user clicks and confirms them.
import React, { useState } from 'react';
import fs from 'fs';
import path from 'path';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps, StandardEditorProps } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { NodeForm } from './forms/NodeForm';
import { Anchor, Link, Node, SimpleOptions, Weathermap } from './types';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from './utils';
import { getData, theme } from './testData';
import { confirmDelete } from './test/confirmDelete';

let getSearchSpy: jest.SpyInstance | undefined;
let panelErrors: string[] = [];

beforeEach(() => {
  panelErrors = [];
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
});
afterEach(() => {
  getSearchSpy?.mockRestore();
});

// Grafana shows a panel that throws as a failed panel. This boundary does the
// same, and records the error so a test can say which one it was.
class PanelBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    panelErrors.push(String(error));
  }
  render() {
    return this.state.failed ? <div>panel crashed</div> : this.props.children;
  }
}

// The options as the editor last saved them.
let current: Weathermap;

const Editor = ({ initial }: { initial: Weathermap }) => {
  const [wm, setWmState] = useState(initial);
  const setWm = (next: Weathermap) => {
    current = next;
    setWmState(next);
  };
  const timeRange = getDefaultRelativeTimeRange();
  const panelProps = {
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 800,
    height: 600,
    fieldConfig: {},
    renderCounter: 1,
    title: 'T',
    eventBus: {},
    onOptionsChange: (o: SimpleOptions) => setWm(o.weathermap),
  } as unknown as PanelProps<SimpleOptions>;
  const editorProps = {
    value: wm,
    onChange: setWm,
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return (
    <>
      <PanelBoundary>
        <WeathermapPanel {...panelProps} />
      </PanelBoundary>
      <NodeForm {...editorProps} />
    </>
  );
};

const renderEditor = (initial: Weathermap) => {
  current = initial;
  return render(<Editor initial={initial} />);
};

// Pick a node in the editor's node picker, then press Delete Node and confirm.
const removeNode = async (label: string) => {
  fireEvent.keyDown(screen.getAllByRole('combobox')[0], { key: 'ArrowDown' });
  // The label shows on the map too; click the picker's option.
  const option = (await screen.findAllByText(label)).find((el) => el.closest('[role="option"]'));
  fireEvent.click(option!);
  fireEvent.click(screen.getByRole('button', { name: 'Delete Node' }));
  await confirmDelete();
};

// The drawn map: its device labels (a VIA's label shows in edit mode too, so
// VIAs are left out) and how many link segments it draws.
const drawnLabels = () =>
  Array.from(document.querySelectorAll('svg text'))
    .map((t) => t.textContent ?? '')
    .filter((t) => current.nodes.some((n) => !n.isConnection && n.label !== '' && n.label === t));
const drawnLinks = () => screen.queryAllByTestId('link').length;

const link = (a: Node, z: Node, id: string): Link => ({ ...generateBasicLink([a, z]), id });

// A, B, C, VIA, D. A links to B and C; C reaches D through the VIA, which is
// the LAST node, as in the WAN demo where the VIA to SITE-NYC is saved last.
const chainLast = () => {
  const wm = getData(theme);
  wm.links = [];
  const [a, b] = wm.nodes;
  const c = generateBasicNode('Node C', [200, 450], theme);
  const d = generateBasicNode('Node D', [600, 450], theme);
  const via = { ...generateBasicNode('V1', [400, 450], theme), isConnection: true };
  via.anchors[Anchor.Center].numLinks = 2;
  wm.nodes.push(c, d, via);
  wm.links.push(link(a, b, 'a-b'), link(a, c, 'a-c'), link(c, via, 'c-v1'), link(via, d, 'v1-d'));
  return handleVersionedStateUpdates(wm, theme);
};

describe('Remove Node in the editor', () => {
  test('the WAN demo: removing CORE-A, whose links reach later nodes, does not crash the panel', async () => {
    // The demo map as provisioned: CORE-A first, the VIA to SITE-NYC last.
    const dashboard = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', 'testing', 'grafana', 'dashboards', 'wm-wan-utilization.json'), 'utf8')
    );
    const wm: Weathermap = handleVersionedStateUpdates(dashboard.panels[0].options.weathermap, theme);
    expect(wm.nodes[0].label).toBe('CORE-A');
    expect(wm.nodes[wm.nodes.length - 1].isConnection).toBe(true);
    renderEditor(wm);
    const before = drawnLinks();

    await removeNode('CORE-A');

    expect(panelErrors).toEqual([]);
    expect(current.nodes.map((n) => n.label)).not.toContain('CORE-A');
    expect(drawnLabels()).not.toContain('CORE-A');
    expect(drawnLabels()).toContain('SITE-NYC');
    // CORE-A's three links (two to CORE-B, one to EDGE-1) went with it.
    expect(drawnLinks()).toBe(before - 3);
  });

  test('removing the first node keeps every other link drawn between its own nodes', async () => {
    renderEditor(chainLast());
    expect(drawnLinks()).toBe(4);

    await removeNode('Node A');

    expect(panelErrors).toEqual([]);
    expect(drawnLabels().sort()).toEqual(['Node B', 'Node C', 'Node D']);
    expect(drawnLinks()).toBe(2);
    // Each remaining segment starts at its own A node. Built against the old
    // node list, a link's ends would be read one node off.
    const cPos = current.nodes.find((n) => n.label === 'Node C')!.position;
    const first = screen.getAllByTestId('link')[0].querySelector('polyline')!;
    const [x] = first
      .getAttribute('points')!
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    expect(Math.abs(x - cPos[0])).toBeLessThan(60);
  });

  test('removing a node in the middle of the list, with links to the last node', async () => {
    renderEditor(chainLast());

    await removeNode('Node B');

    expect(panelErrors).toEqual([]);
    expect(drawnLabels().sort()).toEqual(['Node A', 'Node C', 'Node D']);
    expect(drawnLinks()).toBe(3);
  });

  test('removing the last node', async () => {
    const wm = chainLast();
    // Move D to the end so it is the last node.
    wm.nodes.push(wm.nodes.splice(3, 1)[0]);
    renderEditor(wm);

    await removeNode('Node D');

    expect(panelErrors).toEqual([]);
    expect(drawnLabels().sort()).toEqual(['Node A', 'Node B', 'Node C']);
    expect(drawnLinks()).toBe(3);
  });

  test('removing a VIA in the middle of a chain, with nodes saved after it', async () => {
    // A -> V1 -> V2 -> D, and B -> E with E saved last. Removing V1 takes
    // A-V1 and V1-V2 with it and leaves V2-D, a segment that starts at a VIA.
    const wm = getData(theme);
    wm.links = [];
    const [a, b] = wm.nodes;
    const v1 = { ...generateBasicNode('V1', [300, 200], theme), isConnection: true };
    const v2 = { ...generateBasicNode('V2', [400, 200], theme), isConnection: true };
    const d = generateBasicNode('Node D', [500, 300], theme);
    const e = generateBasicNode('Node E', [500, 450], theme);
    [v1, v2].forEach((v) => (v.anchors[Anchor.Center].numLinks = 2));
    wm.nodes.push(v1, v2, d, e);
    wm.links.push(link(a, v1, 'a-v1'), link(v1, v2, 'v1-v2'), link(v2, d, 'v2-d'), link(b, e, 'b-e'));
    renderEditor(handleVersionedStateUpdates(wm, theme));
    // V2 is left without an input link, which the panel reports once (#512).
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      await removeNode('V1');

      expect(panelErrors).toEqual([]);
      expect(current.nodes.map((n) => n.label)).toEqual(['Node A', 'Node B', 'V2', 'Node D', 'Node E']);
      expect(drawnLinks()).toBe(2);
      expect(warn.mock.calls).toEqual([['Connection node "V2" missing input connection.']]);
    } finally {
      warn.mockRestore();
    }
  });

  test('Clear All', async () => {
    renderEditor(chainLast());

    fireEvent.click(screen.getByRole('button', { name: /Clear All/ }));
    await confirmDelete();

    expect(panelErrors).toEqual([]);
    expect(current.nodes).toEqual([]);
    expect(drawnLinks()).toBe(0);
  });
});

// The panel's own VIA removal (right-click a VIA in edit mode) changes the
// node list the same way.
test('right-clicking a VIA saved before other linked nodes removes it without a crash', async () => {
  const wm = getData(theme);
  wm.links = [];
  const [a, b] = wm.nodes;
  const via = { ...generateBasicNode('V1', [300, 200], theme), isConnection: true };
  via.anchors[Anchor.Center].numLinks = 2;
  const c = generateBasicNode('Node C', [200, 450], theme);
  const d = generateBasicNode('Node D', [500, 450], theme);
  // The VIA is saved before C and D, so removing it shifts them.
  wm.nodes.splice(1, 0, via);
  wm.nodes.push(c, d);
  wm.links.push(link(a, via, 'a-v1'), link(via, b, 'v1-b'), link(c, d, 'c-d'));
  renderEditor(handleVersionedStateUpdates(wm, theme));

  await act(async () => {
    fireEvent.contextMenu(screen.getByText('V1', { selector: 'svg text' }).closest('g')!);
  });

  expect(panelErrors).toEqual([]);
  expect(current.nodes.map((n) => n.label)).toEqual(['Node A', 'Node B', 'Node C', 'Node D']);
  // A-V1 and V1-B merged back into one A-B link; C-D unchanged.
  expect(drawnLinks()).toBe(2);
});

// #576: the editor's node selection belongs to nodes, not to list positions.
// It was matched by each drawn node's index, so after an earlier node was
// removed the highlight moved to the next node, a drag moved the selected node
// on screen without saving it, and saved the node now at its old position
// instead (snapped, with the grid on).
describe('the node selection follows the nodes when the list changes (#576)', () => {
  // A and B from getData, then C and D. D sits off the grid, so writing its
  // position back snapped would change it.
  const fourNodes = (grid = false) => {
    const wm = getData(theme);
    wm.links = [];
    wm.nodes.push(generateBasicNode('Node C', [200, 450], theme), generateBasicNode('Node D', [603, 457], theme));
    const map = handleVersionedStateUpdates(wm, theme);
    map.settings.panel.grid = { ...map.settings.panel.grid, enabled: grid, size: 10 };
    return map;
  };
  const group = (label: string) => screen.getByText(label, { selector: 'svg text' }).closest('g')!;
  // A selected node is outlined in its font color, as #225 pins.
  const isSelected = (label: string) =>
    group(label).querySelector('rect')!.getAttribute('stroke') === fourNodes().nodes[0].colors.font;
  const position = (label: string) => current.nodes.find((n) => n.label === label)!.position;
  const drag = (label: string) => {
    fireEvent.mouseDown(group(label), { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 140, clientY: 130 });
    fireEvent.mouseUp(document, { clientX: 140, clientY: 130 });
  };

  test('select C, remove A, drag B: B and C move and are saved, D stays', async () => {
    renderEditor(fourNodes());
    fireEvent.click(group('Node C'), { ctrlKey: true });
    expect(isSelected('Node C')).toBe(true);
    const before = { B: [...position('Node B')], C: [...position('Node C')], D: [...position('Node D')] };

    await removeNode('Node A');

    expect(isSelected('Node C')).toBe(true);
    expect(isSelected('Node D')).toBe(false);

    drag('Node B');

    const delta = (label: string, was: number[]) => [position(label)[0] - was[0], position(label)[1] - was[1]];
    const moved = delta('Node B', before.B);
    expect(moved).not.toEqual([0, 0]);
    expect(delta('Node C', before.C)).toEqual(moved);
    expect(position('Node D')).toEqual(before.D);
  });

  test('with the grid on, the selected node snaps with the drag and the node now at its position is not written back', async () => {
    // C sits off the grid too, so a snap shows, and links to D, so its link
    // end shows where the panel draws C during the drag.
    const map = fourNodes(true);
    const [, , c, d] = map.nodes;
    c.position = [203, 447];
    c.anchors[Anchor.Right].numLinks = 1;
    d.anchors[Anchor.Left].numLinks = 1;
    map.links = [link(c, d, 'c-d')];
    renderEditor(map);
    fireEvent.click(group('Node C'), { ctrlKey: true });

    await removeNode('Node A');

    // Where C is drawn, and where its link to D starts, as numbers.
    const translate = (label: string) => (group(label).getAttribute('transform') ?? '').match(/-?[\d.]+/g)!.map(Number);
    const linkStart = () =>
      screen
        .getByTestId('link')
        .querySelector('polyline')!
        .getAttribute('points')!
        .split(/[\s,]+/)
        .slice(0, 2)
        .map(Number);
    const offset = () => [linkStart()[0] - translate('Node C')[0], linkStart()[1] - translate('Node C')[1]];
    const atRest = offset();
    expect(translate('Node C')).toEqual([203, 447]);

    // B is dragged; C moves with it as part of the selection.
    fireEvent.mouseDown(group('Node B'), { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 140, clientY: 130 });

    // While the group moves, C is drawn on the grid, as the dragged node is,
    // and its link end moves with it.
    const [x, y] = translate('Node C');
    expect([x, y]).not.toEqual([203, 447]);
    expect([x % 10, y % 10]).toEqual([0, 0]);
    expect(offset()).toEqual(atRest);

    fireEvent.mouseUp(document, { clientX: 140, clientY: 130 });

    // C is saved where it was drawn; D was never selected or dragged, so its
    // off-grid position is kept.
    expect(position('Node C')).toEqual([x, y]);
    expect(position('Node D')).toEqual([603, 457]);
  });

  test('removing a selected node drops it from the selection', async () => {
    renderEditor(fourNodes());
    fireEvent.click(group('Node C'), { ctrlKey: true });

    await removeNode('Node C');

    // D takes C's place in the list, but not its selection.
    expect(isSelected('Node D')).toBe(false);
    const before = [...position('Node D')];
    drag('Node B');
    expect(position('Node D')).toEqual(before);
  });
});

// The selection keeps node ids only while those nodes exist: when the map
// comes back with the node (an undo, a dashboard reload), it is not selected
// again.
test('a node removed and restored is not selected again (#576)', () => {
  const wm = getData(theme);
  wm.links = [];
  wm.nodes.push(generateBasicNode('Node C', [200, 450], theme));
  const full = handleVersionedStateUpdates(wm, theme);
  const withoutC: Weathermap = { ...full, nodes: full.nodes.filter((n) => n.label !== 'Node C') };
  const timeRange = getDefaultRelativeTimeRange();
  const props = (weathermap: Weathermap) =>
    ({
      id: 1,
      data: { state: LoadingState.Done, series: [], timeRange },
      timeRange,
      timeZone: getTimeZone(),
      options: { weathermap },
      width: 800,
      height: 600,
      onOptionsChange: jest.fn(),
    }) as unknown as PanelProps<SimpleOptions>;
  const stroke = (label: string) =>
    screen.getByText(label, { selector: 'svg text' }).closest('g')!.querySelector('rect')!.getAttribute('stroke');

  const { rerender } = render(<WeathermapPanel {...props(full)} />);
  fireEvent.click(screen.getByText('Node C', { selector: 'svg text' }).closest('g')!, { ctrlKey: true });
  expect(stroke('Node C')).toBe(full.nodes[0].colors.font);

  rerender(<WeathermapPanel {...props(withoutC)} />);
  rerender(<WeathermapPanel {...props(full)} />);

  expect(stroke('Node C')).not.toBe(full.nodes[0].colors.font);
});
