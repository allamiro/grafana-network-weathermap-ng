// Component-level regression tests for the link query dropdowns (#49, #191):
// the options must stay visually distinguishable with real multi-series data,
// and selecting an option must store the frame's full display name (the
// stored value is what the panel matches series by).
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StandardEditorProps, toDataFrame } from '@grafana/data';
import { LinkForm } from './LinkForm';
import { Anchor, Node, Weathermap } from 'types';
import { addViaToLink, generateBasicLink, generateBasicNode } from 'utils';
import { getData, theme } from '../testData';
import { deepFreeze } from '../test/deepFreeze';
import { openSections, pickOption, richMap, sweepInParts, SWEEP_PART_TIMEOUT } from '../test/editorSweep';
import { cancelDelete, confirmDelete } from '../test/confirmDelete';

const promFrame = (refId: string, displayName: string, fieldName = 'Value') =>
  toDataFrame({
    refId,
    fields: [
      { name: 'Time', values: [1, 2] },
      { name: fieldName, values: [10, 20], config: { displayNameFromDS: displayName } },
    ],
  });

// Simulates one Prometheus rate() query returning several series: same refId,
// same "Value" field, distinct label sets — the #191 scenario.
const MULTI_SERIES = [
  promFrame('A', 'wm_link_bps{device="rtr-1", direction="tx", interface="ge-0/0/1", job="wm", site="dfw"}'),
  promFrame('A', 'wm_link_bps{device="rtr-1", direction="tx", interface="ge-0/0/2", job="wm", site="dfw"}'),
  promFrame('A', 'wm_link_bps{device="rtr-2", direction="tx", interface="ge-0/0/1", job="wm", site="atl"}'),
];

const Harness = ({
  initial,
  onChangeSpy,
  frames,
}: {
  initial: Weathermap;
  onChangeSpy: jest.Mock;
  frames: unknown[];
}) => {
  const [wm, setWm] = useState(initial);
  const props = {
    // Frozen: any in-place mutation of props.value throws (#233); handlers
    // must deliver new state.
    value: deepFreeze(wm),
    onChange: (v: Weathermap) => {
      onChangeSpy(v);
      setWm(v);
    },
    context: { data: frames },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <LinkForm {...props} />;
};

// Open the react-select whose control currently shows the given text (its
// placeholder or selected value): walk up from that text node to the nearest
// ancestor containing a combobox input, then key ArrowDown on it.
const openSelectShowing = (text: string) => {
  const shown = screen.getByText(text);
  let control: HTMLElement | null = shown.parentElement;
  while (control && !control.querySelector('[role="combobox"]')) {
    control = control.parentElement;
  }
  const combobox = control?.querySelector('[role="combobox"]');
  expect(combobox).toBeTruthy();
  fireEvent.keyDown(combobox!, { key: 'ArrowDown' });
};

const selectFirstLink = async () => {
  openSelectShowing('Select a link');
  fireEvent.click(await screen.findByText(/Node A/));
};

test('one query with many series renders distinct A Side Query options (#191)', async () => {
  render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} frames={MULTI_SERIES} />);
  await selectFirstLink();

  openSelectShowing('Select A Side Query');
  const options = await screen.findAllByRole('option');

  expect(options.length).toBe(MULTI_SERIES.length);
  const labels = options.map((o) => o.textContent);
  expect(new Set(labels).size).toBe(labels.length);
  // Every label carries something that tells the series apart.
  expect(labels.filter((l) => l?.includes('ge-0/0/1'))).toHaveLength(2);
});

test('selecting an option stores the full display name, not the label (#191)', async () => {
  const spy = jest.fn();
  render(<Harness initial={getData(theme)} onChangeSpy={spy} frames={MULTI_SERIES} />);
  await selectFirstLink();

  openSelectShowing('Select A Side Query');
  const options = await screen.findAllByRole('option');
  fireEvent.click(options[1]);

  const updated: Weathermap = spy.mock.calls[spy.mock.calls.length - 1][0];
  expect(updated.links[0].sides.A.query).toBe(
    'wm_link_bps{device="rtr-1", direction="tx", interface="ge-0/0/2", job="wm", site="dfw"}'
  );
});

test('short custom legends appear verbatim in the dropdown', async () => {
  const frames = [promFrame('A', 'SW-CORE to BKB-CARPINA'), promFrame('B', 'BKB-CARPINA to SW-CORE')];
  render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} frames={frames} />);
  await selectFirstLink();

  openSelectShowing('Select A Side Query');
  expect(await screen.findByText('SW-CORE to BKB-CARPINA')).toBeInTheDocument();
  expect(screen.getByText('BKB-CARPINA to SW-CORE')).toBeInTheDocument();
});

// Anchor accounting regressions (#202): a self-link counts twice on its
// node's anchor (older releases' Add Link made one on the first node, so saved
// maps can hold it), so removeLink must decrement both endpoint sides
// independently — an else-if between them drifts the count.
describe('link anchor accounting (#202)', () => {
  const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];

  test('removing_self_link_restores_anchor_counts', async () => {
    const initial = getData(theme);
    const node = initial.nodes[0];
    const before = node.anchors[Anchor.Center].numLinks;
    const [template] = initial.links;
    initial.links.push({
      ...template,
      id: 'self-link',
      nodes: [node, node],
      sides: { A: { ...template.sides.A, anchor: Anchor.Center }, Z: { ...template.sides.Z, anchor: Anchor.Center } },
    });
    node.anchors[Anchor.Center].numLinks = before + 2;
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    openSelectShowing('Select a link');
    fireEvent.click(await screen.findByText('Node A <> Node A'));

    fireEvent.click(screen.getByRole('button', { name: /Delete Link/ }));
    await confirmDelete();
    expect(lastValue(spy).nodes[0].anchors[Anchor.Center].numLinks).toBe(before);
  });

  test('removing a self-link from an already-drifted map clamps at 0', async () => {
    // A saved map hit by the old else-if bug can hold a self-link while the
    // anchor count already reads 0; removal must not push it negative.
    const initial = getData(theme);
    const node = initial.nodes[0];
    const selfLink = initial.links[0];
    selfLink.nodes = [node, node];
    selfLink.sides.A.anchor = Anchor.Center;
    selfLink.sides.Z.anchor = Anchor.Center;
    initial.links = [selfLink];
    node.anchors[Anchor.Center].numLinks = 0;

    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    openSelectShowing('Select a link');
    fireEvent.click(await screen.findByText('Node A <> Node A'));

    fireEvent.click(screen.getByRole('button', { name: /Delete Link/ }));
    await confirmDelete();
    const updated = lastValue(spy);
    expect(updated.links).toHaveLength(0);
    expect(updated.nodes[0].anchors[Anchor.Center].numLinks).toBe(0);
  });

  test('removing a normal two-node link decrements each endpoint once', async () => {
    const initial = getData(theme);
    const linkToRemove = initial.links[0];
    const anchorA = linkToRemove.sides.A.anchor;
    const anchorZ = linkToRemove.sides.Z.anchor;
    const idA = linkToRemove.nodes[0].id;
    const idZ = linkToRemove.nodes[1].id;
    expect(idA).not.toBe(idZ);
    const beforeA = initial.nodes.find((n) => n.id === idA)!.anchors[anchorA].numLinks;
    const beforeZ = initial.nodes.find((n) => n.id === idZ)!.anchors[anchorZ].numLinks;

    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    await selectFirstLink();

    fireEvent.click(screen.getByRole('button', { name: /Delete Link/ }));
    await confirmDelete();
    const updated = lastValue(spy);
    expect(updated.nodes.find((n) => n.id === idA)!.anchors[anchorA].numLinks).toBe(beforeA - 1);
    expect(updated.nodes.find((n) => n.id === idZ)!.anchors[anchorZ].numLinks).toBe(beforeZ - 1);
  });
});

