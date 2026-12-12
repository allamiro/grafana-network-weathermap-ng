// #722: every mapping row in the editor removes its mapping with the same
// button. The link's Status Mappings, the node's Threshold Mappings and a
// tooltip metric's value mappings had three: a plain bin, a filled red button
// and an outlined bin. Each is now the plain bin the scale values and the
// link status mappings use (an IconButton, trash-alt), named for the mapping
// it removes.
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
const Harness = ({ Form, initial }: { Form: Form; initial: Weathermap }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: deepFreeze(wm),
    onChange: setWm,
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <Form {...props} />;
};

const pickFirst = async () => {
  fireEvent.keyDown(screen.getAllByRole('combobox')[0], { key: 'ArrowDown' });
  fireEvent.click((await screen.findAllByRole('option'))[0]);
};

const map = () => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.links[0].statusMappings = [
    { value: 0, state: 'down' },
    { value: 1, state: 'up' },
  ];
  wm.links[0].tooltipMetrics = [
    {
      label: 'Session',
      queryA: 'bgp',
      valueMappings: [
        { value: 6, text: 'Established' },
        { value: 1, text: 'Idle' },
      ],
    },
  ];
  wm.nodes[0].statusValueMappings = [
    { value: 0, color: '#ff0000' },
    { value: 1, color: '#00ff00' },
  ];
  return wm;
};

// What the button looks like: its element, its classes (Grafana's styles for
// one component, variant and size) and its contents (the icon). Its name is
// left out, so two buttons that differ only by what they remove compare equal.
const look = (button: HTMLElement) => ({
  tag: button.tagName,
  className: button.className,
  contents: button.innerHTML,
  text: button.textContent,
});

test('the three kinds of mapping row remove with one button style, each named for its mapping (#722)', async () => {
  const wm = map();
  const link = render(<Harness Form={LinkForm} initial={wm} />);
  await pickFirst();
  const linkStatus = [1, 2].map((n) => screen.getByRole('button', { name: `Remove status mapping ${n}` }));
  const valueMappings = [1, 2].map((n) => screen.getByRole('button', { name: `Remove Metric 1 mapping ${n}` }));
  const linkLooks = [...linkStatus, ...valueMappings].map(look);
  link.unmount();

  render(<Harness Form={NodeForm} initial={wm} />);
  await pickFirst();
  fireEvent.click(screen.getByText('Status'));
  const nodeThresholds = [1, 2].map((n) => screen.getByRole('button', { name: `Remove threshold mapping ${n}` }));
  const looks = [...linkLooks, ...nodeThresholds.map(look)];

  // A bin and nothing else: no words beside it, the name is its label.
  expect(looks[0].text).toBe('');
  expect(looks[0].contents).toMatch(/<svg/);
  // the plain bin, never a filled or an outlined button
  expect(looks[0].className).not.toMatch(/destructive|secondary|outline/i);
  for (const other of looks.slice(1)) {
    expect(other).toEqual(looks[0]);
  }
});
