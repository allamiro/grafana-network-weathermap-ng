// Generate Port Grid (#267) as the editor runs it: inside the Nodes section,
// against a deep-frozen map, so an in-place write throws (#233).
import React, { useState } from 'react';
import { fireEvent, getRoles, render, screen, waitFor, within } from '@testing-library/react';
import { DataFrame, StandardEditorProps, toDataFrame } from '@grafana/data';
import { NodeForm } from './NodeForm';
import { Weathermap } from 'types';
import { getData, theme } from '../testData';
import { deepFreeze } from '../test/deepFreeze';
import { cancelDelete, confirmDelete } from '../test/confirmDelete';

const Harness = ({ initial, spy, data = [] }: { initial: Weathermap; spy: jest.Mock; data?: DataFrame[] }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: deepFreeze(wm),
    onChange: (v: Weathermap) => {
      spy(v);
      setWm(v);
    },
    context: { data },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <NodeForm {...props} />;
};

const setup = (initial = getData(theme), data: DataFrame[] = []) => {
  const spy = jest.fn();
  render(<Harness initial={initial} spy={spy} data={data} />);
  fireEvent.click(screen.getByRole('button', { name: 'Generate Port Grid' }));
  return { spy, initial, last: () => spy.mock.calls[spy.mock.calls.length - 1][0] as Weathermap };
};

const form = () => screen.getByTestId('port-grid-form');
const type = (label: string, v: string) =>
  fireEvent.change(within(form()).getByLabelText(label, { exact: false }), { target: { value: v } });
const generateButton = () => within(form()).getByRole('button', { name: /^Generate/ });

