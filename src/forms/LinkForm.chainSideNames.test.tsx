// #697: the link editor names a link's sides as the link tooltip does. On a
// link through a VIA (connection) node the tooltip reads each side from the
// chain's end segment (#627): the A side and its direction label from the
// first segment, the Z side from the last, named after their outer nodes. The
// editor named a segment's sides after the segment's own ends instead, so on
// Node A -> C0, the help on a metric's Z Side Query said "at C0" while the
// tooltip said "To B", and pointed at a Z Direction Label field this segment
// doesn't show. Each case below checks the editor's names against the text
// and against the rendered tooltip.
//
// The help lives in an InlineField tooltip, opened from the label's info icon.
// The shared react-inlinesvg mock drops the icon's ref and event handlers, so
// this file keeps them.
import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { getDefaultRelativeTimeRange, LoadingState, PanelProps, StandardEditorProps } from '@grafana/data';
import { LinkForm, secondReadingFieldLabel } from './LinkForm';
import { WeathermapPanel } from '../WeathermapPanel';
import { SimpleOptions, Weathermap } from 'types';
import { getData, theme } from '../testData';
import { addViaToLink, handleVersionedStateUpdates } from '../utils';
import { pickOption } from '../test/editorSweep';

jest.mock('react-inlinesvg', () => {
  const { createElement } = jest.requireActual('react');
  return {
    __esModule: true,
    default: ({ src, innerRef, loader, cacheRequests, ...rest }: Record<string, unknown>) =>
      createElement('svg', { ...rest, ref: innerRef, 'data-testid': String(src).replace(/(.+)\/(.+)\.svg$/, '$2') }),
  };
});

const Harness = ({ initial }: { initial: Weathermap }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: wm,
    onChange: setWm,
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <LinkForm {...props} />;
};

// Node A -> C0 -> Node B, split on the canvas from one link with a tooltip
// metric on both sides, so each segment has the metric and its side queries.
const chainMap = (configure: (wm: Weathermap) => void = () => {}) => {
  const wm = getData(theme);
  wm.links[0].tooltipMetrics = [{ label: 'SNR', queryA: 'snr-a', queryZ: 'snr-z' }];
  configure(wm);
  return addViaToLink(wm, wm.links[0].id, theme);
};
const SEGMENTS = [
  { name: 'the first segment', option: /^Node A <> C0$/, index: 0 },
  { name: 'the last segment', option: /^C0 <> Node B$/, index: 1 },
];

const helpOf = async (fieldLabel: string) => {
  const label = screen.getByText(fieldLabel).closest('label')!;
  fireEvent.mouseEnter(label.querySelector('[data-testid="info-circle"]')!);
  const tip = await screen.findByRole('tooltip');
  const text = tip.textContent ?? '';
  fireEvent.mouseLeave(label.querySelector('[data-testid="info-circle"]')!);
  return text;
};
const editorHelp = async (wm: Weathermap, option: RegExp) => {
  const view = render(<Harness initial={wm} />);
  await pickOption('Select a link', option);
  const help = { A: await helpOf('Metric 1 A Side Query'), Z: await helpOf('Metric 1 Z Side Query') };
  const placeholder = (side: 'A' | 'Z') =>
    view.container.querySelector<HTMLInputElement>(`input[name="${side}directionLabel"]`)?.placeholder;
  const placeholders = { A: placeholder('A'), Z: placeholder('Z') };
  view.unmount();
  return { help, placeholders };
};

// The row the tooltip shows for `wm`'s link `index` that starts with
// `prefix`: by default the metric row, "SNR - <A>: n/a, <Z>: n/a", which
// names both sides.
const tooltipMetricRow = async (wm: Weathermap, index: number, prefix = 'SNR - ') => {
  const timeRange = getDefaultRelativeTimeRange();
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange },
    timeRange,
    timeZone: 'utc',
    options: { weathermap: handleVersionedStateUpdates(structuredClone(wm), theme) },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
  const view = render(<WeathermapPanel {...props} />);
  await act(async () => {
    fireEvent.mouseMove(screen.getAllByTestId('link')[index].querySelector('polyline')!, {
      clientX: 100,
      clientY: 150,
    });
  });
  const row = Array.from(screen.getByTestId('weathermap-link-tooltip').querySelectorAll('div'))
    .map((d) => d.textContent ?? '')
    .find((t) => t.startsWith(prefix));
  view.unmount();
  return row;
};
const named = (help: string) => /^Shown in the tooltip as "(.*?)"/.exec(help)?.[1];

