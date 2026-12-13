// #614: the node editor's Status and tooltip-metric pickers offered one option
// per frame, named after its first numeric field. A wide frame (Infinity and
// InfluxDB 3 in Time series format, Zabbix with data alignment, SQL in Table
// format, joins) carries one bindable series per value field (#260), so a node
// bound to a later series showed "Select query" although the map resolved it.
// The link pickers already listed every series (buildQueryOptions).
import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { DataFrame, FieldType, StandardEditorProps, toDataFrame } from '@grafana/data';
import { NodeForm } from './NodeForm';
import { Weathermap } from 'types';
import { buildQueryOptions, getValueSeries, nodeStatus, numericTimeColumn } from 'utils';
import { getData, theme } from '../testData';
import { deepFreeze } from '../test/deepFreeze';

const Harness = ({
  initial,
  onChangeSpy,
  data,
}: {
  initial: Weathermap;
  onChangeSpy: jest.Mock;
  data: DataFrame[];
}) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: deepFreeze(wm),
    onChange: (v: Weathermap) => {
      onChangeSpy(v);
      setWm(v);
    },
    context: { data },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <NodeForm {...props} />;
};

const SERIES = ['STATUS SBU', 'STATUS ONT-H', 'RX ONT-H'];
const TIMES = [1797000380000, 1797000395000, 1797000410000];

// Infinity, JSON or CSV with the backend parser, Time series format: one wide
// frame named after its query, one "Value" field per series, labelled with it
// (captured from Infinity 4.1.9 for #556).
const infinityFrame = () =>
  toDataFrame({
    refId: 'A',
    name: 'A',
    meta: { type: 'timeseries-wide' },
    fields: [
      { name: 'time', type: FieldType.time, values: TIMES },
      ...SERIES.map((series, i) => ({
        name: 'Value',
        type: FieldType.number,
        values: [1, 1, i === 2 ? -21.3 : 1],
        labels: { series },
      })),
    ],
  });

// InfluxDB 3 SQL in Time series format: the same, unnamed (captured from
// InfluxDB 3.12 Core for #556).
const influx3Frame = () => {
  const frame = infinityFrame();
  delete frame.name;
  return frame;
};

// #364: Infinity's table parser (JSONata, UQL) gives the epoch-ms time as a
// plain number field, so the first numeric field is the time column. The
// node editor offered that column alone.
const table364Frame = () =>
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', type: FieldType.number, values: [1784835810000] },
      { name: 'STATUS SBU', type: FieldType.number, values: [1] },
      { name: 'STATUS ONT-H', type: FieldType.number, values: [1] },
      { name: 'RX ONT-H', type: FieldType.number, values: [-21.3] },
    ],
  });

const shapes: Array<[string, () => DataFrame]> = [
  ['Infinity', infinityFrame],
  ['InfluxDB 3', influx3Frame],
  ['#364 table', table364Frame],
];

// Node A with its Status and one tooltip metric bound. fields[2] and fields[3]:
// fields[1] is the one series the old one-option-per-frame list happened to
// offer.
const mapBoundTo = (statusQuery?: string, metricQuery?: string) => {
  const wm = getData(theme);
  wm.nodes[0].statusQuery = statusQuery;
  wm.nodes[0].tooltipMetrics = metricQuery ? [{ label: 'RX', query: metricQuery }] : [];
  return wm;
};

const openNodeA = async (...sections: string[]) => {
  fireEvent.keyDown(screen.getAllByRole('combobox')[0], { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Node A'));
  sections.forEach((s) => fireEvent.click(screen.getByText(s)));
};

// The field holding a picker, found by its label ("Query" under Status,
// "Metric 1 Query" under Tooltip).
const pickerField = (label: string) => {
  let el: HTMLElement | null = screen.getByText(label, { selector: 'label' });
  while (el && !el.querySelector('[role="combobox"]')) {
    el = el.parentElement;
  }
  return el!;
};

const optionsOf = async (label: string) => {
  const combobox = within(pickerField(label)).getByRole('combobox');
  fireEvent.keyDown(combobox, { key: 'ArrowDown' });
  const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
  fireEvent.keyDown(combobox, { key: 'Escape' });
  return options;
};

describe('node pickers list every series of a wide frame (#614)', () => {
  describe.each(shapes)('%s frame', (_, frame) => {
    test('a node bound to a later series shows its binding in Status', async () => {
      render(<Harness initial={mapBoundTo('STATUS ONT-H')} onChangeSpy={jest.fn()} data={[frame()]} />);
      await openNodeA('Status');
      const field = pickerField('Query');
      expect(within(field).getByText('STATUS ONT-H')).toBeInTheDocument();
      expect(within(field).queryByText('Select query')).toBeNull();
    });

    test('Status offers every series, as the link pickers do', async () => {
      const data = [frame()];
      render(<Harness initial={mapBoundTo()} onChangeSpy={jest.fn()} data={data} />);
      await openNodeA('Status');
      const options = await optionsOf('Query');
      expect(options).toEqual(expect.arrayContaining(SERIES));
      expect(options).toEqual(buildQueryOptions(data).map((o) => o.label));
    });

    test('a tooltip metric bound to a later series shows its binding, and the picker offers every series', async () => {
      const data = [frame()];
      render(<Harness initial={mapBoundTo(undefined, 'RX ONT-H')} onChangeSpy={jest.fn()} data={data} />);
      await openNodeA('Tooltip');
      const field = pickerField('Metric 1 Query');
      expect(within(field).getByText('RX ONT-H')).toBeInTheDocument();
      expect(within(field).queryByText('Select query')).toBeNull();
      expect(await optionsOf('Metric 1 Query')).toEqual(buildQueryOptions(data).map((o) => o.label));
    });
  });

  test('picking a later series saves its name', async () => {
    const spy = jest.fn();
    render(<Harness initial={mapBoundTo()} onChangeSpy={spy} data={[infinityFrame()]} />);
    await openNodeA('Status');
    fireEvent.keyDown(within(pickerField('Query')).getByRole('combobox'), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'RX ONT-H' }));
    expect(spy.mock.calls[spy.mock.calls.length - 1][0].nodes[0].statusQuery).toBe('RX ONT-H');
  });
});

