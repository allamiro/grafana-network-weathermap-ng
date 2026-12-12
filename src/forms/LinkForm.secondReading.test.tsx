// The link editor's second reading (#470): each side gets a "Second reading
// at <node>" query select under its query, and the link a "Second reading
// units" field once a side has one. Clearing removes the key, and clearing the last one
// removes the unit too, so a link without a second reading is saved exactly
// as before. The value the form is given is deep-frozen: a handler that
// writes into props.value throws.
import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StandardEditorProps, toDataFrame } from '@grafana/data';
import { setTemplateSrv, TemplateSrv } from '@grafana/runtime';
import { LinkForm } from './LinkForm';
import { Weathermap } from 'types';
import { getData2, theme } from '../testData';
import { handleVersionedStateUpdates } from 'utils';
import { deepFreeze } from '../test/deepFreeze';
import { confirmDelete } from '../test/confirmDelete';

const frame = (refId: string, name: string) =>
  toDataFrame({
    refId,
    fields: [
      { name: 'Time', values: [1, 2] },
      { name: 'Value', values: [10, 20], config: { displayNameFromDS: name } },
    ],
  });
const FRAMES = [
  frame('A', 'rx-power'),
  frame('B', 'traffic-in'),
  frame('C', 'traffic-out'),
  // Long names that differ only at the end, as one query's series often do.
  frame('D', 'TRAFFIC core-a core-b tx'),
  frame('E', 'TRAFFIC core-a core-b rx'),
];

const Harness = ({ initial, onChangeSpy }: { initial: Weathermap; onChangeSpy: jest.Mock }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: deepFreeze(wm),
    onChange: (v: Weathermap) => {
      onChangeSpy(v);
      setWm(v);
    },
    context: { data: FRAMES },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <LinkForm {...props} />;
};

const selectFirstLink = async () => {
  let control: HTMLElement | null = screen.getByText('Select a link').parentElement;
  while (control && !control.querySelector('[role="combobox"]')) {
    control = control.parentElement;
  }
  fireEvent.keyDown(control!.querySelector('[role="combobox"]')!, { key: 'ArrowDown' });
  fireEvent.click((await screen.findAllByText(/Node A/))[0]);
};

const pick = async (label: string, option: string) => {
  fireEvent.keyDown(screen.getByLabelText(label), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText(option, { selector: '[role="option"] *' }));
};
// Grafana's clearable Select clears on Backspace in an empty input.
const clear = (label: string) => fireEvent.keyDown(screen.getByLabelText(label), { key: 'Backspace' });

const last = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
// How a field lays out its label and control: 'column' puts the label above
// the control, 'row' beside it. Read from the box that holds both.
const labelFlow = (labelText: string, control: HTMLElement): string => {
  let box: HTMLElement | null = screen.getByText(labelText).closest('label')!.parentElement;
  while (box && !box.contains(control)) {
    box = box.parentElement;
  }
  return getComputedStyle(box!).flexDirection;
};
const map = () => handleVersionedStateUpdates(getData2(theme), theme);
// A node's label as the node editor saves it (#225): a new node object in
// wm.nodes. The link keeps its own copy of the node as it was (#714).
const setNodeLabel = (wm: Weathermap, id: string, label: string) => {
  wm.nodes = wm.nodes.map((n) => (n.id === id ? { ...n, label } : n));
};
// Pick the first link whatever its ends are called.
const pickFirstLink = async () => {
  let control: HTMLElement | null = screen.getByText('Select a link').parentElement;
  while (control && !control.querySelector('[role="combobox"]')) {
    control = control.parentElement;
  }
  fireEvent.keyDown(control!.querySelector('[role="combobox"]')!, { key: 'ArrowDown' });
  fireEvent.click((await screen.findAllByRole('option'))[0]);
};