// #200: clearing the bandwidth input must not write NaN into link options.
// UX review: Add Link made a self-link ("Node A <> Node A") on the first
// node. A new link goes from the selected (else the last) node to the next
// one, never to itself (the node editor's selection is covered in
// WeathermapBuilder.test.tsx).
describe('Add Link', () => {
  const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
  const threeNodes = () => {
    const wm = getData(theme); // Node A, Node B and the A-B link
    wm.nodes.push(generateBasicNode('Node C', [300, 450], theme));
    return wm;
  };

  test('goes from the last node to the next one it is not linked to yet, never a self-link', () => {
    const initial = threeNodes();
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    fireEvent.click(screen.getByRole('button', { name: /Add Link/ }));

    const updated = lastValue(spy);
    const added = updated.links[updated.links.length - 1];
    expect(added.nodes.map((n) => n.label)).toEqual(['Node C', 'Node A']);
    // One end on each node's center anchor.
    const center = (label: string, wm: Weathermap) => wm.nodes.find((n) => n.label === label)!.anchors[Anchor.Center];
    expect(center('Node C', updated).numLinks).toBe(center('Node C', initial).numLinks + 1);
    expect(center('Node A', updated).numLinks).toBe(center('Node A', initial).numLinks + 1);
    expect(center('Node B', updated).numLinks).toBe(center('Node B', initial).numLinks);
  });

  // A saved position that can't be read stays as saved (#339, #654), and the
  // panel draws the node at 0 (finitePosition). Add Link read position[0] of
  // it and threw.
  test('reads a node whose saved position is null where the panel draws it, and keeps the saved value', () => {
    const initial = threeNodes();
    (initial.nodes[0] as unknown as { position: unknown }).position = null; // Node A, drawn at (0, 0)
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    fireEvent.click(screen.getByRole('button', { name: /Add Link/ }));

    const updated = lastValue(spy);
    // From Node C (300, 450), Node B (400, 300) is nearer than Node A at (0, 0).
    expect(updated.links[updated.links.length - 1].nodes.map((n) => n.label)).toEqual(['Node C', 'Node B']);
    expect(updated.nodes[0].position).toBeNull();
  });

  test('with a single node it adds nothing', () => {
    const initial = getData(theme);
    initial.nodes = initial.nodes.slice(0, 1);
    initial.links = [];
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    fireEvent.click(screen.getByRole('button', { name: /Add Link/ }));
    expect(spy).not.toHaveBeenCalled();
  });
});

// A node position that can't be read is kept as saved (#339, #589) and the
// panel draws the node at its finite copy (finitePosition). Add Waypoint
// found no position for such an end and silently did nothing.
describe('Add Waypoint on a link whose end node has no readable position', () => {
  test.each([
    ['null', null],
    ['missing', undefined],
  ])('at %s, it adds a waypoint midway between the ends as drawn', async (_, position) => {
    const initial = getData(theme); // Node A (200, 300) - Node B (400, 300)
    for (const node of [initial.nodes[0], initial.links[0].nodes[0]]) {
      (node as unknown as { position: unknown }).position = position;
    }
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    await selectFirstLink();
    fireEvent.click(screen.getByRole('button', { name: /Add Waypoint/ }));

    expect(spy).toHaveBeenCalledTimes(1);
    const updated: Weathermap = spy.mock.calls[0][0];
    // Node A is drawn at (0, 0).
    expect(updated.links[0].waypoints).toEqual([{ x: 200, y: 150 }]);
    expect(updated.nodes[0].position).toBe(position);
  });

  // The link's own copies of its nodes go stale once a node is dragged; the
  // link is drawn to the nodes themselves.
  test('it reads each end where the node is drawn, not the link’s stale copy of it', async () => {
    const initial = getData(theme);
    const [a, b] = initial.links[0].nodes;
    initial.links[0].nodes = [structuredClone(a), structuredClone(b)]; // link copies at (200, 300), (400, 300)
    (initial.nodes[0] as unknown as { position: unknown }).position = null; // drawn at (0, 0)
    initial.nodes[1].position = [400, 100];
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    await selectFirstLink();
    fireEvent.click(screen.getByRole('button', { name: /Add Waypoint/ }));
    expect(spy.mock.calls[0][0].links[0].waypoints).toEqual([{ x: 200, y: 50 }]);
  });

  test('a link with no node at one end gets no waypoint', async () => {
    const initial = getData(theme);
    initial.links[0].nodes = [initial.links[0].nodes[0], undefined as unknown as Node];
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    await selectFirstLink();
    fireEvent.click(screen.getByRole('button', { name: /Add Waypoint/ }));
    expect(spy).not.toHaveBeenCalled();
  });

  test('a link whose ends read keeps its waypoint at the midpoint (control)', async () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} frames={[]} />);
    await selectFirstLink();
    fireEvent.click(screen.getByRole('button', { name: /Add Waypoint/ }));
    expect(spy.mock.calls[0][0].links[0].waypoints).toEqual([{ x: 300, y: 300 }]);
  });
});

describe('number inputs do not store NaN (#200)', () => {
  const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];

  test('clearing the A-side bandwidth keeps the previous value', async () => {
    const initial = getData(theme);
    initial.links[0].sides.A.bandwidth = 1000;
    const spy = jest.fn();
    const { container } = render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    await selectFirstLink();

    const bandwidth = container.querySelector('input[name="Abandwidth"]')!;
    fireEvent.change(bandwidth, { target: { value: '' } });

    expect(lastValue(spy).links[0].sides.A.bandwidth).toBe(1000);

    fireEvent.change(bandwidth, { target: { value: '0' } });
    expect(lastValue(spy).links[0].sides.A.bandwidth).toBe(0);
  });

  test('link offset treats blank and invalid input as unset', async () => {
    const initial = getData(theme);
    initial.links[0].linkOffset = 5;
    const spy = jest.fn();
    const { container } = render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    await selectFirstLink();

    const offset = Array.from(container.querySelectorAll('input[type="number"]')).find(
      (el) => (el as HTMLInputElement).placeholder === '0'
    )!;
    fireEvent.change(offset, { target: { value: '' } });
    expect(lastValue(spy).links[0].linkOffset).toBeUndefined();

    fireEvent.change(offset, { target: { value: '12' } });
    expect(lastValue(spy).links[0].linkOffset).toBe(12);
  });
});

