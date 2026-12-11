// A down node says so by shape, not by color alone (WCAG 1.4.1).
//
// A node whose status query reports down gets a ✕ badge at the top-right
// corner of its box, in the style of the link down badges. Every other node,
// up or without a status query, draws exactly as before. Value mappings
// override the "below 1 is down" rule, so a mapped value is not down; a node
// with no sample at all is.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'status-up', type: FieldType.number, values: [0, 1] },
      { name: 'status-down', type: FieldType.number, values: [1, 0] },
    ],
  }),
];

// Node A and Node B, with the given status queries (undefined: none).
const twoNodes = (a?: string, b?: string): Weathermap => {
  const wm = getData(theme);
  wm.nodes[0].statusQuery = a;
  wm.nodes[1].statusQuery = b;
  wm.nodes.forEach((n) => (n.colors.statusDown = '#ff0000'));
  return handleVersionedStateUpdates(wm, theme);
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

// The drawn group of the node labelled `label`.
const nodeGroup = (label: string) => screen.getByText(label, { selector: 'text' }).closest('g')!;
const badgeOf = (label: string) => nodeGroup(label).querySelector('[data-testid="node-down-badge"]');

describe('a down node has a ✕ badge, not only a color', () => {
  test('a node whose status query reports down has the badge; an up node has none', () => {
    renderMap(twoNodes('status-up', 'status-down'));
    expect(badgeOf('Node A')).toBeNull();
    const badge = badgeOf('Node B')!;
    expect(badge).not.toBeNull();
    expect(badge).toHaveTextContent('✕');
    // Ringed in the node's down color, like the link badges.
    expect(badge.querySelector('circle')).toHaveAttribute('stroke', '#ff0000');
    expect(screen.getAllByTestId('node-down-badge')).toHaveLength(1);
  });

  test('a node without a status query has none', () => {
    renderMap(twoNodes(undefined, undefined));
    expect(screen.queryAllByTestId('node-down-badge')).toHaveLength(0);
  });

  test('no sample at all is down, as the down color already says', () => {
    renderMap(twoNodes('no-such-series', undefined));
    expect(badgeOf('Node A')).not.toBeNull();
    expect(badgeOf('Node B')).toBeNull();
  });

  test('value mappings override the below-1 rule: a mapped value is not down, missing data still is', () => {
    const wm = twoNodes('status-down', 'no-such-series');
    wm.nodes.forEach((n) => (n.statusValueMappings = [{ value: 0, color: '#ff9900' }]));
    renderMap(wm);
    expect(badgeOf('Node A')).toBeNull();
    expect(badgeOf('Node B')).not.toBeNull();
  });

  test('the badge sits at the top-right corner of the box, sized from the node font', () => {
    const wm = twoNodes(undefined, 'status-down');
    wm.nodes[1].fontSize = 20;
    renderMap(wm);
    const circle = badgeOf('Node B')!.querySelector('circle')!;
    const r = Number(circle.getAttribute('r'));
    expect(r).toBe(10);

    // The node's box as drawn, in the node's own coordinates.
    const box = nodeGroup('Node B').querySelector('rect')!;
    const right = Number(box.getAttribute('x')) + Number(box.getAttribute('width'));
    const top = Number(box.getAttribute('y'));
    const cx = Number(circle.getAttribute('cx'));
    const cy = Number(circle.getAttribute('cy'));
    // Centered half a radius in from the corner: it overhangs the box by half
    // a radius at most, on the top and right only.
    expect(cx).toBeCloseTo(right - r / 2);
    expect(cy).toBeCloseTo(top + r / 2);
    expect(cx + r - right).toBeLessThanOrEqual(r / 2 + 1e-9);
    expect(top - (cy - r)).toBeLessThanOrEqual(r / 2 + 1e-9);
  });

  test('the badge moves with its node and the name still says down', () => {
    renderMap(twoNodes(undefined, 'status-down'));
    // Inside the node's own group, so a drag carries it along.
    expect(nodeGroup('Node B').contains(screen.getByTestId('node-down-badge'))).toBe(true);
    expect(screen.getByRole('img', { name: 'Node B, down' })).toBeInTheDocument();
  });
});
