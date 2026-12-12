// Generate Rack Elevation (#319) as the editor runs it: inside the Nodes
// section, against a deep-frozen map, so an in-place write throws (#233).
import React, { useState } from 'react';
import { fireEvent, getRoles, render, screen, waitFor, within } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { NodeForm } from './NodeForm';
import { Weathermap } from 'types';
import { getData, theme } from '../testData';
import { deepFreeze } from '../test/deepFreeze';
import { cancelDelete, confirmDelete } from '../test/confirmDelete';
import { zoneLabelLine } from '../zones';

const Harness = ({ initial, spy }: { initial: Weathermap; spy: jest.Mock }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: deepFreeze(wm),
    onChange: (v: Weathermap) => {
      spy(v);
      setWm(v);
    },
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <NodeForm {...props} />;
};

const setup = (initial = getData(theme)) => {
  const spy = jest.fn();
  render(<Harness initial={initial} spy={spy} />);
  fireEvent.click(screen.getByRole('button', { name: 'Generate Rack Elevation' }));
  return { spy, initial, last: () => spy.mock.calls[spy.mock.calls.length - 1][0] as Weathermap };
};

const form = () => screen.getByTestId('rack-elevation-form');
const byId = (id: string) => form().querySelector<HTMLInputElement>(`#${id}`)!;
const type = (id: string, v: string) => fireEvent.change(byId(id), { target: { value: v } });
const generateButton = () => within(form()).getByRole('button', { name: /^Generate rack/ });
const devices = () => within(form()).getAllByRole('listitem');

test('the generator is closed until asked for', () => {
  render(<Harness initial={getData(theme)} spy={jest.fn()} />);
  expect(screen.queryByTestId('rack-elevation-form')).not.toBeInTheDocument();
});

test('Generate adds the example rack in one change: devices, ports, U numbers and an outline', () => {
  const { spy, initial, last } = setup();
  expect(devices()).toHaveLength(6);
  fireEvent.click(generateButton());
  expect(spy).toHaveBeenCalledTimes(1);
  const wm = last();
  // The map's own nodes and links are as they were; the rack comes after.
  expect(wm.nodes.slice(0, 2)).toEqual(initial.nodes);
  expect(wm.links).toEqual(initial.links);
  const labels = wm.nodes.slice(2).map((n) => n.label);
  for (const name of ['Patch panel', 'Switch', 'Router', 'Server 1', 'Server 2', 'PDU-A', 'U1', 'U12']) {
    expect(labels).toContain(name);
  }
  // 6 devices, 12 + 12 + 4 ports, 12 U numbers.
  expect(wm.nodes).toHaveLength(2 + 6 + 28 + 12);
  expect(wm.zones).toEqual([expect.objectContaining({ label: 'Rack A1', style: { line: 'solid' } })]);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Added Rack A1: 6 devices, 28 ports and 12 U numbers, 46 nodes in all.'
  );
});

test('with X and Y blank, the whole rack, its outline included, is under the map’s nodes', () => {
  const { initial, last } = setup();
  fireEvent.click(generateButton());
  const bottom = Math.max(...initial.nodes.map((n) => n.position[1]));
  const rack = last().nodes.slice(2);
  expect(Math.min(...rack.map((n) => n.position[1]))).toBeGreaterThan(bottom + 40);
  expect(last().zones![0].area!.y).toBeGreaterThan(bottom + 40);
});

test('devices go by U, bottom-up by default, and top-down when chosen', () => {
  const { last } = setup();
  type('nwm-rack-originX', '100');
  type('nwm-rack-originY', '100');
  fireEvent.click(generateButton());
  const y = (label: string) => last().nodes.find((n) => n.label === label)!.position[1];
  // 24 px a U: Patch panel at U12 is the top slot, Server 2 at U3–U4.
  expect(y('Patch panel')).toBe(112);
  expect(y('Server 2')).toBe(100 + 8 * 24 + 24);

  fireEvent.keyDown(within(form()).getByLabelText('Numbering'), { key: 'ArrowDown' });
  fireEvent.click(screen.getByText('Top-down', { selector: '[role="option"] *, [role="option"]' }));
  fireEvent.click(generateButton());
  const all = last().nodes.filter((n) => n.label === 'Patch panel');
  expect(all[1].position[1]).toBe(100 + 11 * 24 + 12);
});