test('link status controls are available for every link (#273)', async () => {
  render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} frames={MULTI_SERIES} />);
  await selectFirstLink();

  // The full down-state configuration ships with the editor: status query,
  // down color, and blink — nothing depends on hand-edited JSON.
  expect(screen.getByText('Link Status')).not.toBeNull();
  expect(screen.getByText('Select query (value < 1 = down)')).not.toBeNull();
  expect(screen.getByText('Down Color:')).not.toBeNull();
  expect(screen.getByText('Blink when down')).not.toBeNull();
});

// #49 (8992c88): long Prometheus display names are shown as "refId: metric"
// rather than the full label set. Both names are over the 60-char verbatim
// limit and the field names carry the metric, so the concise form is unique.
test('query dropdown shows the concise refId: metric label for long names (#49)', async () => {
  const frames = [
    promFrame('A', 'node_cpu_seconds_total{mode="idle",instance="host-1:9100",job="node"}', 'node_cpu_seconds_total'),
    promFrame(
      'B',
      'node_network_transmit_bytes_total{device="eth0",instance="host-1:9100"}',
      'node_network_transmit_bytes_total'
    ),
  ];
  render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} frames={frames} />);
  await selectFirstLink();

  openSelectShowing('Select A Side Query');
  const options = await screen.findAllByRole('option');
  expect(options.map((o) => o.textContent)).toEqual([
    'A: node_cpu_seconds_total',
    'B: node_network_transmit_bytes_total',
  ]);
});

// #42/#46 (da46e76): the query and bandwidth menus render in a portal on
// document.body. Rendered inline they were clipped by the options pane.
// Grafana UI 11.6 already defaults menuShouldPortal to true, so dropping the
// prop alone passes today; this fails if portalling is turned off
// (menuShouldPortal={false}) or Grafana's default changes.
test.each(['Select A Side Query', 'Select Bandwidth'])(
  'the "%s" menu portals out of the form (#42, #46)',
  async (placeholder) => {
    const { container } = render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} frames={MULTI_SERIES} />);
    await selectFirstLink();

    // Both sides show a 'Select Bandwidth' placeholder; open the A side's.
    const shown = screen.getAllByText(placeholder)[0];
    let control: HTMLElement | null = shown.parentElement;
    while (control && !control.querySelector('[role="combobox"]')) {
      control = control.parentElement;
    }
    fireEvent.keyDown(control!.querySelector('[role="combobox"]')!, { key: 'ArrowDown' });
    const options = await screen.findAllByRole('option');

    expect(options).toHaveLength(MULTI_SERIES.length);
    expect(container.contains(options[0])).toBe(false);
    expect(document.body.contains(options[0])).toBe(true);
  }
);

// #233 (d96e5a6): changing an anchor must clone before writing. The Harness
// deep-freezes props.value, so an in-place write throws and nothing is saved.
test('changing the A-side anchor updates the link and moves the anchor count (#233)', async () => {
  const initial = getData(theme);
  // getData: link 0 runs from Node A's Right anchor (1 link) to Node B's Left.
  expect(initial.links[0].sides.A.anchor).toBe(Anchor.Right);
  expect(initial.nodes[0].anchors[Anchor.Right].numLinks).toBe(1);
  expect(initial.nodes[0].anchors[Anchor.Top].numLinks).toBe(0);
  const spy = jest.fn();
  render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
  await selectFirstLink();

  // The A side's anchor Select shows 'Right' (the Z side's shows 'Left').
  openSelectShowing('Right');
  fireEvent.click(await screen.findByRole('option', { name: 'Top' }));

  expect(spy).toHaveBeenCalledTimes(1);
  const updated: Weathermap = spy.mock.calls[0][0];
  expect(updated.links[0].sides.A.anchor).toBe(Anchor.Top);
  expect(updated.nodes[0].anchors[Anchor.Right].numLinks).toBe(0);
  expect(updated.nodes[0].anchors[Anchor.Top].numLinks).toBe(1);
});

// #133 refused an unsafe dashboard URL by saving '' on every keystroke, which
// erased the field mid-typing (#722). The field keeps the text, marks it
// invalid and says why; the panel sanitizes it where the link is opened
// (WeathermapPanel.hostile.test.tsx).
test('a link dashboard URL keeps what is typed, and says when the panel will not use it (#133, #722)', async () => {
  const spy = jest.fn();
  const { container } = render(<Harness initial={getData(theme)} onChangeSpy={spy} frames={[]} />);
  await selectFirstLink();
  const lastValue = (): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];

  const input = container.querySelector('input[name="AdashboardLink"]')!;
  for (const typed of ['localhost:3000/d/x', 'javascript:alert(1)', 'data:text/html,hi', '//evil.example/x']) {
    fireEvent.change(input, { target: { value: typed } });
    expect(lastValue().links[0].sides.A.dashboardLink).toBe(typed);
    expect(input).toHaveValue(typed);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Use an http(s) address or a path such as /d/abc.');
  }

  fireEvent.change(input, { target: { value: 'https://grafana.example/d/x' } });
  expect(lastValue().links[0].sides.A.dashboardLink).toBe('https://grafana.example/d/x');
  expect(input).not.toHaveAttribute('aria-invalid');
  expect(screen.queryByText(/^Use an http\(s\) address/)).toBeNull();
});

