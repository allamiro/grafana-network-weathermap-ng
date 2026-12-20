// #722: a panel on a dashboard that refreshes must let go of the data it has
// drawn. The drawn links' state holds the inputs they were built from, and
// those included hasReading (which series have a reading), a function made
// inside the render. A function made in a render keeps that render's whole
// scope alive, so each render's scope held the previous render's, and every
// data update stayed in memory: 45 MB a refresh on a 500-node map, until the
// browser tab ran out of memory on a NOC wall. The test also fails if any
// other such function (valueWithMode, say) goes into that state, or if a
// per-update cache holds its data strongly.
import React, { StrictMode, useLayoutEffect, useState } from 'react';
import { setFlagsFromString } from 'v8';
import { runInNewContext } from 'vm';
import {
  dateTime,
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelData,
  PanelProps,
  TimeRange,
  toDataFrame,
} from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { SimpleOptions } from 'types';
import { getData, theme } from 'testData';
import { handleVersionedStateUpdates } from 'utils';

// react-dom has no type declarations in this project, so its one function
// used here is given its type.
const { createPortal } = jest.requireActual<{
  createPortal: (children: React.ReactNode, container: Element) => React.ReactPortal;
}>('react-dom');

// Garbage collection on demand: what a page does on its own, given time.
setFlagsFromString('--expose-gc');
const gc: () => void = runInNewContext('gc');

const update = (n: number): PanelData =>
  ({
    state: LoadingState.Done,
    series: [
      toDataFrame({
        refId: 'A',
        fields: [
          { name: 'Time', type: FieldType.time, values: [1, 2] },
          { name: 'out', type: FieldType.number, values: [n, n + 1] },
          { name: 'in', type: FieldType.number, values: [n + 2, n + 3] },
        ],
      }),
    ],
    timeRange: getDefaultRelativeTimeRange(),
  }) as unknown as PanelData;

