// The link editor's Capacity Label (#557): typing saves it, clearing it
// removes the key, so a link without one is saved exactly as before. The
// value the form is given is deep-frozen: a handler that writes into
// props.value throws.
import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { LinkForm } from './LinkForm';
import { Weathermap } from 'types';
import { getData, theme } from '../testData';
import { handleVersionedStateUpdates } from 'utils';
import { deepFreeze } from '../test/deepFreeze';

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
  return <LinkForm {...props} />;
};

const last = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];

test('link editor: typing a Capacity Label saves it; clearing it removes the key (#557)', async () => {
  const spy = jest.fn();
  render(<Harness initial={handleVersionedStateUpdates(getData(theme), theme)} spy={spy} />);
  let control: HTMLElement | null = screen.getByText('Select a link').parentElement;
  while (control && !control.querySelector('[role="combobox"]')) {
    control = control.parentElement;
  }
  fireEvent.keyDown(control!.querySelector('[role="combobox"]')!, { key: 'ArrowDown' });
  fireEvent.click((await screen.findAllByRole('option'))[0]);

  const field = screen.getByLabelText('Capacity Label') as HTMLInputElement;
  expect(field.value).toBe('');
  expect(field.placeholder).toBe('Bandwidth');
  fireEvent.change(field, { target: { value: 'Max-prefix limit' } });
  expect(last(spy).links[0].capacityLabel).toBe('Max-prefix limit');
  fireEvent.change(field, { target: { value: ' ' } });
  expect(last(spy).links[0]).not.toHaveProperty('capacityLabel');
});
