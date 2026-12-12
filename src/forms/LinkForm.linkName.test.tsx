// The link editor's Link Name (#557): a text field at the top of the link's
// options, and the link list shows the name before the link's ends. A blank
// name removes the key, so a link without one is saved exactly as before. The
// value the form is given is deep-frozen: a handler that writes into
// props.value throws.
import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  FieldType,
  getDefaultRelativeTimeRange,
  LoadingState,
  PanelProps,
  StandardEditorProps,
  toDataFrame,
} from '@grafana/data';
import { LinkForm } from './LinkForm';
import { WeathermapPanel } from '../WeathermapPanel';
import { SimpleOptions, Weathermap } from 'types';
import { getData2, theme } from '../testData';
import { addViaToLink, handleVersionedStateUpdates } from 'utils';
import { deepFreeze } from '../test/deepFreeze';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TooltipPlugin: () => null,
}));

const Harness = ({ initial, onChangeSpy }: { initial: Weathermap; onChangeSpy: jest.Mock }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: deepFreeze(wm),
    onChange: (v: Weathermap) => {
      onChangeSpy(v);
      setWm(v);
    },
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <LinkForm {...props} />;
};

const openPicker = async () => {
  let control: HTMLElement | null = screen.getByText('Select a link').parentElement;
  while (control && !control.querySelector('[role="combobox"]')) {
    control = control.parentElement;
  }
  fireEvent.keyDown(control!.querySelector('[role="combobox"]')!, { key: 'ArrowDown' });
  return (await screen.findAllByRole('option')).map((o) => o.textContent);
};

const last = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
const map = () => handleVersionedStateUpdates(getData2(theme), theme);

describe('link editor: Link Name (#557)', () => {
  test('the link list shows a named link as "name (A <> Z)" and an unnamed one by its ends', async () => {
    const initial = map();
    initial.links[1].name = 'VPN tunnel 2';
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    expect(await openPicker()).toEqual(['Node A <> Node B', 'VPN tunnel 2 (Node A <> Node B)']);
  });

  test('typing a name saves it; clearing it removes the key', async () => {
    const spy = jest.fn();
    render(<Harness initial={map()} onChangeSpy={spy} />);
    await openPicker();
    fireEvent.click(screen.getAllByRole('option')[0]);

    const field = screen.getByLabelText('Link Name') as HTMLInputElement;
    expect(field.value).toBe('');
    fireEvent.change(field, { target: { value: 'VPN tunnel 1' } });
    expect(last(spy).links[0].name).toBe('VPN tunnel 1');
    expect(last(spy).links[1]).not.toHaveProperty('name');

    fireEvent.change(field, { target: { value: '  ' } });
    expect(last(spy).links[0]).not.toHaveProperty('name');
  });
});

// A link through VIA nodes is one link, named by its first segment (#722):
// the tooltip header and the screen-reader name read that segment's name. So
// the Link Name field of any segment of the chain shows and sets the first
// segment's name, and the link list labels every segment with it. Each
// segment's own saved name is left as it is.
describe('link editor: Link Name on a link through a VIA node (#722)', () => {
  const series = () => [
    toDataFrame({
      fields: [
        { name: 'Time', type: FieldType.time, values: [1000, 2000] },
        { name: 'out', type: FieldType.number, values: [100, 250] },
        { name: 'in', type: FieldType.number, values: [100, 500] },
      ],
    }),
  ];

  // The panel drawing the map the editor saved.
  const renderPanel = (wm: Weathermap) => {
    const timeRange = getDefaultRelativeTimeRange();
    const props = {
      id: 1,
      data: { state: LoadingState.Done, series: series(), timeRange },
      timeRange,
      timeZone: 'utc',
      options: { weathermap: wm },
      width: 600,
      height: 400,
      onOptionsChange: jest.fn(),
    } as unknown as PanelProps<SimpleOptions>;
    return render(<WeathermapPanel {...props} />);
  };

  // The tooltip header of drawn link `i`, hovered on its A half.
  const header = (i: number) => {
    fireEvent.mouseMove(screen.getAllByTestId('link')[i].querySelectorAll('polyline')[0], {
      clientX: 100,
      clientY: 150,
    });
    return screen.getByTestId('weathermap-link-tooltip').children[0].textContent;
  };

  const linkTargets = () =>
    Array.from(screen.getByTestId('weathermap-a11y-layer').querySelectorAll('[data-a11y-target^="link:"]')).map((el) =>
      el.getAttribute('aria-label')
    );

  // Node A <> VIA <> Node B, then the second Node A <> Node B link.
  const chained = () => {
    const wm = addViaToLink(map(), map().links[0].id, theme);
    wm.links[0].sides.A.query = 'out';
    wm.links[1].sides.Z.query = 'in';
    return wm;
  };

  const openSegment = async (i: number) => {
    await openPicker();
    fireEvent.click(screen.getAllByRole('option')[i]);
    return screen.getByLabelText('Link Name') as HTMLInputElement;
  };

  test('a name typed on the segment after the VIA names the whole link, in the tooltip and for screen readers', async () => {
    const initial = chained();
    const first = initial.links[0].id;
    const second = initial.links[1].id;
    const spy = jest.fn();
    const editor = render(<Harness initial={initial} onChangeSpy={spy} />);
    const field = await openSegment(1);
    expect(field.value).toBe('');

    fireEvent.change(field, { target: { value: 'Backbone' } });
    const saved = last(spy);
    expect(saved.links.find((l) => l.id === first)!.name).toBe('Backbone');
    expect(saved.links.find((l) => l.id === second)).not.toHaveProperty('name');
    // The field shows the name the link is shown by.
    expect(field.value).toBe('Backbone');
    // The link list labels both segments with it.
    fireEvent.keyDown(document.getElementById('nwm-link-picker')!, { key: 'ArrowDown' });
    const labels = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(labels.slice(0, 2).every((l) => l?.startsWith('Backbone ('))).toBe(true);
    editor.unmount();

    renderPanel(saved);
    expect(header(1)).toBe('Backbone');
    expect(header(0)).toBe('Backbone');
    expect(linkTargets()[0]).toMatch(/^Backbone, Node A to Node B, /);
  });

  test('clearing the name on the segment after the VIA clears the name the link is shown by', async () => {
    const initial = chained();
    initial.links[0].name = 'Backbone';
    // A stale name of its own on the second segment is not the link's name,
    // and is left alone.
    initial.links[1].name = 'Old segment name';
    const spy = jest.fn();
    const editor = render(<Harness initial={initial} onChangeSpy={spy} />);
    const field = await openSegment(1);
    expect(field.value).toBe('Backbone');

    fireEvent.change(field, { target: { value: '' } });
    const saved = last(spy);
    expect(saved.links[0]).not.toHaveProperty('name');
    expect(saved.links[1].name).toBe('Old segment name');
    expect(field.value).toBe('');
    editor.unmount();

    renderPanel(saved);
    expect(header(1)).toBe('Node A → Node B');
    expect(linkTargets()[0]).toMatch(/^Node A to Node B, /);
  });
});