test('the generator is closed until asked for', () => {
  render(<Harness initial={getData(theme)} spy={jest.fn()} />);
  expect(screen.queryByTestId('port-grid-form')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Generate Port Grid' })).toBeInTheDocument();
});

test('Generate appends a 24-port faceplate in one change, leaving every existing node and link as it was', () => {
  const { spy, initial, last } = setup();
  fireEvent.click(generateButton());
  expect(spy).toHaveBeenCalledTimes(1);
  const wm = last();
  expect(wm).not.toBe(initial);
  // Appended after the existing nodes (links refer to nodes by id, but the
  // order is the paint order), which are untouched.
  expect(wm.nodes.slice(0, 2)).toEqual(initial.nodes);
  expect(wm.links).toEqual(initial.links);
  const ports = wm.nodes.slice(2);
  expect(ports.map((n) => n.label)).toEqual(Array.from({ length: 24 }, (_, i) => `Gi1/0/${i + 1}`));
  // The status line says what was added.
  expect(screen.getByRole('status')).toHaveTextContent('Added 24 nodes, Gi1/0/1 to Gi1/0/24.');
});

test('with X and Y blank, the block goes under the map, lined up with its leftmost node', () => {
  const { initial, last } = setup();
  fireEvent.click(generateButton());
  const left = Math.min(...initial.nodes.map((n) => n.position[0]));
  const bottom = Math.max(...initial.nodes.map((n) => n.position[1]));
  expect(last().nodes[2].position).toEqual([left, bottom + 60]);
  // The placeholders say so.
  expect(within(form()).getByLabelText('First port X')).toHaveAttribute('placeholder', `Auto: ${left}`);
});

test('typed X and Y place the first port; spacing and odd/even numbering place the rest', () => {
  const { last } = setup();
  type('First port X', '300');
  type('First port Y', '500');
  fireEvent.click(generateButton());
  const ports = last().nodes.slice(2);
  expect(ports[0].position).toEqual([300, 500]);
  expect(ports[1].position).toEqual([300, 532]);
  expect(ports[2].position).toEqual([356, 500]);
});

test('generated ports take the colors Add Node gives: the first node’s', () => {
  const initial = getData(theme);
  initial.nodes[0].colors = { font: '#010101', background: '#020202', border: '#030303', statusDown: '#040404' };
  const { last } = setup(initial);
  fireEvent.click(generateButton());
  expect(last().nodes[2].colors).toEqual(initial.nodes[0].colors);
});

test('a preset fills the form, and the button says how many ports it makes', () => {
  setup();
  fireEvent.click(within(form()).getByRole('button', { name: '48-port switch' }));
  expect(generateButton()).toHaveTextContent('Generate 48 ports');
  fireEvent.click(within(form()).getByRole('button', { name: 'PDU strip (24 outlets)' }));
  expect(within(form()).getByLabelText('Label pattern', { exact: false })).toHaveValue('Outlet {n}');
  expect(within(form()).getByText('Column by column')).toBeInTheDocument();
});

test('with grid snapping on, every port lands on the grid', () => {
  const initial = getData(theme);
  initial.settings.panel.grid = { enabled: true, size: 20, guidesEnabled: false };
  const { last } = setup(initial);
  type('First port X', '33');
  fireEvent.click(generateButton());
  for (const n of last().nodes.slice(2)) {
    expect(n.position[0] % 20).toBe(0);
    expect(n.position[1] % 20).toBe(0);
  }
});

test('settings it can’t use show next to their field, focus goes there, and nothing is added', async () => {
  const { spy } = setup();
  type('Ports', '0');
  type('Spacing down (px)', '-5');
  fireEvent.click(generateButton());
  expect(spy).not.toHaveBeenCalled();
  const ports = within(form()).getByLabelText('Ports');
  expect(ports).toHaveAttribute('aria-invalid', 'true');
  expect(within(form()).getByText('Port count must be a whole number from 1 to 1000.')).toBeInTheDocument();
  expect(within(form()).getByText('Vertical spacing must be more than 0.')).toBeInTheDocument();
  // Each message describes its input.
  expect(ports).toHaveAccessibleDescription('Port count must be a whole number from 1 to 1000.');
  await waitFor(() => expect(ports).toHaveFocus());
  // Fixed, the errors go and the ports are added.
  type('Ports', '4');
  type('Spacing down (px)', '30');
  fireEvent.click(generateButton());
  expect(spy).toHaveBeenCalledTimes(1);
  expect(within(form()).queryByText(/Port count must/)).not.toBeInTheDocument();
});

test('a blank number is reported, not replaced by the last good one', () => {
  const { spy } = setup();
  type('Spacing across (px)', '');
  fireEvent.click(generateButton());
  expect(spy).not.toHaveBeenCalled();
  expect(within(form()).getByText('Horizontal spacing must be more than 0.')).toBeInTheDocument();
});

test('the status query template binds each port and says how many match a series', () => {
  const series = (name: string) =>
    toDataFrame({
      fields: [
        { name: 'Time', values: [1] },
        { name: 'Value', values: [1], config: { displayNameFromDS: name } },
      ],
    });
  const { last } = setup(getData(theme), [series('ifOperStatus Gi1/0/1'), series('ifOperStatus Gi1/0/2')]);
  type('Status query', 'ifOperStatus {label}');
  expect(screen.getByTestId('port-grid-query-matches')).toHaveTextContent(
    '2 of 24 match a series in this panel’s data, e.g. ifOperStatus Gi1/0/1.'.replace('’', "'")
  );
  fireEvent.click(generateButton());
  const ports = last().nodes.slice(2);
  expect(ports[0].statusQuery).toBe('ifOperStatus Gi1/0/1');
  expect(ports[23].statusQuery).toBe('ifOperStatus Gi1/0/24');
  // Status colors are on by default.
  expect(ports[0].nodeStatusColorTarget).toBe('background');
});

test('a generated port is a plain node: it opens in the node editor and edits like one', () => {
  const { last } = setup();
  fireEvent.click(generateButton());
  const picker = screen.getAllByRole('combobox')[0];
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.click(screen.getByText('Gi1/0/5', { selector: '[role="option"] *, [role="option"]' }));
  fireEvent.change(screen.getByPlaceholderText('Node Label'), { target: { value: 'Uplink' } });
  expect(last().nodes[2 + 4].label).toBe('Uplink');
});

describe('the last block can be replaced or removed, after asking', () => {
  test('Generate again adds a second block; it never replaces without asking', () => {
    const { last } = setup();
    fireEvent.click(generateButton());
    fireEvent.click(generateButton());
    expect(last().nodes).toHaveLength(2 + 48);
  });

  test('Replace asks first; Cancel changes nothing', () => {
    const { spy } = setup();
    fireEvent.click(generateButton());
    fireEvent.click(within(form()).getByRole('button', { name: 'Replace last port grid' }));
    expect(within(screen.getByRole('dialog')).getByText(/Replace the 24 nodes generated last/)).toBeInTheDocument();
    cancelDelete();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  test('Replace swaps the block for one from the current settings in one change, keeping the other nodes', async () => {
    const { spy, initial, last } = setup();
    fireEvent.click(generateButton());
    const first = last()
      .nodes.slice(2)
      .map((n) => n.id);
    fireEvent.click(within(form()).getByRole('button', { name: '48-port switch' }));
    fireEvent.click(within(form()).getByRole('button', { name: 'Replace last port grid' }));
    await confirmDelete();
    expect(spy).toHaveBeenCalledTimes(2);
    const wm = last();
    expect(wm.nodes.slice(0, 2)).toEqual(initial.nodes);
    expect(wm.nodes).toHaveLength(2 + 48);
    expect(wm.nodes.some((n) => first.includes(n.id))).toBe(false);
    expect(screen.getByRole('status')).toHaveTextContent('Replaced the last port grid with 48 nodes');
    // Focus goes back to Generate, not the page.
    await waitFor(() => expect(generateButton()).toHaveFocus());
  });

  // #722: the automatic origin was taken from the map with the old block
  // still on it, so each Replace put the new block under the old one and it
  // walked down the map (Y 40, 132, 224, 316 on an empty map).
  test.each([
    ['an empty map', { ...getData(theme), nodes: [], links: [] }],
    ['a map with nodes', getData(theme)],
  ])(
    'Replace with X and Y blank and nothing changed puts the block where it was, every time, on %s',
    async (_, map) => {
      const { last } = setup(map as Weathermap);
      fireEvent.click(generateButton());
      const positions = (wm: Weathermap) => wm.nodes.slice(map.nodes.length).map((n) => n.position);
      const first = positions(last());
      expect(first).toHaveLength(24);
      for (let i = 0; i < 3; i++) {
        fireEvent.click(within(form()).getByRole('button', { name: 'Replace last port grid' }));
        await confirmDelete();
        expect(last().nodes).toHaveLength(map.nodes.length + 24);
        expect(positions(last())).toEqual(first);
      }
    }
  );

  test('Remove takes the block away and leaves the map as it was before Generate', async () => {
    const { initial, last } = setup();
    fireEvent.click(generateButton());
    fireEvent.click(within(form()).getByRole('button', { name: 'Remove last port grid' }));
    expect(within(screen.getByRole('dialog')).getByText('Remove the 24 nodes generated last?')).toBeInTheDocument();
    await confirmDelete();
    expect(last()).toEqual(initial);
    expect(within(form()).queryByRole('button', { name: /last port grid/ })).not.toBeInTheDocument();
    await waitFor(() => expect(generateButton()).toHaveFocus());
  });

  test('ports deleted by hand since are not counted, and the buttons go when none are left', () => {
    const { last } = setup(getData(theme));
    type('Ports', '1');
    type('Label pattern', 'Solo');
    fireEvent.click(generateButton());
    expect(last().nodes).toHaveLength(3);
    // Delete the one port with the node editor's own Clear All.
    fireEvent.click(screen.getByRole('button', { name: 'Clear All' }));
    return confirmDelete().then(() => {
      expect(within(form()).queryByRole('button', { name: /last port grid/ })).not.toBeInTheDocument();
    });
  });
});

test('every control in the generator is named, and the status line is announced', () => {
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
  // Labels are tied to their inputs, so clicking one focuses its box.
  for (const label of ['Ports', 'First port number', 'Rows', 'Columns', 'First port X']) {
    expect(within(root).getByLabelText(label)).toBeInTheDocument();
  }
  for (const label of ['Label pattern', 'Status query']) {
    expect(within(root).getByLabelText(label, { exact: false })).toBeInTheDocument();
  }
  expect(within(root).getByRole('status')).toHaveAttribute('aria-live', 'polite');
  // The presets are a named group.
  expect(within(root).getByRole('group', { name: 'Start from' })).toBeInTheDocument();
});

test('Odd / even turns off Rows and Columns, which it does not use', () => {
  setup();
  expect(within(form()).getByLabelText('Rows')).toBeDisabled();
  fireEvent.keyDown(within(form()).getByLabelText('Numbering'), { key: 'ArrowDown' });
  fireEvent.click(screen.getByText('Row by row', { selector: '[role="option"] *, [role="option"]' }));
  expect(within(form()).getByLabelText('Rows')).toBeEnabled();
});

test('a map with no nodes gets its block near the top left of the view, in Add Node’s colors', () => {
  const empty = () => {
    const wm = getData(theme);
    wm.nodes = [];
    wm.links = [];
    wm.settings.panel.offset = { x: -100, y: -50 };
    return wm;
  };
  // What Add Node gives the first node of a map.
  const addSpy = jest.fn();
  const { unmount } = render(<Harness initial={empty()} spy={addSpy} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add Node' }));
  const addNodeColors = addSpy.mock.calls[0][0].nodes[0].colors;
  unmount();

  const { last } = setup(empty());
  fireEvent.click(generateButton());
  expect(last().nodes[0].position).toEqual([140, 90]);
  expect(last().nodes[0].colors).toEqual(addNodeColors);
});
