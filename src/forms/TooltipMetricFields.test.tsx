// The tooltip metric fields the link and node editors share: Decimals and
// value mappings.
//
// The Decimals fields (#557): a metric's
// Decimals, and a link's Bandwidth Decimals. A whole number from 0 to 10 is
// saved; a fraction is rounded down and anything past the range clamped; an
// empty field removes the key, so a metric without an override is saved
// exactly as before. The value the form is given is deep-frozen: a handler
// that writes into props.value throws.
import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { LinkForm } from './LinkForm';
import { NodeForm } from './NodeForm';
import { Weathermap } from 'types';
import { getData, theme } from '../testData';
import { handleVersionedStateUpdates } from 'utils';
import { deepFreeze } from '../test/deepFreeze';

type Form = typeof LinkForm | typeof NodeForm;
const Harness = ({ Form, initial, spy }: { Form: Form; initial: Weathermap; spy: jest.Mock }) => {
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
  return <Form {...props} />;
};

const pickFirst = async (placeholder: string) => {
  let control: HTMLElement | null = screen.getByText(placeholder).parentElement;
  while (control && !control.querySelector('[role="combobox"]')) {
    control = control.parentElement;
  }
  fireEvent.keyDown(control!.querySelector('[role="combobox"]')!, { key: 'ArrowDown' });
  fireEvent.click((await screen.findAllByRole('option'))[0]);
};

const last = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
const type = (label: string, text: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value: text } });

const map = () => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.links[0].tooltipMetrics = [{ label: 'Prefixes', queryA: 'pfx' }];
  wm.nodes[0].tooltipMetrics = [{ label: 'Tunnels up', query: 'tunnels' }];
  return wm;
};

describe('editor Decimals fields (#557)', () => {
  test("a link metric's Decimals and the link's Bandwidth Decimals save, clamp and clear", async () => {
    const spy = jest.fn();
    render(<Harness Form={LinkForm} initial={map()} spy={spy} />);
    await pickFirst('Select a link');

    expect((screen.getByLabelText('Metric 1 Decimals') as HTMLInputElement).value).toBe('');
    type('Metric 1 Decimals', '0');
    expect(last(spy).links[0].tooltipMetrics![0].decimals).toBe(0);
    type('Metric 1 Decimals', '2.7');
    expect(last(spy).links[0].tooltipMetrics![0].decimals).toBe(2);
    type('Metric 1 Decimals', '25');
    expect(last(spy).links[0].tooltipMetrics![0].decimals).toBe(10);
    type('Metric 1 Decimals', '');
    expect(last(spy).links[0].tooltipMetrics![0]).not.toHaveProperty('decimals');

    type('Bandwidth Decimals', '2');
    expect(last(spy).links[0].bandwidthDecimals).toBe(2);
    type('Bandwidth Decimals', '-3');
    expect(last(spy).links[0].bandwidthDecimals).toBe(0);
    type('Bandwidth Decimals', '');
    expect(last(spy).links[0]).not.toHaveProperty('bandwidthDecimals');
  });

  test('the bandwidth hint uses the Bandwidth Decimals', async () => {
    const initial = map();
    initial.settings.link.linkDecimals = 1;
    initial.links[0].units = 'bps';
    initial.links[0].sides.A.bandwidth = 1.25e9;
    render(<Harness Form={LinkForm} initial={initial} spy={jest.fn()} />);
    await pickFirst('Select a link');
    expect(screen.getByTestId('nwm-bandwidth-hint-A').textContent).toBe('= 1.3  Gb/s');
    type('Bandwidth Decimals', '2');
    expect(screen.getByTestId('nwm-bandwidth-hint-A').textContent).toBe('= 1.25  Gb/s');
  });

  test("a node metric's Decimals saves and clears", async () => {
    const spy = jest.fn();
    render(<Harness Form={NodeForm} initial={map()} spy={spy} />);
    await pickFirst('Select a node');
    fireEvent.click(screen.getByText('Tooltip'));

    type('Metric 1 Decimals', '0');
    expect(last(spy).nodes[0].tooltipMetrics![0].decimals).toBe(0);
    type('Metric 1 Decimals', '');
    expect(last(spy).nodes[0].tooltipMetrics![0]).not.toHaveProperty('decimals');
  });
});