// #392: hand-edited or partially provisioned dashboards can carry links with
// a missing endpoint. The editor must still render, let the link be picked,
// and remove it, so the dashboard can be repaired from the UI.
describe('partial saved links (#392)', () => {
  const withPartialLinks = () => {
    const wm = getData(theme);
    const base = wm.links[0];
    const partial = (id: string, nodes: unknown[]) =>
      ({ ...JSON.parse(JSON.stringify(base)), id, nodes }) as Weathermap['links'][number];
    wm.links.push(partial('no-endpoints', []), partial('one-endpoint', [wm.nodes[0]]));
    return wm;
  };

  test('the editor renders with partial links in the map', () => {
    render(<Harness initial={withPartialLinks()} onChangeSpy={jest.fn()} frames={[]} />);
    expect(screen.getByRole('button', { name: /Add Link/ })).toBeInTheDocument();
  });

  test('a one-endpoint link can be selected and removed', async () => {
    const spy = jest.fn();
    render(<Harness initial={withPartialLinks()} onChangeSpy={spy} frames={[]} />);
    openSelectShowing('Select a link');
    fireEvent.click(await screen.findByText('Node A <> No node'));
    fireEvent.click(screen.getByRole('button', { name: /Delete Link/ }));
    await confirmDelete();

    const next: Weathermap = spy.mock.calls[spy.mock.calls.length - 1][0];
    expect(next.links.map((l) => l.id)).toEqual([getData(theme).links[0].id, 'no-endpoints']);
  });

  const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
  // Open the react-select that currently shows `text` (value or placeholder).
  const openSelectAt = (text: string) => {
    let control: HTMLElement | null = screen.getByText(text).parentElement;
    while (control && !control.querySelector('[role="combobox"]')) {
      control = control.parentElement;
    }
    fireEvent.keyDown(control!.querySelector('[role="combobox"]')!, { key: 'ArrowDown' });
  };

  test('a one-endpoint link is repaired by picking its missing Z endpoint', async () => {
    const spy = jest.fn();
    const initial = withPartialLinks();
    const zAnchor = initial.links[0].sides.Z.anchor;
    const before = initial.nodes[1].anchors[zAnchor].numLinks;
    render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    openSelectShowing('Select a link');
    fireEvent.click(await screen.findByText('Node A <> No node'));
    // The missing Z endpoint shows the side picker's placeholder.
    openSelectAt('Select Z Side');
    fireEvent.click((await screen.findAllByRole('option')).find((o) => o.textContent === 'Node B')!);

    const repaired = lastValue(spy).links.find((l) => l.id === 'one-endpoint')!;
    expect(repaired.nodes.map((n) => n.label)).toEqual(['Node A', 'Node B']);
    expect(lastValue(spy).nodes[1].anchors[zAnchor].numLinks).toBe(before + 1);
  });

  test('a link with no nodes array can be selected and given an endpoint', async () => {
    const spy = jest.fn();
    const initial = getData(theme);
    const noNodes = { ...JSON.parse(JSON.stringify(initial.links[0])), id: 'no-nodes' };
    delete noNodes.nodes;
    initial.links.push(noNodes);
    const aAnchor = initial.links[0].sides.A.anchor;
    const before = initial.nodes[0].anchors[aAnchor].numLinks;
    render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    openSelectShowing('Select a link');
    // Its picker label is empty: it has no endpoints to name.
    fireEvent.click((await screen.findAllByRole('option')).find((o) => o.textContent === '')!);
    openSelectAt('Select A Side');
    fireEvent.click((await screen.findAllByRole('option')).find((o) => o.textContent === 'Node A')!);

    const repaired = lastValue(spy).links.find((l) => l.id === 'no-nodes')!;
    expect(repaired.nodes.map((n) => n?.label)).toEqual(['Node A']);
    expect(lastValue(spy).nodes[0].anchors[aAnchor].numLinks).toBe(before + 1);
  });

  test('removing a link whose anchor is out of range does not crash', async () => {
    const spy = jest.fn();
    const initial = getData(theme);
    const bad = { ...JSON.parse(JSON.stringify(initial.links[0])), id: 'bad-anchor' };
    bad.nodes = [initial.nodes[1], initial.nodes[0]]; // "Node B <> Node A"
    bad.sides.A.anchor = 99;
    initial.links.push(bad);
    render(<Harness initial={initial} onChangeSpy={spy} frames={[]} />);
    openSelectShowing('Select a link');
    fireEvent.click(await screen.findByText('Node B <> Node A'));
    fireEvent.click(screen.getByRole('button', { name: /Delete Link/ }));
    await confirmDelete();

    expect(lastValue(spy).links.map((l) => l.id)).toEqual([initial.links[0].id]);
  });
});

// UX review: with fewer than two nodes Add Link threw (with none) or made a
// self-link (with one), and nothing on screen said why. It now waits for two
// nodes and says so.
describe('Add Link needs two nodes', () => {
  test.each([0, 1])('with %i nodes it is disabled, explains why, and adds nothing', async (count) => {
    const wm = getData(theme);
    wm.nodes = wm.nodes.slice(0, count);
    wm.links = [];
    const spy = jest.fn();
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => {
      errors.push(e.error);
      e.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      render(<Harness initial={wm} onChangeSpy={spy} frames={[]} />);
      const add = screen.getByRole('button', { name: /Add Link/ });
      expect(add).toBeDisabled();

      fireEvent.click(add);
      expect(spy).not.toHaveBeenCalled();
      expect(errors).toEqual([]);

      // A disabled button gets no hover or focus on any Grafana version, so
      // the reason is on a focusable wrapper around it.
      const reason = screen.getByTestId('nwm-add-link-disabled');
      expect(reason).toContainElement(add);
      expect(reason).toHaveAttribute('tabindex', '0');
      fireEvent.mouseEnter(reason);
      expect(await screen.findByText('A link needs two nodes')).toBeInTheDocument();
    } finally {
      window.removeEventListener('error', onError);
    }
  });

  test('with two nodes it adds a link (control)', () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} frames={[]} />);
    const add = screen.getByRole('button', { name: /Add Link/ });
    expect(add).toBeEnabled();
    expect(screen.queryByTestId('nwm-add-link-disabled')).toBeNull();
    fireEvent.click(add);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].links).toHaveLength(2);
  });
});

// UX review: Clear All deleted every link on one click. It now asks first,
// with the count, and Cancel deletes nothing. A deleted link no longer
// lingers in the link picker.
describe('Clear All links asks first', () => {
  const twoLinks = () => {
    const wm = getData(theme);
    wm.links.push({ ...wm.links[0], id: 'second-link' });
    return wm;
  };

  test('it names how many links go, and Cancel keeps them', async () => {
    const spy = jest.fn();
    render(<Harness initial={twoLinks()} onChangeSpy={spy} frames={[]} />);

    fireEvent.click(screen.getByRole('button', { name: /Clear All/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Clear all links')).toBeInTheDocument();
    expect(within(dialog).getByText('Clear 2 links?')).toBeInTheDocument();
    cancelDelete();
    expect(spy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Clear All/ }));
    await confirmDelete();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].links).toEqual([]);
  });

  test('it has nothing to delete without links', () => {
    const wm = getData(theme);
    wm.links = [];
    render(<Harness initial={wm} onChangeSpy={jest.fn()} frames={[]} />);
    expect(screen.getByRole('button', { name: /Clear All/ })).toBeDisabled();
  });

  test('afterwards the link picker no longer shows the deleted link', async () => {
    render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} frames={[]} />);
    await selectFirstLink();
    expect(screen.getByText('Node A <> Node B')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Clear All/ }));
    await confirmDelete();

    expect(screen.queryByText('Node A <> Node B')).not.toBeInTheDocument();
    expect(screen.getByText('Select a link')).toBeInTheDocument();
  });
});

