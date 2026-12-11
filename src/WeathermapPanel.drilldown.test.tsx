// Drill-down from a link's value label (#567). The label sits on the line and
// takes its pointer events, and its tooltip says "Click to see more", so a
// click on it must open that side's dashboard link exactly as a click on the
// line does: in view mode only, with a pointer cursor while there is a link.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getConnectedLinkData, getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'out', type: FieldType.number, values: [10, 20] },
      { name: 'in', type: FieldType.number, values: [30, 40] },
    ],
  }),
];

const A_LINK = 'https://example.com/a-side';
const Z_LINK = 'https://example.com/z-side';

const linkMap = (a = A_LINK, z = Z_LINK): Weathermap => {
  const wm = getData(theme);
  const [link] = wm.links;
  link.sides.A.query = 'out';
  link.sides.Z.query = 'in';
  link.sides.A.dashboardLink = a;
  link.sides.Z.dashboardLink = z;
  return handleVersionedStateUpdates(wm, theme);
};

const panelProps = (wm: Weathermap) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: series(), timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

// The A label is drawn before the Z label.
const labels = () => screen.getAllByTestId('link-value-label');
const cursorOf = (el: Element) => (el as SVGElement).style.cursor;

let openSpy: jest.SpyInstance;
let getSearchSpy: jest.SpyInstance | undefined;
beforeEach(() => {
  openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
});
afterEach(() => {
  openSpy.mockRestore();
  getSearchSpy?.mockRestore();
  getSearchSpy = undefined;
});

describe('clicking a value label opens its side’s drill-down (#567)', () => {
  test('the A label opens the A side’s link, and the Z label the Z side’s, in a new tab as the line does', () => {
    render(<WeathermapPanel {...panelProps(linkMap())} />);
    const [a, z] = labels();
    fireEvent.click(a);
    expect(openSpy).toHaveBeenLastCalledWith(A_LINK, '_blank', 'noopener,noreferrer');
    fireEvent.click(z);
    expect(openSpy).toHaveBeenLastCalledWith(Z_LINK, '_blank', 'noopener,noreferrer');
    expect(openSpy).toHaveBeenCalledTimes(2);
  });

  test('the pill and the text inside the label both take the click', () => {
    render(<WeathermapPanel {...panelProps(linkMap())} />);
    const [a] = labels();
    fireEvent.click(a.querySelector('rect')!);
    fireEvent.click(a.querySelector('text')!);
    expect(openSpy).toHaveBeenCalledTimes(2);
    expect(openSpy.mock.calls.every(([url]) => url === A_LINK)).toBe(true);
  });

  test('a label opens what a click on its own side of the line opens', () => {
    render(<WeathermapPanel {...panelProps(linkMap())} />);
    const [a, z] = labels();
    const [lineA, lineZ] = Array.from(screen.getAllByTestId('link')[0].querySelectorAll('polyline'));
    fireEvent.click(lineA);
    fireEvent.click(a);
    fireEvent.click(lineZ);
    fireEvent.click(z);
    expect(openSpy.mock.calls.map(([url]) => url)).toEqual([A_LINK, A_LINK, Z_LINK, Z_LINK]);
  });

  test('a label shows the pointer only while its side has a link, and without one opens nothing', () => {
    render(<WeathermapPanel {...panelProps(linkMap(A_LINK, ''))} />);
    const [a, z] = labels();
    expect(cursorOf(a)).toBe('pointer');
    expect(cursorOf(z)).toBe('');
    fireEvent.click(z);
    expect(openSpy).not.toHaveBeenCalled();
  });

  test('through a VIA point, the labels open the same links as the line segments under them', () => {
    const wm = getConnectedLinkData(theme);
    wm.links[0].sides.A.query = 'out';
    wm.links[0].sides.A.dashboardLink = A_LINK;
    wm.links[1].sides.Z.query = 'in';
    wm.links[1].sides.Z.dashboardLink = Z_LINK;
    render(<WeathermapPanel {...panelProps(handleVersionedStateUpdates(wm, theme))} />);
    // Both segments carry the A reading (the second one resolved through the
    // VIA point); the last segment carries the Z reading.
    const shown = labels();
    expect(shown).toHaveLength(3);
    shown.forEach((label) => fireEvent.click(label));
    expect(openSpy.mock.calls.map(([url]) => url)).toEqual([A_LINK, A_LINK, Z_LINK]);
    // The same as the A line of the second segment.
    fireEvent.click(screen.getAllByTestId('link')[1].querySelector('polyline')!);
    expect(openSpy).toHaveBeenLastCalledWith(A_LINK, '_blank', 'noopener,noreferrer');
  });

  test('the keyboard opens the same link as a click on the A label', () => {
    render(<WeathermapPanel {...panelProps(linkMap())} />);
    fireEvent.click(labels()[0]);
    const link = screen.getByRole('link', { name: /^Node A to Node B/ });
    fireEvent.keyDown(link, { key: 'Enter' });
    expect(openSpy.mock.calls[1]).toEqual(openSpy.mock.calls[0]);
  });

  test('edit mode: a click on a label opens nothing and the cursor is unchanged; double-click still adds a VIA', () => {
    getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    const props = panelProps(linkMap());
    render(<WeathermapPanel {...props} />);
    const [a] = labels();
    expect(cursorOf(a)).toBe('');
    fireEvent.click(a);
    expect(openSpy).not.toHaveBeenCalled();
    fireEvent.doubleClick(a);
    expect(props.onOptionsChange).toHaveBeenCalledTimes(1);
  });
});