test('a device’s status query fills {device}, and its ports’ queries fill {n}', () => {
  const { last } = setup();
  type('nwm-rack-devices-3-statusQuery', 'up{instance="{device}"}');
  type('nwm-rack-devices-2-statusQuery', 'PORT {device} {n}');
  fireEvent.click(generateButton());
  const nodes = last().nodes;
  const server = nodes.find((n) => n.label === 'Server 1')!;
  expect(server.statusQuery).toBe('up{instance="Server 1"}');
  expect(server.nodeStatusColorTarget).toBe('background');
  const router = nodes.findIndex((n) => n.label === 'Router');
  expect(nodes.slice(router + 1, router + 5).map((n) => n.statusQuery)).toEqual([
    'PORT Router 1',
    'PORT Router 2',
    'PORT Router 3',
    'PORT Router 4',
  ]);
});

test('a 0U device needs no U: its box is off and says Rail', () => {
  setup();
  const u = byId('nwm-rack-devices-5-u');
  expect(u).toBeDisabled();
  expect(u).toHaveAttribute('placeholder', 'Rail');
  type('nwm-rack-devices-5-height', '1');
  expect(byId('nwm-rack-devices-5-u')).toBeEnabled();
});

test('overlapping devices are reported under the later one’s U, focus goes there, and nothing is added', async () => {
  const { spy } = setup();
  type('nwm-rack-devices-2-u', '11');
  fireEvent.click(generateButton());
  expect(spy).not.toHaveBeenCalled();
  const u = byId('nwm-rack-devices-2-u');
  expect(u).toHaveAttribute('aria-invalid', 'true');
  expect(u).toHaveAccessibleDescription('Router overlaps Switch at U11.');
  await waitFor(() => expect(u).toHaveFocus());
});

test('with no devices, Generate says so at Add device', async () => {
  const { spy } = setup();
  for (let i = 5; i >= 0; i--) {
    fireEvent.click(within(devices()[i]).getByRole('button', { name: /^Remove/ }));
  }
  fireEvent.click(generateButton());
  expect(spy).not.toHaveBeenCalled();
  const add = within(form()).getByRole('button', { name: 'Add device' });
  expect(add).toHaveAccessibleDescription('Add at least one device.');
  await waitFor(() => expect(add).toHaveFocus());
});

describe('the device list', () => {
  test('Add device adds an empty row and puts focus in its name', async () => {
    setup();
    fireEvent.click(within(form()).getByRole('button', { name: 'Add device' }));
    expect(devices()).toHaveLength(7);
    await waitFor(() => expect(byId('nwm-rack-devices-6-label')).toHaveFocus());
    expect(generateButton()).toHaveTextContent('Generate rack (7 devices)');
  });

  test('Remove takes the row out and moves focus to the row that took its place', async () => {
    setup();
    fireEvent.click(within(form()).getByRole('button', { name: 'Remove Switch' }));
    expect(devices().map((d) => d.getAttribute('aria-label'))).toEqual([
      'Device 1: Patch panel',
      'Device 2: Router',
      'Device 3: Server 1',
      'Device 4: Server 2',
      'Device 5: PDU-A',
    ]);
    await waitFor(() => expect(byId('nwm-rack-devices-1-label')).toHaveValue('Router'));
    await waitFor(() => expect(byId('nwm-rack-devices-1-label')).toHaveFocus());
  });

  test('removing the last row moves focus to the row before it', async () => {
    setup();
    fireEvent.click(within(form()).getByRole('button', { name: 'Remove PDU-A' }));
    await waitFor(() => expect(byId('nwm-rack-devices-4-label')).toHaveFocus());
  });

  test('editing the list changes nothing on the map until Generate', () => {
    const { spy } = setup();
    type('nwm-rack-devices-0-label', 'Fibre panel');
    fireEvent.click(within(form()).getByRole('button', { name: 'Add device' }));
    fireEvent.click(within(form()).getByRole('button', { name: 'Remove Router' }));
    expect(spy).not.toHaveBeenCalled();
  });
});

test('with grid snapping on, the rack’s corner snaps to the grid', () => {
  const initial = getData(theme);
  initial.settings.panel.grid = { enabled: true, size: 20, guidesEnabled: false };
  const { last } = setup(initial);
  type('nwm-rack-originX', '101');
  type('nwm-rack-originY', '101');
  fireEvent.click(generateButton());
  const area = last().zones![0].area!;
  // The outline is the corner less its padding and label line.
  expect(area.x + 6).toBe(120);
  expect(area.y + 6 + zoneLabelLine(12, false)).toBe(120);
});

