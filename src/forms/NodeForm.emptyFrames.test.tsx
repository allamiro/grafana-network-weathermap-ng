// #622: a query that matches nothing comes back from Prometheus as a frame with
// no fields, and a frame may hold a time column alone. The node editor builds
// its query options on every render, and it logged "No value field found" for
// each such frame each time, as the link tooltip graph did on hover (#570).
// Frames with no series are skipped quietly; a frame that can't be read for
// another reason is reported once, naming its query.
import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { DataFrame, FieldType, StandardEditorProps, toDataFrame } from '@grafana/data';
import { NodeForm } from './NodeForm';
import { LinkForm } from './LinkForm';
import { Weathermap } from 'types';
import { getData, theme } from '../testData';

const Harness = ({ form: Form, data }: { form: typeof NodeForm | typeof LinkForm; data: DataFrame[] }) => {
  const [wm, setWm] = useState(() => getData(theme));
  const props = {
    value: wm,
    onChange: setWm,
    context: { data },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <Form {...props} />;
};

const series = (refId: string, name: string) =>
  toDataFrame({
    refId,
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name, type: FieldType.number, values: [1, 1] },
    ],
  });
// What Prometheus returns for a query that matches nothing.
const noSeries = (refId: string) => toDataFrame({ refId, fields: [] });
// A time column with no values beside it.
const timeOnly = (refId: string) =>
  toDataFrame({ refId, fields: [{ name: 'Time', type: FieldType.time, values: [1000, 2000] }] });
// A frame that fails to read for another reason: its value field throws when
// its display name is worked out.
const unreadable = (refId: string) => {
  const frame = series(refId, 'broken');
  Object.defineProperty(frame.fields[1], 'config', {
    get() {
      throw new Error('unreadable field');
    },
  });
  return frame;
};
// Each test uses its own query ids: the once-only diagnostic remembers them
// for the whole page.

// Opens node A's Status and Tooltip sections: each click renders the editor again.
const openNodeA = async () => {
  fireEvent.keyDown(screen.getAllByRole('combobox')[0], { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Node A'));
  fireEvent.click(screen.getByText('Status'));
  fireEvent.click(screen.getByText('Tooltip'));
};

const statusOptions = async () => {
  let el: HTMLElement | null = screen.getByText('Query', { selector: 'label' });
  while (el && !el.querySelector('[role="combobox"]')) {
    el = el.parentElement;
  }
  fireEvent.keyDown(within(el!).getByRole('combobox'), { key: 'ArrowDown' });
  return (await screen.findAllByRole('option')).map((o) => o.textContent);
};

let warn: jest.SpyInstance;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

describe('the node editor with queries that returned nothing (#622)', () => {
  test('a frame with no fields: its series are offered, and nothing is logged on any render', async () => {
    render(<Harness form={NodeForm} data={[noSeries('A'), series('B', 'up core-a'), noSeries('C')]} />);
    await openNodeA();
    expect(await statusOptions()).toEqual(['up core-a']);
    expect(warn).not.toHaveBeenCalled();
  });

  test('a frame with a time column alone: nothing logged', async () => {
    render(<Harness form={NodeForm} data={[timeOnly('D'), series('E', 'up core-b')]} />);
    await openNodeA();
    expect(await statusOptions()).toEqual(['up core-b']);
    expect(warn).not.toHaveBeenCalled();
  });

  test('a frame that fails to read for another reason is reported once, naming its query', async () => {
    const data = [unreadable('Broken'), series('F', 'up core-c')];
    const { unmount } = render(<Harness form={NodeForm} data={data} />);
    await openNodeA();
    unmount();
    // Opened again later: a new editor, still offering the readable series.
    render(<Harness form={NodeForm} data={data} />);
    await openNodeA();
    expect(await statusOptions()).toEqual(['up core-c']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('query Broken');
    expect(warn.mock.calls[0][1]).toEqual(new Error('unreadable field'));
  });
});

// The link editor builds its options the same way (buildQueryOptions).
describe('the link editor with a frame that fails to read (#622)', () => {
  test('is reported once over every render, naming its query', () => {
    const data = [unreadable('BrokenLink'), series('G', 'in core-a'), noSeries('H')];
    const { rerender } = render(<Harness form={LinkForm} data={data} />);
    for (let i = 0; i < 3; i++) {
      rerender(<Harness form={LinkForm} data={[...data]} />);
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('query BrokenLink');
  });
});
