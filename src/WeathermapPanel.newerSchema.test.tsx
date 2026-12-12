// A map saved by a newer plugin release (higher schema version) and opened on
// an older install, after a rollback or in a mixed fleet. The older release
// must show it as saved: never "migrate" it down to its own version, never
// write it back on its own, and tell the user why.
import React from 'react';
import {
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelProps,
  StandardEditorProps,
  toDataFrame,
} from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { locationService } from '@grafana/runtime';
import { WeathermapPanel } from './WeathermapPanel';
import { WeathermapBuilder } from './forms/WeathermapBuilder';
import { SimpleOptions, Weathermap } from './types';
import { CURRENT_VERSION, handleVersionedStateUpdates } from './utils';
import { getData, theme } from './testData';
import { deepFreeze } from './test/deepFreeze';

const NEWER = CURRENT_VERSION + 1;

// A complete map as a newer release would save it: a higher version and a
// setting this release doesn't know.
const newerMap = (): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme) as Weathermap & Record<string, unknown>;
  wm.version = NEWER;
  (wm.settings as unknown as Record<string, unknown>).futureSetting = { keep: true };
  return wm;
};

const renderPanel = (weathermap: Weathermap, series = [] as PanelProps['data']['series']) => {
  const options = deepFreeze({ weathermap });
  const onOptionsChange = jest.fn();
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series, timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options,
    width: 600,
    height: 400,
    onOptionsChange,
  } as unknown as PanelProps<SimpleOptions>;
  const utils = render(<WeathermapPanel {...props} />);
  return { ...utils, onOptionsChange };
};

const notice = () => screen.queryByTestId('weathermap-data-notice');

let getSearchSpy: jest.SpyInstance | undefined;
const enterEditMode = () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
};
afterEach(() => {
  getSearchSpy?.mockRestore();
  getSearchSpy = undefined;
});

// jsdom's MouseEvent has no movementX/Y; the pan handler reads them.
class MouseMoveEvent extends MouseEvent {
  readonly movementX: number;
  readonly movementY: number;
  constructor(init: MouseEventInit & { movementX?: number; movementY?: number }) {
    super('mousemove', init);
    this.movementX = init.movementX ?? 0;
    this.movementY = init.movementY ?? 0;
  }
}
const mapSvg = (container: HTMLElement) => container.querySelector('svg[id^="nw-"]')!;

