// The Zones editor (#530). The harness deep-freezes the value it hands the
// form, so any write into props.value throws; every change must arrive as a
// new map through onChange.
import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { ZonesForm } from './ZonesForm';
import { WeathermapBuilder } from './WeathermapBuilder';
import { Weathermap, Zone } from 'types';
import { generateBasicLink, generateBasicNode, handleVersionedStateUpdates } from 'utils';
import { getData, theme } from '../testData';
import { deepFreeze } from '../test/deepFreeze';
import { cloneDeep, mergeWith } from 'lodash';
import { openSections, pickOption, richMap, sweepEditor } from '../test/editorSweep';

type Props = StandardEditorProps<Weathermap, { placeholder: string }>;

// Node A (200, 300), Node B (400, 300), Node C (300, 450) and a VIA point.
const baseMap = (zones?: Zone[]): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.nodes[0].id = 'a';
  wm.nodes[1].id = 'b';
  wm.links = [];
  wm.nodes.push({ ...generateBasicNode('Node C', [300, 450], theme), id: 'c' });
  wm.nodes.push({ ...generateBasicNode('VIA', [300, 300], theme), id: 'via', isConnection: true });
  if (zones) {
    wm.zones = zones;
  }
  return wm;
};

const Harness = ({
  initial,
  spy,
  replaceVariables,
}: {
  initial: Weathermap;
  spy: jest.Mock;
  replaceVariables?: (s: string) => string;
}) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: deepFreeze(wm),
    onChange: (v: Weathermap) => {
      spy(v);
      setWm(v);
    },
    context: { data: [], replaceVariables },
    item: { settings: { placeholder: '' } },
  } as unknown as Props;
  return <ZonesForm {...props} />;
};

const setup = (zones?: Zone[], replaceVariables?: (s: string) => string) => {
  const spy = jest.fn();
  const initial = baseMap(zones);
  render(<Harness initial={initial} spy={spy} replaceVariables={replaceVariables} />);
  const last = (): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
  return { spy, initial, last };
};

// Opens a react-select by its input id and clicks the option with this text.
const choose = async (inputId: string, option: string) => {
  fireEvent.keyDown(document.getElementById(inputId)!, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText(option, { selector: '[role="option"] *, [role="option"]' }));
};
const selectZone = (label: string) => choose('nwm-zone-picker', label);