// UX review: Remove Link deleted the link at once from a full-size red button
// right above Add Link. It is now a small outlined Delete Link that asks first.
// Focus returns to the button after Cancel or Escape, and moves to Add Link
// after the delete.
describe('Delete Link', () => {
  test('names the link, and Cancel keeps it', async () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} frames={[]} />);
    await selectFirstLink();

    fireEvent.click(screen.getByRole('button', { name: /Delete Link/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Delete link')).toBeInTheDocument();
    expect(within(dialog).getByText('Delete the link Node A <> Node B?')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    cancelDelete();
    expect(spy).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: /Delete Link/ })).toHaveFocus());
  });

  test('Escape keeps the link and returns focus to Delete Link', async () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} frames={[]} />);
    await selectFirstLink();
    fireEvent.click(screen.getByRole('button', { name: /Delete Link/ }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(spy).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: /Delete Link/ })).toHaveFocus());
  });

  test('after the delete, focus moves to Add Link', async () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} frames={[]} />);
    await selectFirstLink();
    fireEvent.click(screen.getByRole('button', { name: /Delete Link/ }));
    await confirmDelete();
    expect(spy.mock.calls[0][0].links).toEqual([]);
    await waitFor(() => expect(screen.getByRole('button', { name: /Add Link/ })).toHaveFocus());
  });

  // #552: the picker kept showing a deleted item's name.
  // #702: on a slow machine a timer tick can pass before React removes the
  // dialog. Focus was moved on a 0 ms timer, so it reached Add Link while the
  // dialog still held focus inside itself, and ended on the page body. It
  // now moves once the dialog has left the page. Clear All keeps its button;
  // Delete Link goes with the link.
  test.each([
    ['Clear All', /Clear All/, false],
    ['Delete Link', /Delete Link/, true],
  ])(
    'after %s, focus reaches Add Link even when the dialog closes a timer tick late (#702)',
    async (_, trigger, pick) => {
      const spy = jest.fn();
      render(<Harness initial={getData(theme)} onChangeSpy={spy} frames={[]} />);
      if (pick) {
        await selectFirstLink();
      }
      fireEvent.click(screen.getByRole('button', { name: trigger }));
      jest.useFakeTimers();
      try {
        await act(async () => {
          fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^(Delete|Clear all)$/ }));
          // The dialog's form submits on a promise; then the delete is queued.
          for (let i = 0; i < 20 && !spy.mock.calls.length; i++) {
            await Promise.resolve();
          }
          expect(spy).toHaveBeenCalled();
          // A timer tick passes before React commits the close.
          jest.advanceTimersByTime(1);
        });
        // Then the frames after it (focus restoring runs on animation frames).
        await act(async () => {
          jest.advanceTimersByTime(100);
        });
      } finally {
        jest.useRealTimers();
      }
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(spy.mock.calls[spy.mock.calls.length - 1][0].links).toEqual([]);
      expect(screen.getByRole('button', { name: /Add Link/ })).toHaveFocus();
    }
  );

  test('afterwards the link picker no longer shows the deleted link (#552)', async () => {
    render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} frames={[]} />);
    await selectFirstLink();
    fireEvent.click(screen.getByRole('button', { name: /Delete Link/ }));
    await confirmDelete();
    expect(screen.queryByText('Node A <> Node B')).not.toBeInTheDocument();
    expect(screen.getByText('Select a link')).toBeInTheDocument();
  });

  test('after Clear All links, focus moves to Add Link', async () => {
    render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} frames={[]} />);
    fireEvent.click(screen.getByRole('button', { name: /Clear All/ }));
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clear all' })).toBeInTheDocument();
    await confirmDelete();
    await waitFor(() => expect(screen.getByRole('button', { name: /Add Link/ })).toHaveFocus());
  });
});

// Every control in the form, driven once against a deep-frozen value: none may
// throw, and each onChange must carry a new object that differs from the one
// it replaced (#225, #233). The count is how many controls must deliver a
// change, so a handler that stops calling onChange fails too. The sweep runs
// in parts so each fits its timeout (#621). See src/test/editorSweep.tsx.
describe('every LinkForm control delivers new state without mutating props.value', () => {
  const sweep = sweepInParts(
    {
      Form: LinkForm,
      initial: richMap,
      setup: async () => {
        await pickOption('Select a link', /Node A <> Node B/);
        openSections('Stroke and Arrow');
      },
    },
    4
  );
  test.each(sweep.parts)(
    'controls, part %i of 4',
    async (n) => {
      expect(await sweep.run(n)).toEqual([]);
    },
    SWEEP_PART_TIMEOUT
  );

  test('each control delivers a change, or is one of the known silent ones', () => {
    const { changed, silent } = sweep.totals();
    // Pinned exactly: a control that stops delivering moves into `silent`, a
    // removed one lowers the count, and a new one has to be classified here.
    // The link picker only chooses which link to edit; the section button only expands.
    expect(silent).toEqual(['select "Link to edit"', 'button "Stroke and Arrow"']);
    // 52, plus the Status Value Display Mode and Metric 1 Value Display Mode
    // selects, plus the A and Z second reading selects, the second reading
    // units picker with its clear button and the second reading label (#470),
    // the link's Missing Data Shows As (#568), its Link Name, and its
    // Bandwidth Decimals and Metric 1 Decimals, and Metric 1's Add
    // Value Mapping, the Capacity Label, and Metric 1's Scope
    // (#557), and the link type's Link Type, Line Style and Value Labels
    // selects (#268), and Status Mappings' Add Mapping (#557; its rows are
    // driven in the Status Mappings test below, against the same frozen
    // value), and the Link Role's Primary and Backup (#557; None is the
    // current choice, so clicking it changes nothing).
    expect(changed).toHaveLength(72);
  });
});

// Per-metric Value Display Mode: each tooltip metric and the status query can
// override the panel's mode. "Panel default" saves nothing.
describe('Value Display Mode overrides', () => {
  const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
  const mapWithMetric = () => {
    const wm = getData(theme);
    wm.settings.link.valueMappingMode = 'min';
    wm.links[0].tooltipMetrics = [{ label: 'Span loss', queryA: undefined, queryZ: undefined }];
    return wm;
  };
  const pick = async (ariaLabel: string, option: string) => {
    fireEvent.keyDown(screen.getByLabelText(ariaLabel), { key: 'ArrowDown' });
    const menu = await screen.findByLabelText('Select options menu');
    fireEvent.click(within(menu).getByText(option));
  };

  test('a tooltip metric defaults to the panel mode and saves only a chosen override', async () => {
    const spy = jest.fn();
    render(<Harness initial={mapWithMetric()} onChangeSpy={spy} frames={MULTI_SERIES} />);
    await selectFirstLink();

    expect(screen.getByText('Metric 1 Value Display Mode')).toBeInTheDocument();
    expect(screen.getAllByText('Panel default (Min)')).toHaveLength(2); // metric and status

    await pick('Metric 1 Value Display Mode', 'Max');
    expect(lastValue(spy).links[0].tooltipMetrics![0].valueMappingMode).toBe('max');

    await pick('Metric 1 Value Display Mode', 'Panel default (Min)');
    expect(lastValue(spy).links[0].tooltipMetrics![0]).not.toHaveProperty('valueMappingMode');
  });

  // Grafana's UnitPicker gives its input no id or name up to 12.x, so a
  // label beside it doesn't name it and screen readers read its placeholder.
  test('the Link Units and metric units pickers are named by their labels, not "Choose"', async () => {
    render(<Harness initial={mapWithMetric()} onChangeSpy={jest.fn()} frames={MULTI_SERIES} />);
    await selectFirstLink();
    expect(screen.getByRole('textbox', { name: 'Link Units' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Metric 1 Units' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Choose' })).toBeNull();
  });

  test('the status query has its own override', async () => {
    const spy = jest.fn();
    render(<Harness initial={mapWithMetric()} onChangeSpy={spy} frames={MULTI_SERIES} />);
    await selectFirstLink();

    await pick('Status Value Display Mode', 'Last');
    expect(lastValue(spy).links[0].statusValueMappingMode).toBe('last');
    expect(lastValue(spy).links[0].tooltipMetrics![0]).not.toHaveProperty('valueMappingMode');

    await pick('Status Value Display Mode', 'Panel default (Min)');
    expect(lastValue(spy).links[0]).not.toHaveProperty('statusValueMappingMode');
  });

  test('the default names the panel mode it follows', async () => {
    const wm = mapWithMetric();
    delete wm.settings.link.valueMappingMode;
    render(<Harness initial={wm} onChangeSpy={jest.fn()} frames={MULTI_SERIES} />);
    await selectFirstLink();

    expect(screen.getAllByText('Panel default (Last)')).toHaveLength(2);
  });
});