test('Outline off: no zone, and the label box is off too', () => {
  const { last } = setup();
  fireEvent.click(byId('nwm-rack-frame'));
  expect(byId('nwm-rack-title')).toBeDisabled();
  fireEvent.click(generateButton());
  expect(last().zones).toBeUndefined();
});

describe('the last rack can be replaced or removed, after asking', () => {
  test('Replace takes the old rack, its outline too, and adds the new one in one change', async () => {
    const { spy, initial, last } = setup();
    fireEvent.click(generateButton());
    const oldZone = last().zones![0].id;
    type('nwm-rack-title', 'Rack B2');
    fireEvent.click(within(form()).getByRole('button', { name: 'Replace last rack' }));
    expect(within(screen.getByRole('dialog')).getByText(/Replace the 46 nodes generated last/)).toBeInTheDocument();
    await confirmDelete();
    expect(spy).toHaveBeenCalledTimes(2);
    const wm = last();
    expect(wm.nodes.slice(0, 2)).toEqual(initial.nodes);
    expect(wm.nodes).toHaveLength(2 + 46);
    expect(wm.zones!.map((z) => z.label)).toEqual(['Rack B2']);
    expect(wm.zones![0].id).not.toBe(oldZone);
    expect(screen.getByRole('status')).toHaveTextContent('Replaced the last rack with Rack B2: 6 devices');
  });

  // #722: the automatic origin was taken from the map with the old rack
  // still on it, so each Replace put the new rack under the old one and it
  // walked down the map.
  test.each([
    ['an empty map', { ...getData(theme), nodes: [], links: [] }],
    ['a map with nodes', getData(theme)],
  ])(
    'Replace with X and Y blank and nothing changed puts the rack, outline and U numbers where they were, every time, on %s',
    async (_, map) => {
      const { last } = setup(map as Weathermap);
      fireEvent.click(generateButton());
      const placed = (wm: Weathermap) => ({
        nodes: wm.nodes.slice(map.nodes.length).map((n) => [n.label, n.position]),
        zones: (wm.zones ?? []).map((z) => z.area),
      });
      const first = placed(last());
      expect(first.nodes).toHaveLength(46);
      expect(first.nodes).toContainEqual(['U12', expect.anything()]);
      expect(first.zones).toHaveLength(1);
      for (let i = 0; i < 3; i++) {
        fireEvent.click(within(form()).getByRole('button', { name: 'Replace last rack' }));
        await confirmDelete();
        expect(placed(last())).toEqual(first);
      }
    }
  );

  test('Cancel leaves the rack', () => {
    const { spy } = setup();
    fireEvent.click(generateButton());
    fireEvent.click(within(form()).getByRole('button', { name: 'Remove last rack' }));
    cancelDelete();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  test('Remove gives back the map exactly as it was before Generate', async () => {
    const { initial, last } = setup();
    fireEvent.click(generateButton());
    fireEvent.click(within(form()).getByRole('button', { name: 'Remove last rack' }));
    await confirmDelete();
    expect(last()).toEqual(initial);
  });
});

test('every control is named; the devices are a named list; removing a device names it', () => {
  setup();
  const root = form();
  const named = new Set<Element>();
  Object.keys(getRoles(root)).forEach((role) =>
    within(root)
      .queryAllByRole(role, { name: /\S/ })
      .forEach((el) => named.add(el))
  );
  const unnamed = Array.from(root.querySelectorAll<HTMLElement>('input, button, [tabindex="0"]'))
    .filter((el) => !(el as HTMLInputElement).disabled && (el as HTMLInputElement).type !== 'hidden')
    .filter((el) => !named.has(el))
    .map((el) => el.outerHTML.slice(0, 120));
  expect(unnamed).toEqual([]);
  expect(within(root).getByRole('list', { name: 'Devices' })).toBeInTheDocument();
  expect(within(root).getByRole('button', { name: 'Remove Server 1' })).toBeInTheDocument();
  // Each row's fields are labelled, so the list reads row by row.
  expect(within(devices()[0]).getByLabelText('Height (U)')).toHaveValue(1);
});
