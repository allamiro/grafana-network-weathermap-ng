// Node Color Target = Background or Both fills the node's box with its status
// colour. The label kept its saved font colour, so light text sat on a light
// green or yellow fill, hard to read. With either target, the label takes
// black or white, whichever reads on the fill, unless the saved font colour
// already reads (WCAG AA, 4.5:1). Border draws the label exactly as before,
// and so does a filled node with no status colour.
import React from 'react';
import {
  colorManipulator,
  dateTime,
  FieldType,
  getTimeZone,
  LoadingState,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { Node, SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'status', type: FieldType.number, values: [1, 1] },
    ],
  }),
];

// Node A, its status mapped to `fill`, drawn with `target`; Node B unbound.
const mapWith = (fill: string, font: string, target: Node['nodeStatusColorTarget']): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const a = wm.nodes[0];
  a.statusQuery = 'status';
  a.statusValueMappings = [{ value: 1, color: fill }];
  a.nodeStatusColorTarget = target;
  a.colors.font = font;
  wm.nodes[1].colors.font = font;
  wm.nodes[1].nodeStatusColorTarget = target;
  return wm;
};

const renderMap = (wm: Weathermap) =>
  render(
    <WeathermapPanel
      {...({
        id: 1,
        data: { state: LoadingState.Done, series: series(), timeRange },
        timeRange,
        timeZone: getTimeZone(),
        options: { weathermap: wm },
        width: 600,
        height: 400,
        onOptionsChange: jest.fn(),
      } as unknown as PanelProps<SimpleOptions>)}
    />
  );

const label = (name: string) => screen.getByText(name, { selector: 'text' });
const box = (name: string) => label(name).closest('g')!.querySelector('rect')!;
const contrast = (name: string) =>
  colorManipulator.getContrastRatio(label(name).getAttribute('fill')!, box(name).getAttribute('fill')!);

// Fills a status mapping is likely to use (Grafana's palette, light and dark),
// with the font colours of the dark and light themes and a translucent one.
const FILLS = [
  '#73BF69',
  '#FADE2A',
  '#F2495C',
  '#FF9830',
  '#5794F2',
  '#1F60C4',
  '#C8F2C2',
  '#37872D',
  'rgb(255,255,255)',
];
const FONTS = ['rgb(204, 204, 220)', '#ccccdc', '#000000', '#ffffff', 'rgba(204, 204, 220, 0.6)'];

describe.each(['background', 'both'] as const)('Color Target = %s: the label reads on its status fill', (target) => {
  describe.each(FILLS)('fill %s', (fill) => {
    test.each(FONTS)('font %s', (font) => {
      renderMap(mapWith(fill, font, target));
      // Guard against passing vacuously: the box is filled with the status.
      expect(colorManipulator.asHexString(box('Node A').getAttribute('fill')!).toLowerCase()).toBe(
        colorManipulator.asHexString(fill).toLowerCase()
      );
      expect(contrast('Node A')).toBeGreaterThanOrEqual(4.5);
    });
  });

  test('a saved font colour that already reads is kept', () => {
    renderMap(mapWith('#1F60C4', '#ffffff', target));
    expect(label('Node A')).toHaveAttribute('fill', '#ffffff');
  });

  test('the dark theme grey font on light green turns black', () => {
    renderMap(mapWith('#73BF69', 'rgb(204, 204, 220)', target));
    expect(label('Node A')).toHaveAttribute('fill', '#000000');
  });

  test('a node with no status colour keeps its font colour', () => {
    renderMap(mapWith('#73BF69', 'rgb(204, 204, 220)', target));
    expect(label('Node B')).toHaveAttribute('fill', 'rgb(204, 204, 220)');
  });
});

// Border colours only the outline: the box keeps its own background, so the
// label is drawn as before.
describe('Color Target = Border draws the label as before', () => {
  test.each(['border', undefined] as Array<Node['nodeStatusColorTarget']>)('%s', (target) => {
    renderMap(mapWith('#73BF69', 'rgb(204, 204, 220)', target));
    expect(label('Node A')).toHaveAttribute('fill', 'rgb(204, 204, 220)');
    expect(label('Node B')).toHaveAttribute('fill', 'rgb(204, 204, 220)');
  });
});