describe('on a link through a VIA, the editor names each side as the tooltip does (#697)', () => {
  test.each(SEGMENTS)('direction labels set, $name', async ({ option, index }) => {
    const wm = chainMap((m) => {
      m.links[0].sides.A.directionLabel = 'From A';
      m.links[0].sides.Z.directionLabel = 'To B';
    });
    const { help } = await editorHelp(wm, option);
    expect(help).toEqual(
      index === 0
        ? {
            A: 'Shown in the tooltip as "From A", the A side\'s Direction Label.',
            Z: 'Shown in the tooltip as "To B", the Z side\'s Direction Label on the link C0 <> Node B.',
          }
        : {
            A: 'Shown in the tooltip as "From A", the A side\'s Direction Label on the link Node A <> C0.',
            Z: 'Shown in the tooltip as "To B", the Z side\'s Direction Label.',
          }
    );
    expect(await tooltipMetricRow(wm, index)).toBe(`SNR - ${named(help.A)}: n/a, ${named(help.Z)}: n/a`);
  });

  test.each(SEGMENTS)('no direction labels, $name', async ({ option, index }) => {
    const wm = chainMap();
    const { help, placeholders } = await editorHelp(wm, option);
    expect(help).toEqual(
      index === 0
        ? {
            A: 'Shown in the tooltip as "at Node A". Set the A side\'s Direction Label to rename it.',
            Z: 'Shown in the tooltip as "at Node B". Set the Z side\'s Direction Label on the link C0 <> Node B to rename it.',
          }
        : {
            A: 'Shown in the tooltip as "at Node A". Set the A side\'s Direction Label on the link Node A <> C0 to rename it.',
            Z: 'Shown in the tooltip as "at Node B". Set the Z side\'s Direction Label to rename it.',
          }
    );
    // A segment shows the Direction Label only for a side that doesn't end
    // at the VIA, with the name the tooltip uses while it is empty.
    expect(placeholders).toEqual(index === 0 ? { A: 'at Node A', Z: undefined } : { A: undefined, Z: 'at Node B' });
    expect(await tooltipMetricRow(wm, index)).toBe(`SNR - ${named(help.A)}: n/a, ${named(help.Z)}: n/a`);
  });

  // The tooltip lays the end segment's side over the hovered segment's, so a
  // label left on a segment's VIA side shows when the end segment has none.
  test('a direction label left on the VIA side of the first segment', async () => {
    const wm = chainMap();
    wm.links[0].sides.Z.directionLabel = 'Left over';
    delete wm.links[1].sides.Z.directionLabel;
    const { help } = await editorHelp(wm, SEGMENTS[0].option);
    expect([named(help.A), named(help.Z)]).toEqual(['at Node A', 'Left over']);
    expect(await tooltipMetricRow(wm, 0)).toBe('SNR - at Node A: n/a, Left over: n/a');
  });

  // A link keeps copies of its end nodes, and renaming a node leaves them
  // behind. The panel looks the nodes up by id, so the tooltip shows the new
  // name; the editor must too.
  test.each(SEGMENTS)('a renamed end node, $name', async ({ option, index }) => {
    // As saved: the links' node copies are separate objects.
    const wm: Weathermap = JSON.parse(JSON.stringify(chainMap()));
    wm.nodes[0].label = 'CORE-A';
    wm.nodes[1].label = 'CORE-B';
    // The link picker names the segment by the new labels too (#714).
    const renamed = new RegExp(option.source.replace('Node A', 'CORE-A').replace('Node B', 'CORE-B'));
    const { help, placeholders } = await editorHelp(wm, renamed);
    expect([named(help.A), named(help.Z)]).toEqual(['at CORE-A', 'at CORE-B']);
    expect(placeholders).toEqual(index === 0 ? { A: 'at CORE-A', Z: undefined } : { A: undefined, Z: 'at CORE-B' });
    expect(await tooltipMetricRow(wm, index)).toBe('SNR - at CORE-A: n/a, at CORE-B: n/a');
  });
});