// The rule behind #614: the Status picker offers every series node status can
// resolve, so a node bound to one always shows its binding. nodeStatus reads
// every frame, a one-field frame included. The one exception is a number-typed
// time column (#670): it is the frame's time axis, not a series, so it is
// offered only when it is the frame's only series or the map is bound to it.
describe('the Status picker offers every series node status resolves', () => {
  const frame = (fields: Array<{ name: string; type?: FieldType; values: unknown[] }>, extra = {}) =>
    toDataFrame({ refId: 'A', ...extra, fields });
  const cases: Array<[string, DataFrame[]]> = [
    [
      'one frame per series (Prometheus, Loki)',
      ['up a', 'up b'].map((n) =>
        frame([
          { name: 'Time', type: FieldType.time, values: [1000] },
          { name: 'Value', type: FieldType.number, values: [1], config: { displayNameFromDS: n } } as never,
        ])
      ),
    ],
    [
      'two data sources, prefixed by frame name (#54)',
      ['Prometheus', 'ClickHouse'].map((name) =>
        frame(
          [
            { name: 'time', type: FieldType.time, values: [1000] },
            { name: 'value', type: FieldType.number, values: [1] },
          ],
          { name }
        )
      ),
    ],
    [
      'Zabbix with data alignment',
      [
        frame([
          { name: 'Time', type: FieldType.time, values: [1000] },
          { name: 'core-a: ICMP ping', type: FieldType.number, values: [1] },
          { name: 'core-b: ICMP ping', type: FieldType.number, values: [0] },
        ]),
      ],
    ],
    ['Infinity', [infinityFrame()]],
    ['InfluxDB 3', [influx3Frame()]],
    ['#364 table', [table364Frame()]],
    [
      '#364 table, several rows',
      [
        frame([
          { name: 'Time', type: FieldType.number, values: TIMES },
          { name: 'STATUS SBU', type: FieldType.number, values: [1, 1, 1] },
          { name: 'RX ONT-H', type: FieldType.number, values: [-21.3, -21.2, -21.3] },
        ]),
      ],
    ],
    // A Reduce transformation ("Reduce fields") leaves one numeric field and
    // no time column: node status reads it, so the picker keeps offering it.
    ['one value field and no time column', [frame([{ name: 'up', type: FieldType.number, values: [1] }])]],
  ];

  test.each(cases)('%s', async (_, data) => {
    const resolved = data.flatMap((f) => getValueSeries(f, data).map((s) => s.name));
    // The fixture really resolves: node status reads a value for each series.
    for (const name of resolved) {
      expect(nodeStatus(mapBoundTo(name).nodes[0], data).value).toBeDefined();
    }
    const timeAxes = data.flatMap((f) => {
      const series = getValueSeries(f, data);
      return series.length > 1 ? series.filter((s) => s.field === numericTimeColumn(f)).map((s) => s.name) : [];
    });
    const offered = resolved.filter((name) => !timeAxes.includes(name));
    render(<Harness initial={mapBoundTo(offered[offered.length - 1])} onChangeSpy={jest.fn()} data={data} />);
    await openNodeA('Status');
    expect(within(pickerField('Query')).getByText(offered[offered.length - 1])).toBeInTheDocument();
    expect(await optionsOf('Query')).toEqual(offered);
  });
});

// The Status Query and tooltip metric Query labels name their Select (inputId
// = the InlineField's htmlFor), so screen readers announce which query each
// picker binds and tests find it by its label.
test('node query pickers are named by their labels', async () => {
  render(<Harness initial={mapBoundTo('STATUS ONT-H', 'RX ONT-H')} onChangeSpy={jest.fn()} data={[infinityFrame()]} />);
  await openNodeA('Status', 'Tooltip');
  expect(screen.getByLabelText('Query')).toHaveAttribute('role', 'combobox');
  expect(screen.getByLabelText('Metric 1 Query')).toHaveAttribute('role', 'combobox');
});