describe('link editor: second reading (#470)', () => {
  test('each side has a second reading select under its query; the unit field waits for one', async () => {
    render(<Harness initial={map()} onChangeSpy={jest.fn()} />);
    await selectFirstLink();

    const order = Array.from(document.querySelectorAll('label')).map((l) => l.textContent);
    expect(order.indexOf('Second reading at Node A')).toBe(order.indexOf('A Side Query') + 1);
    expect(order.indexOf('Second reading at Node B')).toBe(order.indexOf('Z Side Query') + 1);
    expect(screen.queryByText('Second reading units')).toBeNull();
    expect(screen.queryByText('Second reading label')).toBeNull();
    // One wording everywhere: never "2nd".
    expect(document.body.textContent).not.toMatch(/2nd/i);
  });

  test("a side's second reading is named by its end: its Direction Label, else its node, never a bare letter", async () => {
    const initial = map();
    initial.links[0].sides.A.directionLabel = 'Upstream';
    setNodeLabel(initial, initial.links[0].nodes[1].id, 'core-router-ams-01.example.net');
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    await selectFirstLink();

    // The Direction Label wins over the node, as in the link tooltip (#596).
    expect(screen.getByLabelText('Second reading, Upstream').id).toBe('nwm-link-secondary-query-A');
    // A long node name is shown whole: the label sits above the select, so
    // it wraps instead of narrowing the select.
    const z = screen.getByLabelText('Second reading at core-router-ams-01.example.net');
    expect(z.id).toBe('nwm-link-secondary-query-Z');
    expect(labelFlow('Second reading at core-router-ams-01.example.net', z)).toBe('column');
    const labels = Array.from(document.querySelectorAll('label')).map((l) => l.textContent);
    expect(labels.filter((t) => /^[AZ] (2nd|Second)/i.test(t ?? ''))).toEqual([]);
  });

  test('a side whose node has no label falls back to its side, not a bare letter', async () => {
    const initial = map();
    setNodeLabel(initial, initial.links[0].nodes[0].id, '  ');
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    await pickFirstLink();
    // "A side", as the tooltip names a side whose node has no label.
    expect(screen.getByLabelText('Second reading, A side').id).toBe('nwm-link-secondary-query-A');
  });

  // A rename leaves the link's copy of the node behind (#714). The field is
  // named after the node as the map has it now, as the A Side select and the
  // link tooltip are, not after the stale copy.
  test("a renamed node names its side's second reading by its new label, not the link's old copy", async () => {
    const initial = map();
    const copy = initial.links[0].nodes[0];
    setNodeLabel(initial, copy.id, 'CORE-RENAMED');
    expect(initial.links[0].nodes[0].label).toBe(copy.label);
    expect(copy.label).not.toBe('CORE-RENAMED');
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    await pickFirstLink();
    expect(screen.getByLabelText('Second reading at CORE-RENAMED').id).toBe('nwm-link-secondary-query-A');
    expect(screen.queryByText(`Second reading at ${copy.label}`)).toBeNull();
  });

  test('the second reading units picker has a label of its own, set above it so the picker gets the row', async () => {
    const initial = map();
    initial.links[0].sides.A.secondaryQuery = 'traffic-in';
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    await selectFirstLink();

    // The label names the picker's input (Grafana's UnitPicker takes no id
    // before Grafana 13, so it had none).
    const input = screen.getByLabelText('Second reading units');
    expect(input.tagName).toBe('INPUT');
    expect(input).toHaveAttribute('placeholder', 'Choose');
    // The label sits above the picker, not beside it: beside it, the long
    // label left the picker too narrow for a unit name in the options pane.
    expect(labelFlow('Second reading units', input)).toBe('column');
    // Link Units, a short label, stays an inline row.
    const linkUnits = screen.getByText('Link Units', { selector: 'label' });
    const linkUnitsInput = linkUnits.parentElement!.querySelector<HTMLElement>('input[placeholder="Choose"]')!;
    expect(labelFlow('Link Units', linkUnitsInput)).toBe('row');
    // The second reading label field is laid out the same way.
    expect(labelFlow('Second reading label', screen.getByLabelText('Second reading label'))).toBe('column');
  });

  test('choosing a second reading saves it on that side only', async () => {
    const spy = jest.fn();
    const initial = map();
    const before = JSON.stringify(initial);
    render(<Harness initial={initial} onChangeSpy={spy} />);
    await selectFirstLink();

    await pick('Second reading at Node A', 'traffic-in');
    const next = last(spy);
    expect(next).not.toBe(initial);
    expect(next.links[0].sides.A.secondaryQuery).toBe('traffic-in');
    expect('secondaryQuery' in next.links[0].sides.Z).toBe(false);
    expect(next.links[1]).toEqual(initial.links[1]);
    // Nothing else changed, and the value the form was given is untouched.
    const { secondaryQuery, ...restA } = next.links[0].sides.A;
    expect(restA).toEqual(initial.links[0].sides.A);
    expect(JSON.stringify(initial)).toBe(before);

    // Now the unit field is there, and saves the link's second reading unit.
    expect(screen.getByText('Second reading units')).toBeInTheDocument();
    const unitInput = screen.getByLabelText('Second reading units');
    const comboboxes = new Set(document.querySelectorAll('[role="combobox"]'));
    fireEvent.keyDown(unitInput, { key: 'd' });
    const search = Array.from(document.querySelectorAll<HTMLInputElement>('[role="combobox"]')).find(
      (c) => !comboboxes.has(c)
    )!;
    fireEvent.change(search, { target: { value: 'dBm' } });
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('option', { name: /Decibel-milliwatt \(dBm\)/ }));
    expect(last(spy).links[0].secondaryUnits).toBe('dBm');
    expect(last(spy).links[0].sides.A.secondaryQuery).toBe('traffic-in');
  });

  test('clearing a second reading removes its key; clearing the last one removes the unit and name too', async () => {
    const spy = jest.fn();
    const initial = map();
    const plain = structuredClone(initial);
    initial.links[0].sides.A.secondaryQuery = 'traffic-in';
    initial.links[0].sides.Z.secondaryQuery = 'traffic-out';
    initial.links[0].secondaryUnits = 'bps';
    initial.links[0].secondaryLabel = 'Traffic';
    render(<Harness initial={initial} onChangeSpy={spy} />);
    await selectFirstLink();

    clear('Second reading at Node A');
    expect('secondaryQuery' in last(spy).links[0].sides.A).toBe(false);
    expect(last(spy).links[0].sides.Z.secondaryQuery).toBe('traffic-out');
    expect(last(spy).links[0].secondaryUnits).toBe('bps');
    expect(last(spy).links[0].secondaryLabel).toBe('Traffic');

    clear('Second reading at Node B');
    // Back to the link as it was saved before it had a second reading.
    expect(JSON.stringify(last(spy))).toBe(JSON.stringify(plain));
    expect(screen.queryByText('Second reading units')).toBeNull();
  });
  test('a saved second reading the data does not return still shows, and can be cleared', async () => {
    // A template variable, or a series that's missing right now: the select
    // must show the saved query, not claim "None" while the label shows it.
    const spy = jest.fn();
    const initial = map();
    initial.links[0].sides.A.secondaryQuery = 'bps-$site';
    render(<Harness initial={initial} onChangeSpy={spy} />);
    await selectFirstLink();

    // Marked, like a missing scale profile, so it doesn't read as working.
    const shown = screen.getByTitle('(no data) bps-$site');
    expect(shown.firstElementChild).toHaveTextContent('(no data)');
    expect(shown).toHaveTextContent('(no data)bps-$site');
    clear('Second reading at Node A');
    expect(last(spy).links[0].sides.A.secondaryQuery).toBeUndefined();
  });

  test('a returned second reading, or a variable that resolves to one, is not marked missing', async () => {
    setTemplateSrv({ replace: (s: string) => s.replace(/\$dir/g, 'in') } as unknown as TemplateSrv);
    try {
      const initial = map();
      initial.links[0].sides.A.secondaryQuery = 'traffic-out';
      initial.links[0].sides.Z.secondaryQuery = 'traffic-$dir';
      render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
      await selectFirstLink();
      expect(screen.getByText('traffic-out')).toBeInTheDocument();
      expect(screen.getByText('traffic-$dir')).toBeInTheDocument();
      expect(screen.queryByText(/\(no data\)/)).toBeNull();
    } finally {
      setTemplateSrv(undefined as unknown as TemplateSrv);
    }
  });

  test("without its own unit, the second reading units hint names the link's unit, as the panel reads it", async () => {
    const hint = () => screen.queryByTestId('nwm-link-secondary-units-from-link');
    // No Link Units, no default: bps.
    const initial = map();
    initial.links[0].sides.A.secondaryQuery = 'traffic-in';
    const first = render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    await selectFirstLink();
    expect(hint()).toHaveTextContent('Same as the link (b/s). Pick a unit to override it.');
    first.unmount();

    // On a value-mode profile with no Link Units: the profile's unit (#469).
    const onProfile = map();
    onProfile.links[0].sides.A.secondaryQuery = 'traffic-in';
    onProfile.scaleProfiles = [
      { id: 'rx', name: 'Optical Rx', mode: 'value', unit: 'dBm', signedValues: true, thresholds: [] },
    ];
    onProfile.links[0].scaleProfile = 'rx';
    const second = render(<Harness initial={onProfile} onChangeSpy={jest.fn()} />);
    await selectFirstLink();
    expect(hint()).toHaveTextContent('Same as the link (dBm). Pick a unit to override it.');
    second.unmount();

    // A unit of its own: no hint.
    const own = map();
    own.links[0].sides.A.secondaryQuery = 'traffic-in';
    own.links[0].units = 'dBm';
    own.links[0].secondaryUnits = 'bps';
    render(<Harness initial={own} onChangeSpy={jest.fn()} />);
    await selectFirstLink();
    expect(hint()).toBeNull();
  });

  test('a long second reading name is cut in the middle, so its end tells A and Z apart', async () => {
    const initial = map();
    initial.links[0].sides.A.secondaryQuery = 'TRAFFIC core-a core-b tx';
    initial.links[0].sides.Z.secondaryQuery = 'TRAFFIC core-a core-b rx';
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    await selectFirstLink();
    // The start can shrink to an ellipsis; the end is a run of its own that
    // doesn't; the full name is the title.
    const parts = (title: string) =>
      Array.from(screen.getByTitle(title).children).map((el) => [
        el.textContent,
        (el as HTMLElement).style.flexShrink,
        (el as HTMLElement).style.textOverflow,
      ]);
    expect(parts('TRAFFIC core-a core-b tx')).toEqual([
      ['TRAFFIC core-a', '1', 'ellipsis'],
      ['core-b tx', '0', ''],
    ]);
    expect(parts('TRAFFIC core-a core-b rx')).toEqual([
      ['TRAFFIC core-a', '1', 'ellipsis'],
      ['core-b rx', '0', ''],
    ]);
  });

  test('a long missing second reading keeps its (no data) mark first', async () => {
    const initial = map();
    initial.links[0].sides.A.secondaryQuery = 'TRAFFIC retired-port tx';
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    await selectFirstLink();
    const parts = Array.from(screen.getByTitle('(no data) TRAFFIC retired-port tx').children).map(
      (el) => el.textContent
    );
    expect(parts).toEqual(['(no data)', 'TRAFFIC retired-port', 'tx']);
  });

  test('the second reading label saves its name, and an empty one removes the key', async () => {
    const spy = jest.fn();
    const initial = map();
    initial.links[0].sides.A.secondaryQuery = 'traffic-in';
    render(<Harness initial={initial} onChangeSpy={spy} />);
    await selectFirstLink();

    const input = screen.getByLabelText('Second reading label');
    fireEvent.change(input, { target: { value: 'Traffic' } });
    expect(last(spy).links[0].secondaryLabel).toBe('Traffic');
    expect(initial.links[0]).not.toHaveProperty('secondaryLabel');

    fireEvent.change(screen.getByLabelText('Second reading label'), { target: { value: '  ' } });
    expect(last(spy).links[0]).not.toHaveProperty('secondaryLabel');
  });

  test('a partial saved link with no Z side still opens in the editor (#392)', async () => {
    // Hand-edited or partially provisioned links can lack a side. The editor
    // must render them so they can be repaired or removed.
    const spy = jest.fn();
    const initial = map();
    delete (initial.links[0].sides as Partial<Weathermap['links'][number]['sides']>).Z;
    render(<Harness initial={initial} onChangeSpy={spy} />);
    await selectFirstLink();

    expect(screen.getByLabelText('Second reading at Node A')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Delete Link/ }));
    await confirmDelete();
    expect(last(spy).links.map((l) => l.id)).not.toContain(initial.links[0].id);
  });
});
