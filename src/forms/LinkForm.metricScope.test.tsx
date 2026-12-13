// The link editor's metric Scope (#557): Per side (the default, no key
// saved) shows the A and Z side query fields; Whole link saves scope 'link'
// and shows one Query field. A metric with only a Z side query keeps it as
// its one query. Back to Per side removes the key. The value the form is
// given is deep-frozen: a handler that writes into props.value throws.
import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { LinkForm } from './LinkForm';
import { LinkTooltipMetric, Weathermap } from 'types';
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

const open = async (...metrics: LinkTooltipMetric[]) => {
  const initial = handleVersionedStateUpdates(getData(theme), theme);
  initial.links[0].tooltipMetrics = metrics;
  const spy = jest.fn();
  render(<Harness initial={initial} spy={spy} />);
  let control: HTMLElement | null = screen.getByText('Select a link').parentElement;
  while (control && !control.querySelector('[role="combobox"]')) {
    control = control.parentElement;
  }
  fireEvent.keyDown(control!.querySelector('[role="combobox"]')!, { key: 'ArrowDown' });
  fireEvent.click((await screen.findAllByRole('option'))[0]);
  return spy;
};

const labels = () => Array.from(document.querySelectorAll('label')).map((l) => l.textContent);

describe('link editor: metric Scope (#557)', () => {
  test('Per side by default: both side query fields; Whole link: one Query field', async () => {
    const spy = await open({ label: 'Latency', queryA: 'lat' });
    expect((screen.getByLabelText('Per side') as HTMLInputElement).checked).toBe(true);
    expect(labels()).toEqual(expect.arrayContaining(['Metric 1 A Side Query', 'Metric 1 Z Side Query']));

    fireEvent.click(screen.getByLabelText('Whole link'));
    expect(last(spy).links[0].tooltipMetrics![0]).toEqual({ label: 'Latency', queryA: 'lat', scope: 'link' });
    expect(labels()).toContain('Metric 1 Query');
    expect(labels()).not.toContain('Metric 1 A Side Query');
    expect(labels()).not.toContain('Metric 1 Z Side Query');

    fireEvent.click(screen.getByLabelText('Per side'));
    expect(last(spy).links[0].tooltipMetrics![0]).toEqual({ label: 'Latency', queryA: 'lat' });
    expect(labels()).toContain('Metric 1 Z Side Query');
  });

  test('a metric with only a Z side query keeps it as its one query', async () => {
    const spy = await open({ label: 'Latency', queryZ: 'lat-back' });
    fireEvent.click(screen.getByLabelText('Whole link'));
    expect(last(spy).links[0].tooltipMetrics![0]).toEqual({ label: 'Latency', queryA: 'lat-back', scope: 'link' });
  });

  test('a metric with both queries keeps both: Whole link reads the A side one', async () => {
    const spy = await open({ label: 'Latency', queryA: 'lat', queryZ: 'lat-back' });
    fireEvent.click(screen.getByLabelText('Whole link'));
    expect(last(spy).links[0].tooltipMetrics![0]).toEqual({
      label: 'Latency',
      queryA: 'lat',
      queryZ: 'lat-back',
      scope: 'link',
    });
  });

  // A whole-link metric reads A, else the Z query kept from Per side. The
  // editor shows only the one Query field, so clearing it clears both: the
  // tooltip shows nothing, as the editor does.
  test('clearing a whole-link Query clears the kept Z side query too', async () => {
    const spy = await open({ label: 'Latency', queryA: 'lat', queryZ: 'lat-back', scope: 'link' });
    // Grafana's clearable Select clears on Backspace in an empty input.
    fireEvent.keyDown(screen.getByLabelText('Metric 1 Query'), { key: 'Backspace' });
    const m = last(spy).links[0].tooltipMetrics![0];
    expect(m.queryA).toBeUndefined();
    expect(m).not.toHaveProperty('queryZ');
    expect(m.scope).toBe('link');
  });
});

// Every query picker's label names its Select (inputId = the InlineField's
// htmlFor), so screen readers announce which query it picks and tests find it
// by its label. Two metrics, because the ids must differ per metric: a shared
// id would tie Metric 2's label to Metric 1's picker.
describe('link editor: query pickers are named by their labels', () => {
  const combobox = (label: string) => {
    const el = screen.getByLabelText(label);
    expect(el).toHaveAttribute('role', 'combobox');
    return el;
  };

  test('side, bandwidth and per-side metric queries', async () => {
    await open({ label: 'Latency', queryA: 'lat' });
    for (const label of ['A Side Query', 'Z Side Query', 'A Bandwidth Query', 'Z Bandwidth Query']) {
      combobox(label);
    }
    const a = combobox('Metric 1 A Side Query');
    const z = combobox('Metric 1 Z Side Query');
    expect(a).not.toBe(z);
  });

  test('each metric names its own picker, whole-link Query included', async () => {
    await open({ label: 'Latency', queryA: 'lat' }, { label: 'Loss', queryA: 'loss', scope: 'link' });
    const ids = ['Metric 1 A Side Query', 'Metric 1 Z Side Query', 'Metric 2 Query'].map((l) => combobox(l).id);
    expect(new Set(ids).size).toBe(3);
  });
});