// UX review: a tooltip metric's two queries were called "Inbound Query" and
// "Outbound Query", but the tooltip prints them under the A and Z sides'
// direction labels: in the WAN demo an "Errors" query set as "Inbound Query"
// shows as "Errors - Out". They are now named by side, and their help says
// what the tooltip prints (LinkForm.sideQueryHelp.test.tsx).
// UX review: a long series name ran past the pane, or was cut at the end,
// which hides what tells two series apart ("… tx" / "… rx"). The selected
// name is cut in the middle instead, and the full name is its title.
test('a long selected series name keeps its end in view and its full name as the title', async () => {
  const wm = getData(theme);
  const name = MULTI_SERIES[0].fields[1].config.displayNameFromDS!;
  wm.links[0].sides.A.query = name;
  render(<Harness initial={wm} onChangeSpy={jest.fn()} frames={MULTI_SERIES} />);
  await selectFirstLink();
  const shown = screen.getByTitle(name);
  expect(shown.textContent).toBe(name);
  expect(shown.lastElementChild!.textContent).toBe(name.slice(-12));
});

test('tooltip metric side queries are named by side', async () => {
  const wm = getData(theme);
  wm.links[0].tooltipMetrics = [{ label: 'Errors', queryA: undefined, queryZ: undefined }];
  render(<Harness initial={wm} onChangeSpy={jest.fn()} frames={MULTI_SERIES} />);
  await selectFirstLink();
  expect(screen.getByText('Metric 1 A Side Query')).toBeInTheDocument();
  expect(screen.getByText('Metric 1 Z Side Query')).toBeInTheDocument();
  expect(screen.queryByText(/Inbound Query|Outbound Query/)).toBeNull();
});

// UX review: a bandwidth was a bare number of bits per second
// ("10000000000"), easy to get wrong by 1000x. The field now names its unit
// and shows the number as the tooltip will.
describe('bandwidth names its unit', () => {
  const bandwidthField = (side: 'A' | 'Z') =>
    document.querySelector(`input[name="${side}bandwidth"]`)!.closest('[class*="input-wrapper"]') as HTMLElement;

  test('a bits per second bandwidth says bps and shows "= 10 Gb/s"', async () => {
    const wm = getData(theme);
    wm.links[0].sides.A.bandwidth = 10000000000;
    wm.links[0].sides.Z.bandwidth = 0;
    render(<Harness initial={wm} onChangeSpy={jest.fn()} frames={MULTI_SERIES} />);
    await selectFirstLink();
    expect(within(bandwidthField('A')).getByText('bps')).toBeInTheDocument();
    expect(screen.getByTestId('nwm-bandwidth-hint-A')).toHaveTextContent('= 10 Gb/s');
    // Nothing to spell out for an unset bandwidth.
    expect(screen.queryByTestId('nwm-bandwidth-hint-Z')).toBeNull();
  });

  test('a link in another unit uses that unit', async () => {
    const wm = getData(theme);
    wm.links[0].units = 'percent';
    wm.links[0].sides.A.bandwidth = 100;
    render(<Harness initial={wm} onChangeSpy={jest.fn()} frames={MULTI_SERIES} />);
    await selectFirstLink();
    expect(within(bandwidthField('A')).getByText('%')).toBeInTheDocument();
    expect(screen.getByTestId('nwm-bandwidth-hint-A')).toHaveTextContent('= 100 %');
  });

  // Percent (0.0-1.0) formats a raw 1 as "100%", so its symbol must not
  // label the raw number. Nor may "ms" label a raw number of timeticks
  // (hundredths of a second), which formats a raw 1 as "10 ms".
  test.each([
    ['percentunit', 1, 'fraction (0–1)', '= 100 %'],
    ['percent', 100, '%', '= 100 %'],
    ['bps', 10000000000, 'bps', '= 10 Gb/s'],
    ['timeticks', 1, undefined, '= 10 ms'],
    ['none', 1000, undefined, undefined],
  ])('in %s, a raw %s is labelled %s and shown as %s', async (unit, bandwidth, suffix, hint) => {
    const wm = getData(theme);
    wm.links[0].units = unit;
    wm.links[0].sides.A.bandwidth = bandwidth;
    render(<Harness initial={wm} onChangeSpy={jest.fn()} frames={MULTI_SERIES} />);
    await selectFirstLink();
    const field = bandwidthField('A');
    if (suffix) {
      expect(within(field).getByText(suffix)).toBeInTheDocument();
    } else {
      // Only the number: nothing after the input.
      expect(field.textContent).toBe('');
    }
    if (hint) {
      expect(screen.getByTestId('nwm-bandwidth-hint-A')).toHaveTextContent(hint);
    } else {
      expect(screen.queryByTestId('nwm-bandwidth-hint-A')).toBeNull();
    }
  });

  test('no hint while a Bandwidth Query sets the bandwidth', async () => {
    const wm = getData(theme);
    // A hand-edited map can carry both; the query's value is the one used.
    wm.links[0].sides.A.bandwidth = 10000000000;
    wm.links[0].sides.A.bandwidthQuery = 'capacity';
    render(<Harness initial={wm} onChangeSpy={jest.fn()} frames={MULTI_SERIES} />);
    await selectFirstLink();
    expect(screen.queryByTestId('nwm-bandwidth-hint-A')).toBeNull();
  });

  test('the panel default unit applies to a link without its own', async () => {
    const wm = getData(theme);
    wm.settings.link.defaultUnits = 'Bps';
    wm.links[0].sides.A.bandwidth = 1250000000;
    render(<Harness initial={wm} onChangeSpy={jest.fn()} frames={MULTI_SERIES} />);
    await selectFirstLink();
    expect(within(bandwidthField('A')).getByText('B/s')).toBeInTheDocument();
    expect(screen.getByTestId('nwm-bandwidth-hint-A')).toHaveTextContent('= 1.25 GB/s');
  });
});