describe('panel', () => {
  // In the panel editor, the only place a migrated map is written (#575).
  test('a complete newer map renders as saved and is never written back', () => {
    enterEditMode();
    const { container, onOptionsChange } = renderPanel(newerMap());

    expect(container.querySelector('svg[id^="nw-"]')).toBeInTheDocument();
    expect(screen.getByText('Node A')).toBeInTheDocument();
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('in edit mode, shows a notice that the map was saved by a newer version', () => {
    enterEditMode();
    renderPanel(newerMap());

    expect(notice()).toHaveTextContent(
      `This map was saved by a newer version of the plugin (map version ${NEWER}). ` +
        `This release supports map version ${CURRENT_VERSION}, so it won't save changes to the map's format. ` +
        'Update the plugin to edit it safely.'
    );
  });

  test('viewers get the map without the notice', () => {
    renderPanel(newerMap());

    expect(screen.getByText('Node A')).toBeInTheDocument();
    expect(notice()).not.toBeInTheDocument();
  });

  test('an edit-mode background error still shows over the newer-version notice', () => {
    enterEditMode();
    const wm = newerMap();
    wm.settings.panel.backgroundImage = {
      url: 'data:text/html;base64,PHNjcmlwdD4=',
      fit: 'contain',
      attachToCanvas: true,
    };
    renderPanel(wm);

    expect(notice()).toHaveTextContent(/Background image source was rejected/);
  });

  test('a newer map missing settings still renders, repaired locally, and is not written back', () => {
    enterEditMode();
    const wm = newerMap();
    delete (wm.settings as unknown as Record<string, unknown>).tooltip;
    const { container, onOptionsChange } = renderPanel(wm);

    expect(container.querySelector('svg[id^="nw-"]')).toBeInTheDocument();
    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('a version that is not a finite number (1e999) still migrates, as before', () => {
    enterEditMode();
    const wm = JSON.parse(JSON.stringify(newerMap()).replace(`"version":${NEWER}`, '"version":1e999'));
    expect(wm.version).toBe(Infinity);
    const { onOptionsChange } = renderPanel(wm);

    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    expect(onOptionsChange.mock.calls[0][0].weathermap.version).toBe(CURRENT_VERSION);
  });

  test('a legacy query name in a newer map is not rebound and saved (#331)', () => {
    enterEditMode();
    const wm = newerMap();
    wm.links[0].sides.A.query = 'Interface A';
    const frame = toDataFrame({
      refId: 'A',
      fields: [
        { name: 'Time', values: [1, 2] },
        { name: 'iface', type: 'string', values: ['a', 'b'], config: { displayNameFromDS: 'Interface A' } },
        { name: 'bps', values: [777, 777], config: { displayNameFromDS: 'Throughput A' } },
      ],
    });
    const { onOptionsChange } = renderPanel(wm, [frame]);

    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('a current map gets no notice and an older map still migrates up', () => {
    enterEditMode();
    const current = renderPanel(handleVersionedStateUpdates(getData(theme), theme));
    expect(notice()).not.toBeInTheDocument();
    expect(current.onOptionsChange).not.toHaveBeenCalled();
    current.unmount();

    const old = renderPanel(getData(theme)); // schema version 1
    expect(notice()).not.toBeInTheDocument();
    expect(old.onOptionsChange).toHaveBeenCalledTimes(1);
    expect(old.onOptionsChange.mock.calls[0][0].weathermap.version).toBe(CURRENT_VERSION);
  });
});

// Mouse-up on the map persisted the pan offset after every click, moved or
// not. That wrote the panel options from view mode, including a locally
// repaired newer map.
describe('clicking the map', () => {
  test.each([
    ['current', () => handleVersionedStateUpdates(getData(theme), theme)],
    [
      'newer, repaired for render',
      () => {
        const wm = newerMap();
        delete (wm.settings as unknown as Record<string, unknown>).tooltip;
        return wm;
      },
    ],
  ])('a click without movement writes nothing (%s map)', (_, map) => {
    const { container, onOptionsChange } = renderPanel(map());
    fireEvent.mouseDown(mapSvg(container));
    fireEvent.mouseUp(mapSvg(container));

    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  test('a Shift+drag pan in edit mode still persists the new offset once', () => {
    enterEditMode();
    const { container, onOptionsChange } = renderPanel(handleVersionedStateUpdates(getData(theme), theme));
    fireEvent.mouseDown(mapSvg(container));
    fireEvent(
      mapSvg(container),
      new MouseMoveEvent({ movementX: 10, movementY: 5, shiftKey: true, buttons: 1, bubbles: true })
    );
    fireEvent.mouseUp(mapSvg(container));

    expect(onOptionsChange).toHaveBeenCalledTimes(1);
    const offset = onOptionsChange.mock.calls[0][0].weathermap.settings.panel.offset;
    expect(offset.x).not.toBe(0);
    expect(offset.y).not.toBe(0);
  });
});

describe('editor', () => {
  const renderBuilder = (value: Weathermap) => {
    const onChange = jest.fn();
    const props = {
      value: deepFreeze(value),
      onChange,
      context: { data: [] },
      item: { settings: { placeholder: '' } },
    } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
    render(<WeathermapBuilder {...props} />);
    return onChange;
  };

  test('opening the editor on a newer map does not save it back', () => {
    const onChange = renderBuilder(newerMap());

    expect(screen.getByText('Tooltip Font Size')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  test('opening the editor on a newer map missing settings does not save it back', () => {
    const wm = newerMap();
    delete (wm.settings as unknown as Record<string, unknown>).tooltip;
    const onChange = renderBuilder(wm);

    // The forms render from a locally repaired copy.
    expect(screen.getByText('Tooltip Font Size')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});