// Value mappings (#557): Add Value Mapping adds a row (0 and no text: a
// mapping without text matches nothing), each row edits its value and text,
// and removing the last row removes the key.
describe('editor value mappings (#557)', () => {
  test.each([
    ['link', LinkForm, 'Select a link', (wm: Weathermap) => wm.links[0].tooltipMetrics![0]],
    ['node', NodeForm, 'Select a node', (wm: Weathermap) => wm.nodes[0].tooltipMetrics![0]],
  ] as const)('a %s metric adds, edits and removes value mappings', async (_kind, Form, placeholder, metricOf) => {
    const spy = jest.fn();
    render(<Harness Form={Form} initial={map()} spy={spy} />);
    await pickFirst(placeholder);
    if (Form === NodeForm) {
      fireEvent.click(screen.getByText('Tooltip'));
    }
    expect(screen.queryByLabelText('Metric 1 mapping 1 value')).toBeNull();

    fireEvent.click(screen.getByLabelText('Add value mapping to Metric 1'));
    expect(metricOf(last(spy)).valueMappings).toEqual([{ value: 0, text: '' }]);
    type('Metric 1 mapping 1 value', '6');
    type('Metric 1 mapping 1 text', 'Established');
    fireEvent.click(screen.getByLabelText('Add value mapping to Metric 1'));
    type('Metric 1 mapping 2 value', '1');
    type('Metric 1 mapping 2 text', 'Idle');
    expect(metricOf(last(spy)).valueMappings).toEqual([
      { value: 6, text: 'Established' },
      { value: 1, text: 'Idle' },
    ]);

    // A value that isn't a number keeps the one it had.
    type('Metric 1 mapping 2 value', '');
    expect(metricOf(last(spy)).valueMappings![1].value).toBe(1);

    fireEvent.click(screen.getByLabelText('Remove Metric 1 mapping 1'));
    expect(metricOf(last(spy)).valueMappings).toEqual([{ value: 1, text: 'Idle' }]);
    fireEvent.click(screen.getByLabelText('Remove Metric 1 mapping 1'));
    expect(metricOf(last(spy))).not.toHaveProperty('valueMappings');
  });

  // One compact row per mapping (value -> text -> remove) under one caption
  // line, so a row fits the options pane at its default width. The text and
  // its remove button share a group, so a narrow pane wraps them together and
  // never leaves the button on a line by itself.
  test('each mapping is one row: value, then the text and its remove button together', async () => {
    const initial = map();
    initial.links[0].tooltipMetrics![0].valueMappings = [
      { value: 6, text: 'Established' },
      { value: 1, text: 'Idle' },
    ];
    render(<Harness Form={LinkForm} initial={initial} spy={jest.fn()} />);
    await pickFirst('Select a link');

    expect(screen.getAllByText('Value')).toHaveLength(1);
    expect(screen.getAllByText('Shows')).toHaveLength(1);
    for (const n of [1, 2]) {
      const value = screen.getByLabelText(`Metric 1 mapping ${n} value`);
      const text = screen.getByLabelText(`Metric 1 mapping ${n} text`);
      const remove = screen.getByLabelText(`Remove Metric 1 mapping ${n}`);
      const group = remove.parentElement!;
      expect(group.contains(text)).toBe(true);
      expect(group.contains(value)).toBe(false);
      const row = group.parentElement!;
      expect(row.contains(value)).toBe(true);
      expect(row.querySelectorAll('input')).toHaveLength(2);
    }
  });
});
