// A dashboard that is only viewed must not change (#575). The panel migrates
// an older map (an older schema version, missing settings, a legacy query
// name) and wrote the result back from view mode too. Grafana 11.0's
// dashboards count any options change as an edit, so an Editor who only
// looked at such a dashboard was asked to save changes they never made, on
// every visit, and a provisioned dashboard could never be saved to stop it.
// The migrated copy is what the panel draws in both modes; it is written back
// only from the panel editor.
import React from 'react';
import {
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { CURRENT_VERSION, handleVersionedStateUpdates } from './utils';
import { getData, theme } from './testData';
import { deepFreeze } from './test/deepFreeze';

type Json = Record<string, unknown>;

let getSearchSpy: jest.SpyInstance | undefined;
const setEditMode = (on: boolean) => {
  getSearchSpy?.mockRestore();
  getSearchSpy = jest
    .spyOn(locationService, 'getSearch')
    .mockReturnValue(new URLSearchParams(on ? 'editPanel=1' : 'viewPanel=1'));
};
afterEach(() => {
  getSearchSpy?.mockRestore();
  getSearchSpy = undefined;
});

const current = (): Weathermap => JSON.parse(JSON.stringify(handleVersionedStateUpdates(getData(theme), theme)));

// 'Interface A' is the name the original plugin bound (the first non-time
// field); this plugin binds the value field, 'Throughput A' (#331).
const legacyFrame = toDataFrame({
  refId: 'A',
  fields: [
    { name: 'Time', values: [1, 2] },
    { name: 'iface', type: FieldType.string, values: ['a', 'b'], config: { displayNameFromDS: 'Interface A' } },
    { name: 'bps', values: [777, 777], config: { displayNameFromDS: 'Throughput A' } },
  ],
});

// Every kind of saved map the panel rewrites, with the data it is shown with.
const OLDER: Array<[string, () => Weathermap, PanelProps['data']['series']]> = [
  ['schema version 1', () => getData(theme), []],
  [
    'no version (the original plugin)',
    () => {
      const wm = getData(theme) as unknown as Json;
      delete wm.version;
      return wm as unknown as Weathermap;
    },
    [],
  ],
  [
    'a current map without settings.panel (#224)',
    () => {
      const wm = current() as unknown as { settings: Json };
      delete wm.settings.panel;
      return wm as unknown as Weathermap;
    },
    [],
  ],
  [
    'a legacy query name (#331)',
    () => {
      const wm = current();
      wm.links[0].sides.A.query = 'Interface A';
      return wm;
    },
    [legacyFrame],
  ],
  [
    // A current map: the path alone is what the panel rewrites (#722).
    'an icon path into the knightss27 plugin (#722)',
    () => {
      const wm = current();
      wm.nodes[0].nodeIcon = {
        src: 'public/plugins/knightss27-weathermap-panel/icons/cisco/router.svg',
        name: 'cisco/router',
        size: { width: 40, height: 40 },
        padding: { vertical: 0, horizontal: 0 },
        drawInside: false,
      };
      return wm;
    },
    [],
  ],
];

const props = (weathermap: Weathermap, series: PanelProps['data']['series'], onOptionsChange: jest.Mock) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series, timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap },
    width: 600,
    height: 400,
    onOptionsChange,
  }) as unknown as PanelProps<SimpleOptions>;

// SVG ids carry React's per-render id: the same map rendered twice differs
// only there.
const markup = (container: HTMLElement) => container.innerHTML.replace(/wm-1-[^-"]+/g, 'wm-1-ID');

describe('viewing a dashboard never writes the panel options (#575)', () => {
  test.each(OLDER)('%s: nothing written, across data refreshes', (_name, make, series) => {
    setEditMode(false);
    const onOptionsChange = jest.fn();
    const saved = deepFreeze(make());
    const { rerender } = render(<WeathermapPanel {...props(saved, series, onOptionsChange)} />);
    // A refresh hands the panel new data, the same options.
    rerender(<WeathermapPanel {...props(saved, [...series], onOptionsChange)} />);
    rerender(<WeathermapPanel {...props(saved, [...series], onOptionsChange)} />);

    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test.each(OLDER)('%s: drawn exactly as the migrated map it is saved as in the editor', (_name, make, series) => {
    setEditMode(true);
    const write = jest.fn();
    render(<WeathermapPanel {...props(deepFreeze(make()), series, write)} />).unmount();
    const migrated = write.mock.calls[0][0].weathermap;
    setEditMode(false);
    const expected = render(<WeathermapPanel {...props(migrated, series, jest.fn())} />);
    const want = markup(expected.container);
    expected.unmount();

    const { container } = render(<WeathermapPanel {...props(deepFreeze(make()), series, jest.fn())} />);

    expect(markup(container)).toBe(want);
  });

  // The editor still saves the migration, once.
  test.each(OLDER)('%s: written back once in the panel editor', (_name, make, series) => {
    setEditMode(true);
    const onOptionsChange = jest.fn();
    render(<WeathermapPanel {...props(deepFreeze(make()), series, onOptionsChange)} />);

    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    expect(onOptionsChange.mock.calls[0][0].weathermap.version).toBe(CURRENT_VERSION);
  });

  test('opening the panel editor on a viewed panel writes the migration then', () => {
    setEditMode(false);
    const onOptionsChange = jest.fn();
    const saved = deepFreeze(getData(theme));
    const { rerender } = render(<WeathermapPanel {...props(saved, [], onOptionsChange)} />);
    expect(onOptionsChange).not.toHaveBeenCalled();

    setEditMode(true);
    rerender(<WeathermapPanel {...props(saved, [], onOptionsChange)} />);

    expect(onOptionsChange).toHaveBeenCalledTimes(1);
  });

  // Control: a complete current map is never written, viewed or edited.
  test.each([false, true])('a current map, edit mode %p: nothing written', (edit) => {
    setEditMode(edit);
    const onOptionsChange = jest.fn();
    render(<WeathermapPanel {...props(deepFreeze(current()), [], onOptionsChange)} />);

    expect(onOptionsChange).not.toHaveBeenCalled();
  });
});
