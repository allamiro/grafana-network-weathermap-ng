// A name for a link (#557). Two links between the same nodes (a VPN's two
// tunnels) read the same by their ends alone, so a link can have a name: the
// tooltip header shows it instead of "A → Z", the screen-reader name starts
// with it, and the editor's link list shows it (LinkForm.linkName.test.tsx).
// A link without one reads exactly as before.
import React from 'react';
import { FieldType, getDefaultRelativeTimeRange, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getConnectedLinkData, getData2, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TooltipPlugin: () => null,
}));

const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'out', type: FieldType.number, values: [100, 250] },
      { name: 'in', type: FieldType.number, values: [100, 500] },
    ],
  }),
];

const renderMap = (wm: Weathermap, replaceVariables?: (s: string) => string) => {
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
    ...(replaceVariables ? { replaceVariables } : {}),
  } as unknown as PanelProps<SimpleOptions>;
  return render(<WeathermapPanel {...props} />);
};

// Two links between Node A and Node B, as a VPN's two tunnels are.
const twoTunnels = (configure: (wm: Weathermap) => void = () => undefined) => {
  const wm = handleVersionedStateUpdates(getData2(theme), theme);
  wm.links.forEach((l) => {
    l.sides.A.query = 'out';
    l.sides.Z.query = 'in';
  });
  configure(wm);
  return wm;
};

// The tooltip header of link `i`, hovered on its A (0) or Z (1) half.
const header = (i: number, half = 0) => {
  fireEvent.mouseMove(screen.getAllByTestId('link')[i].querySelectorAll('polyline')[half], {
    clientX: 100,
    clientY: 150,
  });
  return screen.getByTestId('weathermap-link-tooltip').children[0].textContent;
};

const linkTargets = () =>
  Array.from(screen.getByTestId('weathermap-a11y-layer').querySelectorAll('[data-a11y-target^="link:"]')).map((el) =>
    el.getAttribute('aria-label')
  );

describe('a name for a link (#557)', () => {
  test('the tooltip header shows the link name instead of its ends, on either half', () => {
    renderMap(
      twoTunnels((wm) => {
        wm.links[0].name = 'VPN tunnel 1';
        wm.links[1].name = 'VPN tunnel 2';
      })
    );
    expect(header(0)).toBe('VPN tunnel 1');
    expect(header(0, 1)).toBe('VPN tunnel 1');
    expect(header(1)).toBe('VPN tunnel 2');
  });

  test('a link without a name, or with a blank one, keeps "A → Z" and "A ← Z"', () => {
    renderMap(
      twoTunnels((wm) => {
        wm.links[1].name = '   ';
      })
    );
    expect(header(0)).toBe('Node A → Node B');
    expect(header(0, 1)).toBe('Node A ← Node B');
    expect(header(1)).toBe('Node A → Node B');
  });

  test('a name that is not a string (hand-edited JSON) is no name', () => {
    renderMap(
      twoTunnels((wm) => {
        (wm.links[0] as unknown as { name: unknown }).name = 42;
      })
    );
    expect(header(0)).toBe('Node A → Node B');
    expect(linkTargets()[0]).toMatch(/^Node A to Node B, /);
  });

  test('the screen-reader name starts with the link name, then its ends and readings', () => {
    renderMap(
      twoTunnels((wm) => {
        wm.links[0].name = 'VPN tunnel 1';
      })
    );
    expect(linkTargets()).toEqual([
      'VPN tunnel 1, Node A to Node B, 250 b/s; Node B to Node A, 500 b/s',
      'Node A to Node B, 250 b/s; Node B to Node A, 500 b/s',
    ]);
  });

  test('template variables in the name are resolved', () => {
    renderMap(
      twoTunnels((wm) => {
        wm.links[0].name = 'Tunnel to $site';
      }),
      (s) => s.replace('$site', 'AWS')
    );
    expect(header(0)).toBe('Tunnel to AWS');
    expect(linkTargets()[0]).toMatch(/^Tunnel to AWS, Node A to Node B/);
  });

  test('a link through a VIA node is named by its first link, in the tooltip and for screen readers', () => {
    const wm = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    wm.links[0].name = 'Backbone';
    wm.links[0].sides.A.query = 'out';
    wm.links[1].sides.Z.query = 'in';
    renderMap(wm);
    // Hovering the second segment shows the chain, named by the first.
    expect(header(1)).toBe('Backbone');
    expect(header(0)).toBe('Backbone');
    expect(linkTargets()).toEqual(['Backbone, Node A to Node B, 250 b/s; Node B to Node A, 500 b/s']);
  });
});
