// Maps migrated from the original knightss27 plugin lost their icons once it
// was uninstalled (#722). It saved each built-in icon as
// `public/plugins/knightss27-weathermap-panel/icons/<set>/<name>.svg`, and the
// panel drew that path as saved, so the icons were served by the old plugin,
// and 404'd without it. Every one of those icons is bundled here under the
// same relative path; the panel draws, measures and exports this plugin's
// copy, writes nothing while the map is only viewed, and writes the new paths
// back once from the panel editor.
import React, { useState } from 'react';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps, StandardEditorProps } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { ExportForm } from './forms/ExportForm';
import { Icon, SimpleOptions, Weathermap } from './types';
import { handleVersionedStateUpdates } from './utils';
import { getData, theme } from './testData';
import { deepFreeze } from './test/deepFreeze';

const OLD = 'public/plugins/knightss27-weathermap-panel/';
const NEW = 'public/plugins/tamirsuliman-weathermap-panel/';
const ROUTER = 'icons/cisco/router.svg';
const CLOUD = 'icons/networking/cloud.svg';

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

const icon = (src: string, drawInside = false): Icon => ({
  src,
  name: 'cisco/router',
  size: { width: 40, height: 40 },
  padding: { vertical: 4, horizontal: 4 },
  drawInside,
});

// A current (schema 14) map, as knightss27 v0.4.3 saved it and as this plugin
// kept it through 1.8.2: no migration runs on it, so the version can't be what
// triggers the rewrite. Node A draws its icon inside its box, Node B on its
// own; the link keeps a copy of both ends, icons included.
const savedMap = (srcA: string, srcB = srcA): Weathermap => {
  const wm: Weathermap = JSON.parse(JSON.stringify(handleVersionedStateUpdates(getData(theme), theme)));
  wm.nodes[0].nodeIcon = icon(srcA, true);
  wm.nodes[1].nodeIcon = icon(srcB);
  wm.links[0].nodes = [JSON.parse(JSON.stringify(wm.nodes[0])), JSON.parse(JSON.stringify(wm.nodes[1]))];
  return wm;
};

const props = (weathermap: Weathermap, onOptionsChange = jest.fn()) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap },
    width: 600,
    height: 400,
    onOptionsChange,
  }) as unknown as PanelProps<SimpleOptions>;