// #679: after a VIA is added, the link picker offers each segment on its own.
// An edit made to the picked segment must not reach the other one. Both used
// to hold one tooltip metrics list and one arrows object, and the form's
// structuredClone kept them shared.
describe('editing one VIA segment leaves the other alone (#679)', () => {
  const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
  const splitMap = () => {
    const wm = getData(theme);
    wm.links[0].tooltipMetrics = [{ label: 'Rx', queryA: undefined, queryZ: undefined }];
    return addViaToLink(structuredClone(wm), wm.links[0].id, theme);
  };
  const renderSegment = async (segment: string) => {
    const spy = jest.fn();
    render(<Harness initial={splitMap()} onChangeSpy={spy} frames={MULTI_SERIES} />);
    openSelectShowing('Select a link');
    fireEvent.click(await screen.findByText(segment));
    return spy;
  };
  const segments: Array<[string, number, number]> = [
    ['Node A <> C0', 0, 1],
    ['C0 <> Node B', 1, 0],
  ];

  test.each(segments)('Metric 1 Label on %s', async (segment, edited, other) => {
    const spy = await renderSegment(segment);
    fireEvent.change(screen.getByDisplayValue('Rx'), { target: { value: 'Span loss' } });
    expect(lastValue(spy).links[edited].tooltipMetrics![0].label).toBe('Span loss');
    expect(lastValue(spy).links[other].tooltipMetrics![0].label).toBe('Rx');
  });

  test.each(segments)('Remove Metric 1 on %s', async (segment, edited, other) => {
    const spy = await renderSegment(segment);
    fireEvent.click(screen.getByRole('button', { name: /Remove Metric 1/ }));
    expect(lastValue(spy).links[edited].tooltipMetrics).toEqual([]);
    expect(lastValue(spy).links[other].tooltipMetrics).toHaveLength(1);
  });

  test.each(segments)('Add Metric on %s', async (segment, edited, other) => {
    const spy = await renderSegment(segment);
    fireEvent.click(screen.getByRole('button', { name: /Add Metric/ }));
    expect(lastValue(spy).links[edited].tooltipMetrics).toHaveLength(2);
    expect(lastValue(spy).links[other].tooltipMetrics).toHaveLength(1);
  });

  // Only the chain's last segment draws arrows, so only it shows their controls.
  test('Arrow Width on the last segment', async () => {
    const spy = await renderSegment('C0 <> Node B');
    openSections('Stroke and Arrow');
    const field = screen.getByText('Arrow Width').closest('label')!.parentElement!;
    fireEvent.change(field.querySelector('input')!, { target: { value: '20' } });
    expect(lastValue(spy).links[1].arrows.width).toBe(20);
    expect(lastValue(spy).links[0].arrows.width).toBe(8);
  });
});

// #722: a VIA (connection) node takes one link in and one link out. The A
// Side and Z Side selects hid a VIA only once it had both, so a VIA with its
// link in was still offered as another link's Z Side, and as its own link's
// other end. Each side now offers a VIA only where it has room: the A Side
// one no other link starts at, the Z Side one no other link ends at, never the
// link's other end. The side's own node is always offered, so a saved map
// shows its ends as saved.
describe('the A Side and Z Side selects keep a VIA to one link in and one out (#722)', () => {
  // Node A -> C0 -> Node B (C0 added with Add VIA), and Node C -> V1, a VIA
  // with its link in but none out yet.
  const viaMap = () => {
    const base = getData(theme);
    const wm = addViaToLink(structuredClone(base), base.links[0].id, theme);
    const c = generateBasicNode('Node C', [100, 450], theme);
    const v1 = { ...generateBasicNode('V1', [400, 450], theme), isConnection: true };
    wm.nodes.push(c, v1);
    wm.links.push(generateBasicLink([c, v1]));
    return wm;
  };
  const sideOptions = async (side: 'A' | 'Z') => {
    const input = document.getElementById(`nwm-link-side-${side}`)!;
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const names = (await screen.findAllByRole('option')).map((o) => o.textContent);
    fireEvent.keyDown(input, { key: 'Escape' });
    return names;
  };
  const sideShows = (side: 'A' | 'Z') => {
    let el: HTMLElement | null = document.getElementById(`nwm-link-side-${side}`);
    while (el && !el.textContent) {
      el = el.parentElement;
    }
    return el?.textContent;
  };
  const openLink = async (wm: Weathermap, name: string) => {
    render(<Harness initial={wm} onChangeSpy={jest.fn()} frames={[]} />);
    openSelectShowing('Select a link');
    fireEvent.click(await screen.findByText(name));
  };

  test("a VIA with its link in is offered as a link's A Side, never its Z Side", async () => {
    await openLink(viaMap(), 'Node A <> C0');
    expect(await sideOptions('A')).toEqual(['Node A', 'Node B', 'Node C', 'V1']);
    // C0 is the side's own node; V1 already has its link in.
    expect(await sideOptions('Z')).toEqual(['Node A', 'Node B', 'C0', 'Node C']);
  });

  test("a link's own VIA end is not offered as its other end", async () => {
    await openLink(viaMap(), 'Node C <> V1');
    // V1 is this link's Z Side, and C0 already has its link out.
    expect(await sideOptions('A')).toEqual(['Node A', 'Node B', 'Node C']);
    // C0 already has its link in; V1 is the side's own node.
    expect(await sideOptions('Z')).toEqual(['Node A', 'Node B', 'Node C', 'V1']);
  });

  // A saved map that already starts a third link at C0: the link shows C0 as
  // saved, and no VIA without room is offered.
  test('a saved link that already starts at a full VIA keeps it, and no full VIA is offered', async () => {
    const wm = viaMap();
    const c0 = wm.nodes.find((n) => n.label === 'C0')!;
    const c = wm.nodes.find((n) => n.label === 'Node C')!;
    wm.links.push(generateBasicLink([c0, c]));
    await openLink(wm, 'C0 <> Node C');
    expect([sideShows('A'), sideShows('Z')]).toEqual(['C0', 'Node C']);
    expect(await sideOptions('A')).toContain('C0');
    expect(await sideOptions('Z')).toEqual(['Node A', 'Node B', 'Node C']);
  });
});