test('the Zones section is part of the panel editor', () => {
  render(
    <WeathermapBuilder
      {...({
        value: baseMap(),
        onChange: jest.fn(),
        context: { data: [] },
        item: { settings: {} },
      } as unknown as Props)}
    />
  );
  expect(screen.getByText('Zones')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add Zone' })).toBeInTheDocument();
});

test('a new zone starts as a fit zone over the nodes picked for it', async () => {
  const { spy, initial, last } = setup();
  // No zones yet: no picker, just the Add button.
  expect(document.getElementById('nwm-zone-picker')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Add Zone' }));
  const added = last().zones!;
  expect(added).toHaveLength(1);
  expect(added[0]).toMatchObject({ label: 'Zone 1', nodes: [] });
  expect(added[0].area).toBeUndefined();
  expect(screen.getByText('The zone is drawn once it has at least one node.')).toBeInTheDocument();

  // The new zone is open in the editor; pick its nodes. VIA points aren't offered.
  const nodesInput = `nwm-zone-nodes-${added[0].id}`;
  fireEvent.keyDown(document.getElementById(nodesInput)!, { key: 'ArrowDown' });
  expect(screen.queryByRole('option', { name: 'VIA' })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('option', { name: 'Node A' }));
  await choose(nodesInput, 'Node C');
  expect(last().zones![0].nodes).toEqual(['a', 'c']);
  expect(screen.queryByText('The zone is drawn once it has at least one node.')).not.toBeInTheDocument();

  // Nothing else in the map changed, and the first value was never written.
  expect(last().nodes).toBe(initial.nodes);
  expect(initial.zones).toBeUndefined();
  expect(spy).toHaveBeenCalledTimes(3);
});

test('a node can be in two zones', async () => {
  const { last } = setup([
    { id: 'z1', label: 'One', nodes: ['a', 'b'] },
    { id: 'z2', label: 'Two', nodes: ['c'] },
  ]);
  await selectZone('Two');
  await choose('nwm-zone-nodes-z2', 'Node A');
  expect(last().zones!.map((z) => z.nodes)).toEqual([
    ['a', 'b'],
    ['c', 'a'],
  ]);
});

test('label, padding, style, status and link edits land on the chosen zone only', async () => {
  const { last } = setup([
    { id: 'z1', label: 'One', nodes: ['a'] },
    { id: 'z2', label: 'Two', nodes: ['b'] },
  ]);
  await selectZone('Two');
  fireEvent.change(screen.getByLabelText('Zone label'), { target: { value: 'Core' } });
  expect(last().zones![1].label).toBe('Core');
  fireEvent.change(screen.getByLabelText('Padding'), { target: { value: '12' } });
  expect(last().zones![1].padding).toBe(12);
  // Blank goes back to the default, which is not saved.
  fireEvent.change(screen.getByLabelText('Padding'), { target: { value: '' } });
  expect(last().zones![1]).not.toHaveProperty('padding');

  openSections('Style', 'Status', 'Link');
  await choose('nwm-zone-line-z2', 'Dotted');
  expect(last().zones![1].style).toEqual({ line: 'dotted' });
  await choose('nwm-zone-label-position-z2', 'Bottom right');
  expect(last().zones![1].style).toEqual({ line: 'dotted', labelPosition: 'bottom-right' });
  fireEvent.click(screen.getByLabelText('Show status'));
  expect(last().zones![1].showStatus).toBe(true);
  fireEvent.change(screen.getByLabelText('Zone dashboard link'), { target: { value: '/d/core' } });
  expect(last().zones![1].dashboardLink).toBe('/d/core');
  // An unsafe link is kept as typed and marked, not cleared on the keystroke
  // (#722): the zone opens it only through sanitizeUrl.
  fireEvent.change(screen.getByLabelText('Zone dashboard link'), { target: { value: 'javascript:alert(1)' } });
  expect(last().zones![1].dashboardLink).toBe('javascript:alert(1)');
  expect(screen.getByLabelText('Zone dashboard link')).toHaveValue('javascript:alert(1)');
  expect(screen.getByLabelText('Zone dashboard link')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByLabelText('Zone dashboard link')).toHaveAccessibleDescription(
    'Use an http(s) address or a path such as /d/site-overview.'
  );
  // Emptied, the key goes.
  fireEvent.change(screen.getByLabelText('Zone dashboard link'), { target: { value: '' } });
  expect(last().zones![1]).not.toHaveProperty('dashboardLink');
  fireEvent.click(screen.getByLabelText('Open zone link in same tab'));
  expect(last().zones![1].openInSameTab).toBe(true);

  expect(last().zones![0]).toEqual({ id: 'z1', label: 'One', nodes: ['a'] });
});

test('Fixed Area starts where the fit box was, takes X/Y/W/H, and turning it off fits the nodes inside', async () => {
  const { last } = setup([{ id: 'z', label: 'Zone', nodes: ['a', 'b'] }]);
  await selectZone('Zone');
  fireEvent.click(screen.getByLabelText('Fixed area'));
  const fixed = last().zones![0];
  expect(fixed.nodes).toEqual([]);
  // Around Node A (200, 300) and Node B (400, 300), not around Node C (300, 450).
  const area = fixed.area!;
  expect(area.x).toBeLessThan(200);
  expect(area.x + area.width).toBeGreaterThan(400);
  expect(area.y + area.height).toBeLessThan(450);

  fireEvent.change(screen.getByLabelText('Area Height'), { target: { value: '300' } });
  expect(last().zones![0].area).toEqual({ ...area, height: 300 });
  // The Status section only applies to zones with nodes.
  expect(screen.queryByText('Status')).not.toBeInTheDocument();

  fireEvent.click(screen.getByLabelText('Fixed area'));
  const fit = last().zones![0];
  // Now tall enough to hold Node C's centre too.
  expect(fit.nodes).toEqual(['a', 'b', 'c']);
  expect(fit).not.toHaveProperty('area');
});

test('turning Fixed Area off with no node inside keeps the area until nodes are picked; on again restores it', async () => {
  const area = { x: 1000, y: 1000, width: 50, height: 40 };
  const { spy, last } = setup([{ id: 'z', label: 'Empty', nodes: [], area }]);
  await selectZone('Empty');
  const fixedSwitch = () => screen.getByLabelText('Fixed area');
  fireEvent.click(fixedSwitch());
  // Nothing is saved: the zone keeps its area, so it stays on the map.
  expect(spy).not.toHaveBeenCalled();
  expect(fixedSwitch()).not.toBeChecked();
  expect(
    screen.getByText('No nodes are inside this area. Pick nodes to fit the zone to them; until then it keeps its area.')
  ).toBeInTheDocument();
  expect(document.getElementById('nwm-zone-nodes-z')).toBeInTheDocument();

  // On again: the same area, not a new default one.
  fireEvent.click(fixedSwitch());
  expect(spy).not.toHaveBeenCalled();
  expect(fixedSwitch()).toBeChecked();
  expect(screen.getByLabelText('Area X')).toHaveValue(1000);
  expect(screen.getByLabelText('Area Width')).toHaveValue(50);

  // Off, then pick a node: now a fit zone, and the area goes.
  fireEvent.click(fixedSwitch());
  await choose('nwm-zone-nodes-z', 'Node A');
  expect(last().zones![0]).toEqual({ id: 'z', label: 'Empty', nodes: ['a'] });
  expect(fixedSwitch()).not.toBeChecked();
});

test('Fixed Area measures the labels with variables resolved, as the panel draws them', async () => {
  const long = 'L'.repeat(200);
  const { last } = setup([{ id: 'z', label: '$long', nodes: ['a'] }], (s) => s.replace('$long', long));
  await selectZone('$long');
  fireEvent.click(screen.getByLabelText('Fixed area'));
  // jsdom measures 1 px per character; the box makes room for the resolved
  // 200-character label (medium weight), not the 5-character variable.
  expect(last().zones![0].area!.width).toBeGreaterThanOrEqual(200 * 1.05);
});

test('Fixed Area on and off again, with the area unedited, gives the zone its nodes back', async () => {
  const { last } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Add Zone' }));
  const id = last().zones![0].id;
  const fixedSwitch = () => screen.getByLabelText('Fixed area');
  fireEvent.click(fixedSwitch());
  // A new zone has no fit box, so it starts in the middle of the view, over
  // Node A (200, 300) and Node B (400, 300).
  expect(last().zones![0].area).toEqual({ x: 200, y: 225, width: 200, height: 150 });
  fireEvent.click(fixedSwitch());
  // Back to the empty node list, not whatever sat in the default area.
  expect(last().zones![0]).toEqual({ id, label: 'Zone 1', nodes: [] });

  // The same for a zone with nodes: on and off gives back exactly its nodes,
  // even though its fit box also holds Node C's centre... here, Node B's.
  await choose(`nwm-zone-nodes-${id}`, 'Node A');
  fireEvent.click(fixedSwitch());
  fireEvent.click(fixedSwitch());
  expect(last().zones![0]).toEqual({ id, label: 'Zone 1', nodes: ['a'] });
});

test('nodes that share a name are told apart in the node list', async () => {
  const wm = baseMap([{ id: 'z', label: 'Zone', nodes: [] }]);
  const node = (id: string, label: string, x: number) => ({ ...generateBasicNode(label, [x, 600], theme), id });
  const [curb, home1, home2, splitter, olt, ont1, ont2] = [
    node('curb', 'Curb', 100),
    node('home-1', 'Subscriber', 200),
    node('home-2', 'Subscriber', 300),
    node('splitter', 'Splitter', 400),
    node('olt', 'OLT', 500),
    node('ont-h', 'ONT', 600),
    node('ont-vip', 'ONT', 700),
  ];
  wm.nodes.push(curb, home1, home2, splitter, olt, ont1, ont2);
  wm.links = [
    generateBasicLink([curb, home1]),
    generateBasicLink([curb, home2]),
    generateBasicLink([splitter, ont1]),
    generateBasicLink([olt, ont2]),
  ];
  render(<Harness initial={wm} spy={jest.fn()} />);
  await selectZone('Zone');
  fireEvent.keyDown(document.getElementById('nwm-zone-nodes-z')!, { key: 'ArrowDown' });
  // Each option's text is its label, then its description.
  const names = screen.getAllByRole('option').map((o) => o.textContent);
  // Both Subscribers hang off the curb unit, so they are numbered in map
  // order; the ONTs each have a neighbour of their own. The ids are the
  // descriptions.
  expect(names).toEqual(
    expect.arrayContaining([
      'Subscriber 1home-1',
      'Subscriber 2home-2',
      'ONT (next to Splitter)ont-h',
      'ONT (next to OLT)ont-vip',
    ])
  );
  // Unique names stay as they are, with no description.
  expect(names).toEqual(expect.arrayContaining(['Node A', 'Curb']));
});

// Telling same-named nodes apart is one pass over the map's links, once per
// map: it used to redo every node's neighbours for every node of its name,
// on every render, which froze the editor on maps with many same-named
// devices.
test('the node list is worked out once per map, however many nodes share a name', async () => {
  const wm = baseMap([{ id: 'z', label: 'Zone', nodes: [] }]);
  const node = (id: string, label: string, x: number, y: number) => ({
    ...generateBasicNode(label, [x, y], theme),
    id,
  });
  // 40 Subscribers, each linked to an ONT of its own.
  for (let i = 0; i < 40; i++) {
    const sub = node(`sub-${i}`, 'Subscriber', 100 + i * 10, 600);
    const ont = node(`ont-${i}`, `ONT ${i}`, 100 + i * 10, 700);
    wm.nodes.push(sub, ont);
    wm.links.push(generateBasicLink([sub, ont]));
  }
  // Count the reads of each link's ends.
  let reads = 0;
  wm.links = wm.links.map((l) => {
    const ends = l.nodes;
    const counted = { ...l };
    Object.defineProperty(counted, 'nodes', {
      enumerable: true,
      get: () => {
        reads++;
        return ends;
      },
    });
    return counted;
  });
  const props = {
    value: wm,
    onChange: jest.fn(),
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as Props;
  const { rerender } = render(<ZonesForm {...props} />);
  await selectZone('Zone');
  rerender(<ZonesForm {...props} />);
  fireEvent.keyDown(document.getElementById('nwm-zone-nodes-z')!, { key: 'ArrowDown' });
  // One pass reads each link's ends twice.
  expect(reads).toBeLessThanOrEqual(2 * wm.links.length);
  const names = screen.getAllByRole('option').map((o) => o.textContent);
  expect(names).toEqual(
    expect.arrayContaining(['Subscriber (next to ONT 0)sub-0', 'Subscriber (next to ONT 39)sub-39', 'ONT 7'])
  );
});

test('Duplicate Zone adds a copy and opens it; a fixed copy is offset so it is not hidden', async () => {
  const area = { x: 10, y: 20, width: 100, height: 50 };
  const { last } = setup([
    { id: 'fit', label: 'Fit', nodes: ['a'], style: { line: 'solid' } },
    { id: 'room', label: 'Room', nodes: [], area },
  ]);
  await selectZone('Fit');
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate Zone' }));
  const [, , copy] = last().zones!;
  expect(copy).toMatchObject({ label: 'Fit copy', nodes: ['a'], style: { line: 'solid' } });
  expect(copy.id).not.toBe('fit');
  expect(screen.getByLabelText('Zone label')).toHaveValue('Fit copy');

  await selectZone('Room');
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate Zone' }));
  expect(last().zones![3].area).toEqual({ x: 30, y: 40, width: 100, height: 50 });
  expect(last().zones![1].area).toEqual(area);
});

test("Delete Zone asks first in Grafana's confirm dialog; the last zone clears the zones key", async () => {
  const { spy, last } = setup([
    { id: 'z1', label: 'One', nodes: ['a'] },
    { id: 'z2', label: 'Two', nodes: ['b'] },
  ]);
  await selectZone('One');
  fireEvent.click(screen.getByRole('button', { name: 'Delete Zone' }));
  let dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('Delete zone');
  expect(dialog).toHaveTextContent('Delete zone "One"? Its nodes stay on the map.');
  // Cancelled: nothing changes, and the zone stays open.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(spy).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Zone label')).toHaveValue('One');

  fireEvent.click(screen.getByRole('button', { name: 'Delete Zone' }));
  dialog = await screen.findByRole('dialog');
  // Grafana's dialog confirms through an async form submit.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(spy).toHaveBeenCalledTimes(1);
  expect(last().zones!.map((z) => z.id)).toEqual(['z2']);
  // The zone that took its place opens (focus: ZonesForm.a11y.test.tsx).
  expect(screen.getByLabelText('Zone label')).toHaveValue('Two');
  // The nodes are untouched.
  expect(last().nodes.map((n) => n.id)).toEqual(['a', 'b', 'c', 'via']);

  fireEvent.click(screen.getByRole('button', { name: 'Delete Zone' }));
  dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  // Cleared with an explicit undefined (JSON drops it): a key left out would
  // keep its old value when Grafana merges the change (next test).
  expect(last()).toHaveProperty('zones', undefined);
  expect(JSON.parse(JSON.stringify(last()))).not.toHaveProperty('zones');
}, 30000);

// How Grafana applies an options change (VizPanel.onOptionsChange in
// @grafana/scenes): the new options are merged into the old with lodash's
// mergeWith. An array replaces the old one, a key set to undefined is
// cleared, and a key that is left out keeps its old value.
const grafanaMerge = <T extends object>(prev: T, update: T): T =>
  mergeWith(
    cloneDeep(prev),
    update,
    (objValue: unknown, srcValue: unknown, key: string, obj: Record<string, unknown>) => {
      if (Array.isArray(srcValue)) {
        return srcValue;
      }
      if (objValue !== srcValue && typeof srcValue === 'undefined') {
        obj[key] = srcValue;
      }
      return undefined;
    }
  );

test('deleting the last zone removes it from the panel options, as Grafana applies the change', async () => {
  const saved: Weathermap[] = [];
  const Merging = () => {
    const [options, setOptions] = useState({ weathermap: baseMap([{ id: 'z', label: 'Only', nodes: ['a'] }]) });
    const props = {
      value: deepFreeze(options.weathermap),
      onChange: (v: Weathermap) =>
        setOptions((prev) => {
          const next = grafanaMerge(prev, { weathermap: v });
          saved.push(next.weathermap);
          return next;
        }),
      context: { data: [] },
      item: { settings: { placeholder: '' } },
    } as unknown as Props;
    return <ZonesForm {...props} />;
  };
  render(<Merging />);
  await selectZone('Only');
  fireEvent.click(screen.getByRole('button', { name: 'Delete Zone' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  // Gone from the options Grafana keeps, and so from the saved JSON and the editor.
  expect(JSON.parse(JSON.stringify(saved[saved.length - 1]))).not.toHaveProperty('zones');
  expect(document.getElementById('nwm-zone-picker')).toBeNull();
  expect(screen.queryByLabelText('Zone label')).toBeNull();
});

test('a saved node id that no longer exists is not shown, and is dropped on the next change', async () => {
  const { last } = setup([{ id: 'z', label: 'Zone', nodes: ['a', 'deleted-node'] }]);
  await selectZone('Zone');
  await choose('nwm-zone-nodes-z', 'Node B');
  expect(last().zones![0].nodes).toEqual(['a', 'b']);
});

// Every control, driven once against a frozen value (src/test/editorSweep.tsx).
describe('every Zones control delivers new state without mutating props.value', () => {
  const sweepMap = () => {
    const wm = richMap();
    wm.nodes[0].id = 'a';
    wm.zones = [
      {
        id: 'fit',
        label: 'Fit',
        nodes: ['a'],
        padding: 10,
        style: { color: '#ff8800', fill: 'rgba(0, 0, 0, 0.2)' },
        dashboardLink: 'https://example.com/zone',
      },
      // Around Node A's centre (200, 300), so turning Fixed Area off fits it.
      { id: 'fixed', label: 'Fixed', nodes: [], area: { x: 150, y: 250, width: 100, height: 100 } },
    ];
    return wm;
  };

  // Pinned exactly: a control that stops delivering moves into `silent`, a
  // removed one lowers the count, and a new one has to be classified here.
  // The zone picker only chooses which zone to edit and the section buttons
  // only expand. Delete Zone delivers once its confirm dialog is confirmed,
  // which the sweep does. A fixed zone has no node picker, padding or Status
  // section, and its area adds four inputs.
  test.each([
    ['a fit zone', 'Fit', ['select "Zone"', 'button "Style"', 'button "Status"', 'button "Link"'], 18],
    ['a fixed zone', 'Fixed', ['select "Zone"', 'button "Style"', 'button "Link"'], 15],
  ])(
    '%s',
    async (_, zone, expectedSilent, count) => {
      const { problems, changed, silent } = await sweepEditor({
        Form: ZonesForm,
        initial: sweepMap,
        setup: async () => {
          await pickOption('Select a zone', zone);
          openSections('Style', 'Link', ...(zone === 'Fit' ? ['Status'] : []));
        },
      });
      expect(problems).toEqual([]);
      expect(silent).toEqual(expectedSilent);
      expect(changed).toHaveLength(count as number);
    },
    30000
  );
});