// #532: a side's second reading field is named as the tooltip's second reading
// row names that side. A segment of a chain shows the field only for its side
// that ends at a node; hovering either segment, the row names both sides after
// the chain's real ends. The field takes its name from the tooltip's own rule
// (tooltipSide), for every side of a segment, the side at the VIA included,
// so the two can't drift apart. Before, the field named a VIA side "at C0".
const withSecondReadings = (configure: (wm: Weathermap) => void) =>
  chainMap((m) => {
    m.links[0].sides.A.secondaryQuery = 'snr-a';
    m.links[0].sides.Z.secondaryQuery = 'snr-z';
    configure(m);
  });
// The second reading fields the editor shows for a segment, by side.
const secondReadingFields = async (wm: Weathermap, option: RegExp) => {
  const view = render(<Harness initial={wm} />);
  await pickOption('Select a link', option);
  const fields: Partial<Record<'A' | 'Z', string>> = {};
  (['A', 'Z'] as const).forEach((side) => {
    const label = view.container.querySelector(`label[for="nwm-link-secondary-query-${side}"]`);
    if (label) {
      fields[side] = label.textContent ?? '';
    }
  });
  view.unmount();
  return fields;
};
// The side a field names: "Second reading at CORE-A" names "at CORE-A", and
// "Second reading, To B" names "To B".
const sideNamed = (field: string | undefined) => /^Second reading(?:, | )(.+)$/.exec(field ?? '')?.[1];
// The two side names in the tooltip row "Second reading - <A>: n/a, <Z>: n/a".
const rowNames = (row: string | undefined) => /^Second reading - (.+): n\/a, (.+): n\/a$/.exec(row ?? '')?.slice(1);

const SECOND_READING_CASES: Array<{
  name: string;
  configure: (wm: Weathermap) => void;
  rename: boolean;
  expected: string[];
}> = [
  { name: 'no direction labels', configure: () => {}, rename: false, expected: ['at Node A', 'at Node B'] },
  {
    name: 'direction labels set',
    configure: (m) => {
      m.links[0].sides.A.directionLabel = 'From A';
      m.links[0].sides.Z.directionLabel = 'To B';
    },
    rename: false,
    expected: ['From A', 'To B'],
  },
  { name: 'renamed end nodes', configure: () => {}, rename: true, expected: ['at CORE-A', 'at CORE-B'] },
];

describe('on a link through a VIA, the second reading field names its side as the tooltip row does (#532)', () => {
  test.each(SECOND_READING_CASES)('$name', async ({ configure, rename, expected }) => {
    // As saved: the links' node copies are separate objects, which a rename
    // leaves behind (#714).
    const wm: Weathermap = JSON.parse(JSON.stringify(withSecondReadings(configure)));
    if (rename) {
      wm.nodes[0].label = 'CORE-A';
      wm.nodes[1].label = 'CORE-B';
    }
    const option = (o: RegExp) =>
      rename ? new RegExp(o.source.replace('Node A', 'CORE-A').replace('Node B', 'CORE-B')) : o;
    const shown = [
      await secondReadingFields(wm, option(SEGMENTS[0].option)),
      await secondReadingFields(wm, option(SEGMENTS[1].option)),
    ];
    // Each segment shows the field only for its side that ends at a node.
    expect(shown.map((fields) => Object.keys(fields))).toEqual([['A'], ['Z']]);
    expect([sideNamed(shown[0].A), sideNamed(shown[1].Z)]).toEqual(expected);
    for (const { index } of SEGMENTS) {
      const row = await tooltipMetricRow(wm, index, 'Second reading - ');
      // Hovering either segment, the row names both sides as the fields do.
      expect(rowNames(row)).toEqual(expected);
      // The rule names each side of the hovered segment as the row does,
      // the side at the VIA too.
      expect([0, 1].map((side) => sideNamed(secondReadingFieldLabel(wm, wm.links[index], side)))).toEqual(
        rowNames(row)
      );
    }
  });
});