// A link keeps a copy of each end node (link.nodes), and a node edit replaced
// the node without them, so a renamed node's links kept its old label. Maps
// saved since v1.5.14 carry such copies. The link editor names the ends by the
// map's nodes, whatever the copies say.
describe('a link names its ends by their nodes, not by its copies of them', () => {
  const renamed = () => {
    const wm = getData(theme);
    wm.nodes[0].label = 'SW-CORE';
    wm.nodes[1].label = 'BKB-CARPINA';
    // The copies keep the labels the link was drawn with.
    wm.links[0].nodes = [
      { ...wm.nodes[0], label: 'Node A' },
      { ...wm.nodes[1], label: 'Node B' },
    ];
    return wm;
  };

  // The text a side's select shows: the first ancestor of its input with text.
  const sideShows = (side: 'A' | 'Z') => {
    let el: HTMLElement | null = document.getElementById(`nwm-link-side-${side}`);
    while (el && !el.textContent) {
      el = el.parentElement;
    }
    return el?.textContent;
  };

  test('in the link picker', async () => {
    render(<Harness initial={renamed()} onChangeSpy={jest.fn()} frames={[]} />);
    openSelectShowing('Select a link');
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['SW-CORE <> BKB-CARPINA']);
  });

  test('in the A Side and Z Side selects and the Delete Link dialog', async () => {
    const spy = jest.fn();
    render(<Harness initial={renamed()} onChangeSpy={spy} frames={[]} />);
    openSelectShowing('Select a link');
    fireEvent.click(await screen.findByText('SW-CORE <> BKB-CARPINA'));

    expect([sideShows('A'), sideShows('Z')]).toEqual(['SW-CORE', 'BKB-CARPINA']);
    fireEvent.click(screen.getByRole('button', { name: /Delete Link/ }));
    expect(within(screen.getByRole('dialog')).getByText('Delete the link SW-CORE <> BKB-CARPINA?')).toBeInTheDocument();
    cancelDelete();
    expect(spy).not.toHaveBeenCalled();
  });

  // Two nodes with one id (hand-edited or merged JSON): the editor names the
  // end after the first, as the panel draws it.
  test('of two nodes with the same id, the end is named after the first', async () => {
    const wm = renamed();
    wm.nodes.push({ ...wm.nodes[0], label: 'DUPLICATE' });
    render(<Harness initial={wm} onChangeSpy={jest.fn()} frames={[]} />);
    openSelectShowing('Select a link');
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['SW-CORE <> BKB-CARPINA']);
  });

  // Control: an end whose node isn't in the map is named by its copy, as
  // before.
  test('an end with no node in the map keeps the label of its copy', async () => {
    const wm = renamed();
    wm.links[0].nodes = [wm.nodes[0], { ...wm.nodes[1], id: 'gone', label: 'GONE' }];
    render(<Harness initial={wm} onChangeSpy={jest.fn()} frames={[]} />);
    openSelectShowing('Select a link');
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['SW-CORE <> GONE']);
  });
});

// Missing data shows as (#568): a link can override the panel's choice for its
// values and status. "Panel default" saves nothing and names what it follows.
describe('Missing Data Shows As override', () => {
  const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
  const pick = async (option: string | RegExp) => {
    fireEvent.keyDown(screen.getByLabelText('Link Missing Data Shows As'), { key: 'ArrowDown' });
    const menu = await screen.findByLabelText('Select options menu');
    fireEvent.click(within(menu).getByText(option));
  };

  test('saves a chosen override, and Panel default clears it', async () => {
    const spy = jest.fn();
    const initial = getData(theme);
    initial.settings.missingData = 'unknown';
    render(<Harness initial={initial} onChangeSpy={spy} frames={MULTI_SERIES} />);
    await selectFirstLink();
    expect(screen.getByText('Panel default (Unknown)')).toBeInTheDocument();

    await pick('Lowest threshold');
    expect(lastValue(spy).links[0].missingData).toBe('lowestThreshold');
    await pick(/^Panel default/);
    expect(lastValue(spy).links[0]).not.toHaveProperty('missingData');
  });

  test('on a map saved before the option, the default reads Down', async () => {
    render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} frames={MULTI_SERIES} />);
    await selectFirstLink();
    expect(screen.getByText('Panel default (Down)')).toBeInTheDocument();
  });
});

// Status Mappings (#557): the editor adds the three states to start from,
// edits a threshold and a state, and removing the last mapping removes the
// field, so the link reads and saves as it did before it had any.
describe('Status Mappings', () => {
  const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];

  test('add, edit and remove mappings; Degraded Color shows while a mapping is degraded', async () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} frames={MULTI_SERIES} />);
    await selectFirstLink();
    expect(screen.getByText('Status Mappings')).toBeInTheDocument();
    expect(screen.queryByText('Degraded Color:')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Add Mapping/ }));
    expect(lastValue(spy).links[0].statusMappings).toEqual([
      { value: 0, state: 'down' },
      { value: 0.5, state: 'degraded' },
      { value: 1, state: 'up' },
    ]);
    expect(screen.getByText('Degraded Color:')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Status mapping 2 threshold'), { target: { value: '0.75' } });
    expect(lastValue(spy).links[0].statusMappings![1]).toEqual({ value: 0.75, state: 'degraded' });
    // A blank threshold mid-edit keeps the last number, never NaN.
    fireEvent.change(screen.getByLabelText('Status mapping 2 threshold'), { target: { value: '' } });
    expect(lastValue(spy).links[0].statusMappings![1].value).toBe(0.75);

    fireEvent.keyDown(screen.getByLabelText('Status mapping 2 state'), { key: 'ArrowDown' });
    const menu = await screen.findByLabelText('Select options menu');
    fireEvent.click(within(menu).getByText('Down'));
    expect(lastValue(spy).links[0].statusMappings![1]).toEqual({ value: 0.75, state: 'down' });
    expect(screen.queryByText('Degraded Color:')).toBeNull();

    for (const n of [3, 2, 1]) {
      fireEvent.click(screen.getByRole('button', { name: `Remove status mapping ${n}` }));
    }
    expect(lastValue(spy).links[0]).not.toHaveProperty('statusMappings');
  });
});

// Link Role (#557): None saves no field; Active Above shows for a backup only,
// and an empty one saves no field (0, any traffic).
describe('Link Role', () => {
  const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];

  test('pick a role, set and clear Active Above, and back to None', async () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} frames={MULTI_SERIES} />);
    await selectFirstLink();
    expect(screen.queryByLabelText('Backup Active Above')).toBeNull();

    fireEvent.click(screen.getByLabelText('Primary'));
    expect(lastValue(spy).links[0].role).toBe('primary');
    expect(screen.queryByLabelText('Backup Active Above')).toBeNull();

    fireEvent.click(screen.getByLabelText('Backup'));
    expect(lastValue(spy).links[0].role).toBe('backup');
    fireEvent.change(screen.getByLabelText('Backup Active Above'), { target: { value: '1000000' } });
    expect(lastValue(spy).links[0].backupActiveAbove).toBe(1000000);
    fireEvent.change(screen.getByLabelText('Backup Active Above'), { target: { value: '' } });
    expect(lastValue(spy).links[0]).not.toHaveProperty('backupActiveAbove');

    fireEvent.click(screen.getByLabelText('None'));
    expect(lastValue(spy).links[0]).not.toHaveProperty('role');
  });
});