const props = (data: PanelData, weathermap: SimpleOptions['weathermap']) =>
  ({
    id: 1,
    data,
    timeRange: data.timeRange,
    timeZone: getTimeZone(),
    options: { weathermap },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

// The watched frames still alive after a full garbage collection. A WeakRef
// keeps its target alive until the end of the job that created or read it,
// so each collection waits for a new task first. A full collection costs
// more the more the Jest worker holds (a worker that already ran many suites
// holds a lot), so it runs only until everything watched is gone, at most
// three times.
const survivors = async (watched: Array<WeakRef<object>>) => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  let alive = watched;
  for (let i = 0; i < 3 && alive.length > 0; i++) {
    await tick();
    gc();
    await tick();
    alive = alive.filter((ref) => ref.deref() !== undefined);
  }
  return alive.length;
};

test('data updates the panel has drawn and replaced are not kept in memory', async () => {
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.query = 'out';
  weathermap.links[0].sides.Z.query = 'in';
  // Node status keeps an index of each update's series by name; it must let
  // go of them too.
  weathermap.nodes[0].statusQuery = 'out';
  const { rerender, getAllByTestId } = render(<WeathermapPanel {...props(update(0), weathermap)} />);
  // Ten refreshes, each a new data update; the first five are watched.
  const watched: Array<WeakRef<object>> = [];
  for (let n = 1; n <= 10; n++) {
    const data = update(n * 10);
    if (n <= 5) {
      watched.push(new WeakRef(data.series[0]));
    }
    rerender(<WeathermapPanel {...props(data, weathermap)} />);
  }
  // The last update is drawn: the guard against a test that renders nothing.
  expect(getAllByTestId('link-value-label')[0].textContent).toContain('101');
  let alive = -1;
  await act(async () => {
    alive = await survivors(watched);
  });
  expect(alive).toBe(0);
  // Rendering a small map ten times takes a fraction of a second; a full
  // garbage collection in a Jest worker that has run many suites can take
  // seconds on a loaded 2-core CI runner (9 s were seen at the default 5 s
  // timeout under a full local run), so this test gets a minute.
}, 60_000);

// #722, the first data update: a function the panel keeps for longer than one
// render (a native listener, a callback that never changes, the cleanup of an
// effect that runs once) must not be a closure made in a render. A closure
// keeps the whole scope of the render that made it, and with it that render's
// data update, for as long as the function is kept: until the panel unmounts
// for the ones made in the first render. That was one extra copy of the data,
// 45 MB on a 500-node map. Such functions are bound, from functions declared
// outside the component (latestCall.ts).
//
// React 18 keeps one more reference, which is not the panel's to drop: a DOM
// node keeps the props it was last committed with (`__reactProps$…`), and
// React 18 commits a node again only when one of its attributes or listeners
// changed. A container whose attributes never change therefore keeps the
// child elements of the first render, with their handlers, which are closures
// of that render. React 19 (Grafana 13) commits the pointer on every render.
// These tests run on the React in node_modules, so they clear that pointer
// before collecting, to check what the panel itself keeps.
const dropReactPropsPointers = (root: Element) => {
  let dropped = 0;
  root.querySelectorAll('*').forEach((el) => {
    Object.keys(el)
      .filter((key) => key.startsWith('__reactProps$'))
      .forEach((key) => {
        delete (el as unknown as Record<string, unknown>)[key];
        dropped++;
      });
  });
  return dropped;
};

type SavedMap = SimpleOptions['weathermap'];

// An hour that holds the samples of update() (at 1 and 2 ms), for the
// Timeline Slider: it is drawn only for a time range that has a length.
const HOUR: TimeRange = { from: dateTime(0), to: dateTime(3_600_000), raw: { from: 'now-1h', to: 'now' } };
const timelineOn = (weathermap: SavedMap) => {
  weathermap.settings.link.timeline = { enabled: true };
};
const liveButton = () => screen.getByRole('button', { name: /^(Live|Latest)$/ }) as HTMLButtonElement;

const firstUpdateCases: Array<{
  name: string;
  editMode?: boolean;
  setup?: (weathermap: SavedMap) => void;
  // The dashboard's time range, where the case needs one that has a length.
  timeRange?: TimeRange;
  // The options from the fourth data update on, if they change.
  later?: (weathermap: SavedMap) => SavedMap;
  // Done once the first data update is drawn.
  afterFirst?: () => void;
  // What must be on the page for the case to exercise what it names.
  drawn?: (container: HTMLElement) => void;
}> = [
  {
    // The wheel listener, the legend stack's scroll handler, the keyboard
    // handlers, the tooltip timer's cleanup, each node's drag listener and
    // cleanup, the touch gestures' cleanup.
    name: 'a map as saved',
  },
  {
    // The touch listeners bound to the map and what unbinds them.
    name: 'with zoom and pan in view mode',
    setup: (weathermap) => {
      weathermap.settings.panel.viewZoomPan = true;
    },
  },
  {
    // The legend scroll listener (bound only while a zone has a label) and
    // the cleanup that removes it.
    name: 'with a labelled zone',
    setup: (weathermap) => {
      weathermap.zones = [{ id: 'zone-1', label: 'Zone one', nodes: weathermap.nodes.slice(0, 2).map((n) => n.id) }];
    },
    drawn: (container) => expect(container.querySelector('[data-zone-label-id]')).not.toBeNull(),
  },
  {
    // The cleanup of the background image probe, kept until the image changes.
    name: 'in the editor, with a background image',
    editMode: true,
    setup: (weathermap) => {
      weathermap.settings.panel.backgroundImage = { url: 'https://example.com/floor.png', fit: 'contain' };
    },
  },
  {
    // The data update the "last seen" times were read from: held while
    // nothing can be unknown, it was the one drawn when the option changed.
    name: 'after missing data stops showing as unknown',
    setup: (weathermap) => {
      weathermap.settings.missingData = 'unknown';
    },
    later: (weathermap) => {
      const next: SavedMap = JSON.parse(JSON.stringify(weathermap));
      next.settings.missingData = 'down';
      return next;
    },
  },
  {
    // The Timeline Slider's change handler. Grafana's Slider keeps callbacks
    // of its own first render for as long as it is mounted (the number box's
    // blur handler in 11.6, the change-complete handler in 12.4 and 13.4), and
    // with them the onChange it was first given.
    name: 'with the Timeline Slider',
    setup: timelineOn,
    timeRange: HOUR,
    drawn: () => {
      expect(screen.getByRole('slider').getAttribute('aria-valuenow')).toBe('500');
      expect(liveButton().disabled).toBe(true);
    },
  },
  {
    // The same, with the handle moved off the end: the slider's own handlers
    // have run, and the button that goes back to the latest values has its.
    name: 'with the Timeline Slider, scrubbed',
    setup: timelineOn,
    timeRange: HOUR,
    afterFirst: () => fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft', keyCode: 37 }),
    drawn: () => {
      expect(screen.getByRole('slider').getAttribute('aria-valuenow')).toBe('499');
      expect(liveButton().disabled).toBe(false);
    },
  },
];

describe('the data updates a mounted panel has replaced, the first one included', () => {
  afterEach(() => jest.restoreAllMocks());

  test.each(firstUpdateCases)(
    'are not kept by the panel: $name',
    async ({ editMode, setup, timeRange, later, afterFirst, drawn }) => {
      if (editMode) {
        jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
      }
      const weathermap = handleVersionedStateUpdates(getData(theme), theme);
      weathermap.links[0].sides.A.query = 'out';
      weathermap.links[0].sides.Z.query = 'in';
      weathermap.nodes[0].statusQuery = 'out';
      setup?.(weathermap);
      const laterMap = later?.(weathermap);
      const watched: Array<WeakRef<object>> = [];
      // The panel's props are the state of a component around it. Testing
      // Library's render() keeps the element it was first given for as long as
      // its result is in use, so the panel with its first data update can't be
      // that element.
      let draw: (panelProps: PanelProps<SimpleOptions>) => void = () => undefined;
      const Dashboard = () => {
        const [panelProps, setPanelProps] = useState<PanelProps<SimpleOptions> | null>(null);
        draw = setPanelProps;
        return panelProps && <WeathermapPanel {...panelProps} />;
      };
      const { container, getAllByTestId } = render(<Dashboard />);
      for (let n = 0; n <= 10; n++) {
        // The first update (n = 0) mounts the panel; it and the next five are watched.
        const data = update(n * 10);
        if (n <= 5) {
          watched.push(new WeakRef(data.series[0]));
        }
        const drawnWith = props(data, n > 3 && laterMap ? laterMap : weathermap);
        act(() => draw(timeRange ? { ...drawnWith, timeRange } : drawnWith));
        if (n === 0) {
          afterFirst?.();
        }
      }
      // The last update is drawn, and so is what the case is about.
      expect(getAllByTestId('link-value-label')[0].textContent).toContain('101');
      drawn?.(container);
      // See above: React 18's own pointers, not the panel's.
      expect(dropReactPropsPointers(container)).toBeGreaterThan(0);
      let alive = -1;
      await act(async () => {
        alive = await survivors(watched);
      });
      expect(alive).toBe(0);
    },
    60_000
  );
});

// The Slider has one handler for good, so that handler must do what the
// latest render says, not what the render that made it said.
test('the Timeline Slider scrubs in the time range of the moment, not the one it was first drawn in', () => {
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  timelineOn(weathermap);
  const during = (timeRange: TimeRange) => ({ ...props(update(0), weathermap), timeRange, timeZone: 'utc' });
  const { rerender } = render(<WeathermapPanel {...during(HOUR)} />);
  // Ten hours on, the dashboard shows another hour: 10:00 to 11:00.
  const later = (ms: number) => dateTime(10 * 3_600_000 + ms);
  rerender(<WeathermapPanel {...during({ ...HOUR, from: later(0), to: later(3_600_000) })} />);
  fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft', keyCode: 37 });
  // One of the 500 steps back from the end of that hour: 7.2 seconds.
  const handle = screen.getByRole('slider');
  expect(handle.getAttribute('aria-valuenow')).toBe('499');
  expect(handle.getAttribute('aria-valuetext')).toBe('1970-01-01 10:59:52');
  // And back to the latest values.
  fireEvent.click(liveButton());
  expect(liveButton().disabled).toBe(true);
});

// #722, a removed page: React drops a removed page as one piece, its elements
// still attached to each other, so whatever holds one element of it holds the
// whole page. Grafana does hold removed pages (the panel editor after a
// change, a dashboard left while a toolbar button was in a CSS transition:
// its react-aria transition map keeps the element), and each kept a complete
// map with it. The panel takes its own elements out of the page when it is
// unmounted, as uPlot does for a Time series panel.
describe('a page removed with the panel on it', () => {
  const saved = () => {
    const weathermap = handleVersionedStateUpdates(getData(theme), theme);
    weathermap.links[0].sides.A.query = 'out';
    weathermap.links[0].sides.Z.query = 'in';
    return weathermap;
  };
  const Page = ({ panelProps }: { panelProps: PanelProps<SimpleOptions> | null }) => (
    <div data-testid="page">
      <button type="button">Refresh</button>
      {panelProps && <WeathermapPanel {...panelProps} />}
    </div>
  );

  test('does not keep the map when something still holds the page', async () => {
    const { container, unmount } = render(<Page panelProps={props(update(0), saved())} />);
    // What Grafana's transition map does: it holds a button of the page.
    const held = container.querySelector('button');
    const watched: Array<WeakRef<object>> = [];
    // Looked up in a function of its own, so this test holds no map element,
    // and by tag name: jsdom keeps what a selector last matched.
    (() => {
      const byTag = (tag: string, is: (el: Element) => boolean) =>
        Array.from(container.getElementsByTagName(tag)).find(is)!;
      watched.push(new WeakRef(byTag('svg', (el) => el.id.startsWith('nw-'))));
      watched.push(new WeakRef(byTag('g', (el) => el.getAttribute('data-testid') === 'link')));
    })();
    expect(watched[0].deref()).toBeDefined();
    unmount();
    let alive = -1;
    await act(async () => {
      alive = await survivors(watched);
    });
    expect(alive).toBe(0);
    // The page itself is still held, in one piece.
    expect(held?.parentElement?.getAttribute('data-testid')).toBe('page');
  }, 60_000);

  test('has the panel wrapper left in it, empty', () => {
    const { container, getByTestId, unmount } = render(<Page panelProps={props(update(0), saved())} />);
    const page = getByTestId('page');
    const map = container.querySelector('svg[id^="nw-"]')!;
    const wrapper = page.lastElementChild!;
    expect(wrapper.contains(map)).toBe(true);
    unmount();
    expect(page.isConnected).toBe(false);
    expect(wrapper.parentElement).toBe(page);
    expect(wrapper.childNodes.length).toBe(0);
    expect(map.isConnected).toBe(false);
  });

  test('is emptied of a map that was added after the panel mounted', () => {
    // A new panel has no map: it mounts as a message, and draws the map once
    // the editor has added nodes.
    const empty = { ...props(update(0), saved()), options: {} } as unknown as PanelProps<SimpleOptions>;
    const { container, getByTestId, rerender, unmount } = render(<Page panelProps={empty} />);
    expect(getByTestId('weathermap-empty')).toBeTruthy();
    rerender(<Page panelProps={props(update(10), saved())} />);
    const map = container.querySelector('svg[id^="nw-"]')!;
    const wrapper = getByTestId('page').lastElementChild!;
    expect(wrapper.contains(map)).toBe(true);
    unmount();
    expect(wrapper.childNodes.length).toBe(0);
  });

  test('a panel that stays on the page keeps its map when React runs its cleanups (StrictMode)', () => {
    // StrictMode unmounts and mounts every effect again on a mounted panel.
    const { container, getAllByTestId } = render(
      <StrictMode>
        <Page panelProps={props(update(0), saved())} />
      </StrictMode>
    );
    expect(container.querySelector('svg[id^="nw-"]')).not.toBeNull();
    expect(getAllByTestId('link').length).toBeGreaterThan(0);
    expect(getAllByTestId('link-value-label')[0].textContent).toContain('1');
  });

  const wrapperIn = (root: Element) => root.querySelector('[data-testid="page"]')!.lastElementChild!;
  const mapIn = (root: Element) => root.querySelector('svg[id^="nw-"]');
  const valueIn = (root: Element) => root.querySelector('[data-testid="link-value-label"]')?.textContent;
  const noticeIn = (root: Element) => root.querySelector('[data-testid="weathermap-data-notice"]');

  // The other half of the rule: nothing that is on the page is emptied. Here
  // something that is not React's puts the wrapper back on the page between
  // React's two rounds of cleanups, after the panel noted the tree it was in.
  test('a wrapper that is on the page when the panel is unmounted is left alone', () => {
    const container = document.createElement('div');
    let wrapper: Element | null = null;
    const MovesTheWrapper = () => {
      useLayoutEffect(
        () => () => {
          document.body.appendChild(wrapper!);
        },
        []
      );
      return null;
    };
    const { unmount } = render(
      <>
        <Page panelProps={props(update(0), saved())} />
        <MovesTheWrapper />
      </>,
      { container }
    );
    wrapper = wrapperIn(container);
    const map = mapIn(container);
    expect(map).not.toBeNull();
    unmount();
    expect(wrapper.isConnected).toBe(true);
    expect(container.contains(wrapper)).toBe(false);
    expect(wrapper.contains(map)).toBe(true);
    wrapper.remove();
  });

  // Other code moves the page into an element of its own between React's two
  // rounds of cleanups on a panel that stays mounted (StrictMode's here; a
  // tree React 19 hides with <Activity> gets the same two rounds). The
  // wrapper was then off the page and out of the tree it had been in, which
  // an unmount does too, and the mounted panel was emptied: blank, and the
  // next update that put the query-error notice in front of the map threw
  // NotFoundError. An unmount leaves the wrapper under the element it removed,
  // one the wrapper was in; this one is under an element it was never in.
  test('a mounted panel whose page other code moves away between the two rounds of cleanups keeps its map (StrictMode)', () => {
    const elsewhere = document.createElement('div');
    const moves = { left: 1 };
    const MovesThePage = () => {
      useLayoutEffect(
        () => () => {
          const page = document.querySelector('[data-testid="page"]');
          if (page && moves.left-- > 0) {
            elsewhere.appendChild(page);
          }
        },
        []
      );
      return null;
    };
    const weathermap = saved();
    const ui = (data: PanelData) => (
      <StrictMode>
        <Page panelProps={props(data, weathermap)} />
        <MovesThePage />
      </StrictMode>
    );
    const { container, rerender } = render(ui(update(0)));
    const page = elsewhere.firstElementChild!;
    // What the cleanups left, read before the page goes back where React
    // has it, so the unmount after the test can take it out.
    const left = { moved: !container.contains(page), map: page.lastElementChild!.contains(mapIn(page)) };
    const value = valueIn(page);
    container.appendChild(page);
    expect(moves.left).toBe(0);
    expect(left).toEqual({ moved: true, map: true });
    expect(value).toContain('1');
    // Back on the page, it takes that update.
    rerender(ui(failed()));
    expect(noticeIn(container)?.parentElement).toBe(wrapperIn(container));
    expect(wrapperIn(container).contains(mapIn(container))).toBe(true);
  });

  // The tree is noted in the layout cleanup, the last moment before an
  // unmount takes anything out, not after the panel is drawn: here the page
  // is taken out of the document after the panel's layout effect has run and
  // before StrictMode's cleanups. Noted when drawn, the wrapper's tree would
  // have been the document's, and the page taken out of it read as an unmount.
  test('a mounted panel whose page was taken out after it was drawn keeps its map (StrictMode)', () => {
    const took: { page: Element | null } = { page: null };
    const TakesThePageOut = () => {
      useLayoutEffect(() => {
        const page = document.querySelector('[data-testid="page"]');
        if (page && !took.page) {
          took.page = page;
          page.remove();
        }
      }, []);
      return null;
    };
    const { container } = render(
      <StrictMode>
        <Page panelProps={props(update(0), saved())} />
        <TakesThePageOut />
      </StrictMode>
    );
    const page = took.page!;
    const left = { onPage: page.isConnected, map: page.lastElementChild!.contains(mapIn(page)) };
    const value = valueIn(page);
    container.appendChild(page);
    expect(left).toEqual({ onPage: false, map: true });
    expect(value).toContain('1');
  });

  // The other way an unmount can go: the panel alone is taken off a page that
  // stays. The wrapper is then the element removed, the top of its own tree.
  test('a panel taken off a page that stays has its wrapper emptied', () => {
    const { getByTestId, rerender } = render(<Page panelProps={props(update(0), saved())} />);
    const page = getByTestId('page');
    const wrapper = page.lastElementChild!;
    expect(wrapper.contains(mapIn(page))).toBe(true);
    rerender(<Page panelProps={null} />);
    expect(page.isConnected).toBe(true);
    expect(wrapper.parentElement).toBeNull();
    expect(wrapper.childNodes.length).toBe(0);
  });

  // In Grafana many elements stand between the panel's wrapper and the page
  // React removes with it: the element removed is far above the wrapper, and
  // the wrapper is emptied all the same.
  test('a removed page with the panel deep inside it has the wrapper emptied', () => {
    const Nested = ({ levels, children }: { levels: number; children: React.ReactNode }) =>
      levels === 0 ? (
        <div data-testid="slot">{children}</div>
      ) : (
        <div>
          <Nested levels={levels - 1}>{children}</Nested>
        </div>
      );
    const { getByTestId, unmount } = render(
      <div data-testid="dashboard">
        <Nested levels={6}>
          <WeathermapPanel {...props(update(0), saved())} />
        </Nested>
      </div>
    );
    const dashboard = getByTestId('dashboard');
    const wrapper = getByTestId('slot').lastElementChild!;
    expect(wrapper.contains(mapIn(dashboard))).toBe(true);
    unmount();
    expect(dashboard.isConnected).toBe(false);
    expect(dashboard.contains(wrapper)).toBe(true);
    expect(wrapper.childNodes.length).toBe(0);
  });

  // The same cleanups, run while the panel is not on the page yet: drawn into
  // an element that is attached afterwards. "Off the page" is then true of a
  // panel that is mounted, and it was emptied: a blank panel, and the next
  // update that puts an element in front of one React still believed was
  // there (the query-error notice, in front of the map) threw NotFoundError
  // and took the whole root down.
  const failed = (): PanelData =>
    ({
      ...update(20),
      state: LoadingState.Error,
      errors: [{ refId: 'A', message: 'dial tcp: connection refused' }],
    }) as unknown as PanelData;

  describe.each([
    {
      where: 'a container attached after the first render',
      // The detached element the panel is drawn in, and what draws it there.
      draw: (target: HTMLElement) => ({
        ui: (panelProps: PanelProps<SimpleOptions>) => (
          <StrictMode>
            <Page panelProps={panelProps} />
          </StrictMode>
        ),
        options: { container: target },
      }),
    },
    {
      where: 'a portal whose target is attached later',
      draw: (target: HTMLElement) => ({
        ui: (panelProps: PanelProps<SimpleOptions>) => (
          <StrictMode>{createPortal(<Page panelProps={panelProps} />, target)}</StrictMode>
        ),
        options: {},
      }),
    },
  ])('drawn off the page, in $where', ({ draw }) => {
    let target: HTMLElement;
    beforeEach(() => {
      target = document.createElement('div');
    });
    afterEach(() => target.remove());

    test('the mounted panel keeps its map when React runs its cleanups (StrictMode)', () => {
      const { ui, options } = draw(target);
      render(ui(props(update(0), saved())), options);
      expect(target.isConnected).toBe(false);
      expect(mapIn(target)).not.toBeNull();
      expect(wrapperIn(target).contains(mapIn(target))).toBe(true);
      expect(valueIn(target)).toContain('1');
    });

    test('once on the page it takes an update that adds the query-error notice in front of the map', () => {
      const { ui, options } = draw(target);
      const weathermap = saved();
      const { rerender } = render(ui(props(update(0), weathermap)), options);
      document.body.appendChild(target);
      rerender(ui(props(failed(), weathermap)));
      const wrapper = wrapperIn(target);
      expect(noticeIn(target)?.textContent).toBe('Query error: dial tcp: connection refused');
      expect(noticeIn(target)?.parentElement).toBe(wrapper);
      expect(wrapper.contains(mapIn(target))).toBe(true);
      // And one more refresh draws its values.
      rerender(ui(props(update(40), weathermap)));
      expect(noticeIn(target)).toBeNull();
      expect(valueIn(target)).toContain('41');
    });

    test('it takes that update while still off the page, too', () => {
      const { ui, options } = draw(target);
      const weathermap = saved();
      const { rerender } = render(ui(props(update(0), weathermap)), options);
      rerender(ui(props(failed(), weathermap)));
      expect(noticeIn(target)?.parentElement).toBe(wrapperIn(target));
      expect(wrapperIn(target).contains(mapIn(target))).toBe(true);
    });

    test.each([{ when: 'while still off the page' }, { when: 'once on the page' }])(
      'unmounted $when, it is emptied all the same',
      ({ when }) => {
        const { ui, options } = draw(target);
        const { unmount } = render(ui(props(update(0), saved())), options);
        if (when === 'once on the page') {
          document.body.appendChild(target);
        }
        const wrapper = wrapperIn(target);
        expect(wrapper.childNodes.length).toBeGreaterThan(0);
        unmount();
        expect(wrapper.isConnected).toBe(false);
        expect(wrapper.childNodes.length).toBe(0);
      }
    );
  });
});