const iconHrefs = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('image')).map((i) => i.getAttribute('href'));
// SVG ids carry React's per-render id: the same map rendered twice differs
// only there.
const markup = (container: HTMLElement) => container.innerHTML.replace(/wm-1-[^-"]+/g, 'wm-1-ID');

describe('knightss27 icon paths draw from this plugin (#722)', () => {
  test("a node saved with a knightss27 icon path draws this plugin's icon", () => {
    setEditMode(false);
    const { container } = render(<WeathermapPanel {...props(deepFreeze(savedMap(OLD + ROUTER)))} />);

    expect(iconHrefs(container)).toEqual([NEW + ROUTER, NEW + ROUTER]);
  });

  // Drawing and measuring at once: the node boxes, label offsets, link ends
  // and icons come out exactly as for the same map saved with this plugin's
  // paths.
  test('the map draws exactly as the same map saved with this plugin’s icon paths', () => {
    setEditMode(false);
    const want = render(<WeathermapPanel {...props(savedMap(NEW + ROUTER, NEW + CLOUD))} />);
    const expected = markup(want.container);
    want.unmount();

    const { container } = render(<WeathermapPanel {...props(deepFreeze(savedMap(OLD + ROUTER, OLD + CLOUD)))} />);

    expect(markup(container)).toBe(expected);
  });

  test.each([
    ['a custom URL', 'https://example.com/icons/router.svg'],
    ["another plugin's path", 'public/plugins/other-panel/' + ROUTER],
    ['an old-plugin icon this plugin has no file for', OLD + 'icons/cisco/no-such-icon.svg'],
    ['a root-relative old path', '/' + OLD + ROUTER],
  ])('control: %s is drawn as saved', (_what, src) => {
    setEditMode(false);
    const { container } = render(<WeathermapPanel {...props(deepFreeze(savedMap(src)))} />);

    expect(iconHrefs(container)).toEqual([src, src]);
  });

  test('control: an empty icon src draws no icon', () => {
    setEditMode(false);
    const { container } = render(<WeathermapPanel {...props(deepFreeze(savedMap('')))} />);

    expect(iconHrefs(container)).toEqual([]);
  });

  test.each([false, true])('a background saved as a knightss27 icon path, attached to the map %p', (attach) => {
    setEditMode(false);
    const wm = savedMap('');
    wm.settings.panel.backgroundImage = { url: OLD + CLOUD, fit: 'contain', attachToCanvas: attach };
    const { container } = render(<WeathermapPanel {...props(deepFreeze(wm))} />);

    const drawn = attach
      ? iconHrefs(container)
      : Array.from(container.querySelectorAll<HTMLElement>('[style]'))
          .map((el) => el.style.backgroundImage.replace(/^url\(["']?|["']?\)$/g, ''))
          .filter(Boolean);
    expect(drawn).toEqual([NEW + CLOUD]);
  });

  test('control: a background in the old folder that this plugin has no file for is drawn as saved', () => {
    setEditMode(false);
    const wm = savedMap('');
    wm.settings.panel.backgroundImage = { url: OLD + 'img/example_00.png', fit: 'contain', attachToCanvas: true };
    const { container } = render(<WeathermapPanel {...props(deepFreeze(wm))} />);

    expect(iconHrefs(container)).toEqual([OLD + 'img/example_00.png']);
  });

  test('the SVG export inlines this plugin’s icon', async () => {
    setEditMode(true);
    const wm = savedMap(OLD + ROUTER);
    render(<WeathermapPanel {...props(deepFreeze(wm))} />);
    const fetchMock = jest.fn(() =>
      Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob(['<svg/>'], { type: 'image/svg+xml' })) })
    );
    const saved = { fetch: global.fetch, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    Object.assign(global, { fetch: fetchMock });
    Object.assign(URL, { createObjectURL: jest.fn(() => 'blob:mock'), revokeObjectURL: jest.fn() });
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      render(<ExportForm {...({ value: wm, onChange: jest.fn() } as unknown as StandardEditorProps<Weathermap>)} />);
      fireEvent.click(screen.getByText('Export SVG'));
      await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());

      expect(fetchMock.mock.calls.map((c: unknown[]) => c[0])).toEqual([`http://localhost/${NEW}${ROUTER}`]);
    } finally {
      click.mockRestore();
      Object.assign(global, { fetch: saved.fetch });
      Object.assign(URL, { createObjectURL: saved.create, revokeObjectURL: saved.revoke });
    }
  });
});

describe('the rewrite is saved only from the panel editor (#722, #575)', () => {
  test('viewing writes nothing, across data refreshes', () => {
    setEditMode(false);
    const onOptionsChange = jest.fn();
    const saved = deepFreeze(savedMap(OLD + ROUTER));
    const { rerender } = render(<WeathermapPanel {...props(saved, onOptionsChange)} />);
    rerender(<WeathermapPanel {...props(saved, onOptionsChange)} />);

    expect(onOptionsChange).not.toHaveBeenCalled();
  });

  // Grafana hands each write back as the panel's new options.
  const PanelHost = ({ initial, writes }: { initial: Weathermap; writes: Weathermap[] }) => {
    const [weathermap, setWeathermap] = useState(initial);
    const onOptionsChange = (o: SimpleOptions) => {
      writes.push(o.weathermap);
      if (writes.length < 10) {
        setWeathermap(deepFreeze(JSON.parse(JSON.stringify(o.weathermap))));
      }
    };
    return <WeathermapPanel {...props(weathermap, onOptionsChange as jest.Mock)} />;
  };

  test('the panel editor writes the new paths once, and nothing else', async () => {
    setEditMode(true);
    const saved = deepFreeze(savedMap(OLD + ROUTER, 'https://example.com/b.svg'));
    const writes: Weathermap[] = [];
    render(<PanelHost initial={saved} writes={writes} />);
    await act(async () => {});

    expect(writes).toHaveLength(1);
    const expected = savedMap(NEW + ROUTER, 'https://example.com/b.svg');
    expect(JSON.parse(JSON.stringify(writes[0]))).toEqual(JSON.parse(JSON.stringify(expected)));
  });

  test('control: a map with this plugin’s paths is not written in the panel editor', async () => {
    setEditMode(true);
    const writes: Weathermap[] = [];
    render(<PanelHost initial={deepFreeze(savedMap(NEW + ROUTER, 'https://example.com/b.svg'))} writes={writes} />);
    await act(async () => {});

    expect(writes).toHaveLength(0);
  });
});
