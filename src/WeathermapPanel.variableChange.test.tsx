// A variable change that no query uses (#566). Grafana 12.4 renders the panel
// again with the same options, data, time range and replaceVariables function
// (only renderCounter is new); only what replaceVariables returns changes. The drawn
// nodes and links (labels, drill-down links, the strings the tooltips and
// clicks read) must follow the new value straight away.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const envMap = (): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const [core] = wm.nodes;
  core.label = 'CORE-A ($env)';
  core.dashboardLink = '/d/target/x?var-env=$env';
  wm.links[0].sides.A.query = 'traffic';
  wm.links[0].sides.A.dashboardLink = '/d/link/x?var-env=$env';
  return wm;
};

// One options object and one data object for every render, as Grafana 12.4
// keeps them when a variable no query uses changes.
const fixedProps = () => {
  const options = { weathermap: envMap() };
  const data = {
    state: LoadingState.Done,
    series: [
      toDataFrame({
        fields: [
          { name: 'Time', type: FieldType.time, values: [1000, 2000] },
          { name: 'traffic', type: FieldType.number, values: [1, 60] },
        ],
      }),
    ],
    timeRange,
  };
  return { options, data };
};

const onOptionsChange = jest.fn();
const props = (
  fixed: ReturnType<typeof fixedProps>,
  replaceVariables: (s: string) => string,
  renderCounter = 0
): PanelProps<SimpleOptions> =>
  ({
    id: 1,
    data: fixed.data,
    timeRange,
    timeZone: getTimeZone(),
    options: fixed.options,
    width: 600,
    height: 400,
    renderCounter,
    onOptionsChange,
    replaceVariables,
  }) as unknown as PanelProps<SimpleOptions>;

let openSpy: jest.SpyInstance;
beforeEach(() => {
  openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
});
afterEach(() => openSpy.mockRestore());

const nodeLink = () => {
  fireEvent.click(screen.getAllByText(/^CORE-A/)[0]);
  return openSpy.mock.calls[openSpy.mock.calls.length - 1][0];
};
const linkLink = () => {
  fireEvent.click(screen.getAllByTestId('link')[0].querySelector('polyline')!);
  return openSpy.mock.calls[openSpy.mock.calls.length - 1][0];
};

describe('a variable change with the same options and data (#566)', () => {
  test('the same replaceVariables function, now returning the new value, and a new renderCounter', () => {
    const fixed = fixedProps();
    const env = { value: 'prod' };
    const replaceVariables = (s: string) => s.replace(/\$env/g, env.value);
    const { rerender } = render(<WeathermapPanel {...props(fixed, replaceVariables, 1)} />);
    expect(screen.getByText('CORE-A (prod)')).toBeInTheDocument();
    expect(nodeLink()).toBe('/d/target/x?var-env=prod');

    // What Grafana 12.4 sends after the change: only renderCounter is new.
    env.value = 'lab';
    rerender(<WeathermapPanel {...props(fixed, replaceVariables, 2)} />);
    expect(screen.getByText('CORE-A (lab)')).toBeInTheDocument();
    expect(screen.queryByText('CORE-A (prod)')).toBeNull();
    expect(nodeLink()).toBe('/d/target/x?var-env=lab');
    expect(linkLink()).toBe('/d/link/x?var-env=lab');
  });

  test('a new replaceVariables function', () => {
    const fixed = fixedProps();
    const { rerender } = render(<WeathermapPanel {...props(fixed, (s) => s.replace(/\$env/g, 'prod'))} />);
    expect(screen.getByText('CORE-A (prod)')).toBeInTheDocument();

    rerender(<WeathermapPanel {...props(fixed, (s) => s.replace(/\$env/g, 'R&D lab'))} />);
    expect(screen.getByText('CORE-A (R&D lab)')).toBeInTheDocument();
    expect(nodeLink()).toBe('/d/target/x?var-env=R&D lab');
    expect(linkLink()).toBe('/d/link/x?var-env=R&D lab');
  });

  test("the panel's own renders (hover) resolve none of the map's variables again", () => {
    // A map with hundreds of $-queries would otherwise resolve every one of
    // them on each mouse move.
    const fixed = fixedProps();
    const replaceVariables = jest.fn((s: string) => s.replace(/\$env/g, 'prod'));
    render(<WeathermapPanel {...props(fixed, replaceVariables)} />);
    replaceVariables.mockClear();
    const polyline = screen.getAllByTestId('link')[0].querySelector('polyline')!;
    for (let i = 0; i < 10; i++) {
      fireEvent.mouseMove(polyline, { clientX: 100 + i, clientY: 150 });
      expect(screen.getByTestId('weathermap-link-tooltip')).toBeInTheDocument();
      fireEvent.mouseOut(polyline);
    }
    expect(screen.queryByTestId('weathermap-link-tooltip')).toBeNull();
    expect(replaceVariables.mock.calls.filter(([s]) => s.includes('$'))).toEqual([]);
  });

  test('a render with the same values keeps the drawn nodes and links', () => {
    // Hover and other local state re-render the panel all the time; the
    // drawn state must not be rebuilt when nothing it shows has changed.
    const fixed = fixedProps();
    const replaceVariables = jest.fn((s: string) => s.replace(/\$env/g, 'prod'));
    const { rerender, container } = render(<WeathermapPanel {...props(fixed, replaceVariables)} />);
    const labelBefore = screen.getByText('CORE-A (prod)');
    const pathBefore = container.querySelector('[data-testid="link"] polyline');
    rerender(<WeathermapPanel {...props(fixed, replaceVariables)} />);
    expect(screen.getByText('CORE-A (prod)')).toBe(labelBefore);
    expect(container.querySelector('[data-testid="link"] polyline')).toBe(pathBefore);
  });
});
