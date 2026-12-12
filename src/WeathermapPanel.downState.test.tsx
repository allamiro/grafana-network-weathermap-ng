// A link whose Status Query reports down shows a static down state, with or
// without traffic animation: a dashed line in the down color, DOWN on both
// value labels and three ✕ badges. Before this, a map with animation off got
// only the dashed line; the labels kept the last stale throughput and there
// were no badges.
//
// What must not change:
// - a link that is up, and a map with no status query, render as before;
// - a map with animation on renders exactly as before (pinned by snapshots
//   recorded on main, and by WeathermapPanel.renderControl.test.tsx);
// - edit mode draws no badges, as before.
//
// A down link keeps its badges whenever it is not moving, too. They used to
// be drawn only by the running traffic animation, so an animated link lost
// them, and the animation legend went with them, when its animation paused
// for reduced motion or the timeline, or the link was over the Max Animated
// Links cap: a viewer who asked for less motion lost the down mark.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';
import { normalizeRender } from './test/renderSnapshot';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

// Live values are the last sample: traffic 50 of 100, status 1 (up) or 0 (down).
const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'traffic', type: FieldType.number, values: [40, 50] },
      { name: 'status-up', type: FieldType.number, values: [0, 1] },
      { name: 'status-down', type: FieldType.number, values: [1, 0] },
    ],
  }),
];

type Setup = { animation?: boolean; status?: 'status-up' | 'status-down'; blink?: boolean };

const mapWith = ({ animation, status, blink }: Setup): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const link = wm.links[0];
  link.id = 'down-state-link';
  link.sides.A = { ...link.sides.A, query: 'traffic', bandwidth: 100 };
  link.sides.Z = { ...link.sides.Z, query: 'traffic', bandwidth: 100 };
  if (status) {
    link.statusQuery = status;
  }
  if (blink) {
    link.statusBlink = true;
  }
  if (animation !== undefined) {
    wm.settings.animation = { enabled: animation };
  }
  return wm;
};

const props = (wm: Weathermap) =>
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

const renderMap = (setup: Setup) => render(<WeathermapPanel {...props(mapWith(setup))} />);

// The two drawn halves of the first link.
const halves = () => Array.from(screen.getAllByTestId('link')[0].querySelectorAll('polyline'));

const panelSnapshot = (container: HTMLElement) =>
  normalizeRender(container.firstElementChild!, { omit: ['[data-testid="weathermap-timeline"] > div'] });

let searchSpy: jest.SpyInstance | undefined;
let savedMatchMedia: typeof window.matchMedia | undefined;
afterEach(() => {
  searchSpy?.mockRestore();
  searchSpy = undefined;
  if (savedMatchMedia) {
    window.matchMedia = savedMatchMedia;
    savedMatchMedia = undefined;
  }
});

const editMode = () => {
  searchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
};

// The jest setup's matchMedia matches nothing; this one matches reduced motion.
const reducedMotion = () => {
  savedMatchMedia = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  })) as unknown as typeof window.matchMedia;
};

describe('a down link with animation off', () => {
  test('is dashed in the down color, says DOWN on both sides and has three ✕ badges', () => {
    renderMap({ animation: false, status: 'status-down' });

    halves().forEach((half) => {
      expect(half).toHaveAttribute('stroke-dasharray', '8 4');
      expect(half).toHaveAttribute('stroke', '#d32f2f');
    });
    expect(screen.getAllByText('DOWN')).toHaveLength(2);
    expect(screen.queryByText(/50 b\/s/)).toBeNull();
    const badges = screen.getAllByTestId('link-down-marker');
    expect(badges).toHaveLength(3);
    // Static: nothing in a badge moves, and no traffic dots are drawn.
    badges.forEach((b) => expect(b.querySelector('animate, animateMotion')).toBeNull());
    expect(screen.queryAllByTestId('link-anim-dot')).toHaveLength(0);
    // No animation legend: nothing on the map is animated.
    expect(screen.queryByTestId('animation-legend')).toBeNull();
  });

  test('a map saved with no animation settings at all gets the same down state', () => {
    renderMap({ status: 'status-down' });

    expect(screen.getAllByText('DOWN')).toHaveLength(2);
    expect(screen.getAllByTestId('link-down-marker')).toHaveLength(3);
  });

  test('a link with animation turned off on an animated map gets the static down state', () => {
    const wm = mapWith({ animation: true, status: 'status-down' });
    wm.links[0].animation = 'disabled';
    render(<WeathermapPanel {...props(wm)} />);

    expect(screen.getAllByText('DOWN')).toHaveLength(2);
    expect(screen.getAllByTestId('link-down-marker')).toHaveLength(3);
  });

  test('the badges stay under reduced motion: they do not move', () => {
    reducedMotion();
    renderMap({ animation: false, status: 'status-down' });

    expect(screen.getAllByTestId('link-down-marker')).toHaveLength(3);
  });

  test('the blink is still only the link option, as before', () => {
    renderMap({ animation: false, status: 'status-down' });
    halves().forEach((half) => expect(half.getAttribute('style') ?? '').not.toMatch(/animation/));
  });

  test('edit mode shows DOWN but no badges, as it drew none before', () => {
    editMode();
    renderMap({ animation: false, status: 'status-down' });

    expect(screen.getAllByText('DOWN')).toHaveLength(2);
    expect(screen.queryAllByTestId('link-down-marker')).toHaveLength(0);
  });
});

describe('unchanged', () => {
  test('animation off, status up: value labels, solid line, no badges', () => {
    const { container } = renderMap({ animation: false, status: 'status-up' });

    halves().forEach((half) => expect(half).not.toHaveAttribute('stroke-dasharray'));
    expect(screen.queryAllByText('DOWN')).toHaveLength(0);
    expect(screen.getAllByText(/50 b\/s/).length).toBeGreaterThan(0);
    expect(screen.queryAllByTestId('link-down-marker')).toHaveLength(0);
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('no status query: value labels, solid line, no badges', () => {
    const { container } = renderMap({ animation: false });

    halves().forEach((half) => expect(half).not.toHaveAttribute('stroke-dasharray'));
    expect(screen.queryAllByText('DOWN')).toHaveLength(0);
    expect(screen.queryAllByTestId('link-down-marker')).toHaveLength(0);
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('animation on, status down: renders exactly as before', () => {
    const { container } = renderMap({ animation: true, status: 'status-down' });

    expect(screen.getAllByText('DOWN')).toHaveLength(2);
    expect(screen.getAllByTestId('link-down-marker')).toHaveLength(3);
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('animation on, status down, blinking: renders exactly as before', () => {
    const { container } = renderMap({ animation: true, status: 'status-down', blink: true });

    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('animation on, status up: renders exactly as before', () => {
    const { container } = renderMap({ animation: true, status: 'status-up' });

    expect(screen.queryAllByTestId('link-down-marker')).toHaveLength(0);
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('animation on in edit mode: no badges, as before', () => {
    editMode();
    renderMap({ animation: true, status: 'status-down' });

    expect(screen.queryAllByTestId('link-down-marker')).toHaveLength(0);
  });
});

// Status overrides flow animation (#613). The links guide says "While down,
// status rendering overrides gradient/flow-animation", but a DOWN link on a
// map with Flow Animation on (and Blink off) kept the moving traffic dash:
// its inline `stroke-dasharray: 10 5` and flow animation replaced the down
// half's `8 4` dash, so an outage looked like flowing traffic.
describe('a DOWN link never shows the flow animation (#613)', () => {
  type FlowCase = { blink: boolean; singleDirection: boolean; animation: boolean; status: 'status-down' | 'missing' };
  const flowMap = ({ blink, singleDirection, animation, status }: FlowCase) => {
    const wm = mapWith({ animation, blink, status: status === 'missing' ? undefined : status });
    wm.settings.link.flowAnimation = { enabled: true, speed: 2 };
    wm.links[0].singleDirection = singleDirection;
    if (status === 'missing') {
      // A status query that returns no series is down too.
      wm.links[0].statusQuery = 'no-such-series';
    }
    return wm;
  };

  // What each drawn half paints: the dash a viewer sees (an inline style
  // wins over the attribute) and its animation.
  const painted = () =>
    halves().map((h) => ({
      dash: h.style.strokeDasharray || h.getAttribute('stroke-dasharray'),
      animated: h.style.animation !== '',
    }));

  const cases: FlowCase[] = [];
  for (const blink of [false, true]) {
    for (const singleDirection of [false, true]) {
      for (const animation of [false, true]) {
        for (const status of ['status-down', 'missing'] as const) {
          cases.push({ blink, singleDirection, animation, status });
        }
      }
    }
  }

  test.each(cases)(
    'blink $blink, single direction $singleDirection, traffic animation $animation, status $status',
    (c) => {
      render(<WeathermapPanel {...props(flowMap(c))} />);
      const halvesPainted = painted();
      expect(halvesPainted).toHaveLength(c.singleDirection ? 1 : 2);
      halvesPainted.forEach((half) => {
        // The down dash, never the flow's 10 5; moving only when it blinks.
        expect(half.dash).toBe('8 4');
        expect(half.animated).toBe(c.blink);
      });
      if (c.blink) {
        halves().forEach((h) => expect(h.style.animation).toContain('1s ease-in-out infinite'));
      }
    }
  );

  test('control: an up link on the same map keeps its flow dash and animation', () => {
    const wm = mapWith({ status: 'status-up' });
    wm.settings.link.flowAnimation = { enabled: true, speed: 2 };
    render(<WeathermapPanel {...props(wm)} />);
    halves().forEach((h) => {
      expect(h.style.strokeDasharray).toBe('10 5');
      expect(h.style.animation).toContain('2s linear infinite');
      expect(h).not.toHaveAttribute('stroke-dasharray');
    });
  });

  test('control: reduced motion stops the flow and the blink, as before', () => {
    reducedMotion();
    render(
      <WeathermapPanel
        {...props(flowMap({ blink: true, singleDirection: false, animation: false, status: 'status-down' }))}
      />
    );
    halves().forEach((h) => {
      expect(h.style.animation).toBe('');
      expect(h).toHaveAttribute('stroke-dasharray', '8 4');
    });
  });
});

describe('a down link keeps its ✕ badges whenever it is not moving', () => {
  // Down for the whole range, so the link is down at any scrubbed time too.
  const downAllRange = () =>
    toDataFrame({
      fields: [
        { name: 'Time', type: FieldType.time, values: [1000, 2000] },
        { name: 'status-off', type: FieldType.number, values: [0, 0] },
      ],
    });
  const renderDown = (configure: (wm: Weathermap) => void) => {
    const wm = mapWith({ status: 'status-down' });
    wm.links[0].statusQuery = 'status-off';
    configure(wm);
    const p = props(wm);
    p.data = { ...p.data, series: [...p.data.series, downAllRange()] };
    return render(<WeathermapPanel {...p} />);
  };
  // One step back from live on the Timeline Slider: animation pauses while
  // the map replays a past time.
  const scrubBack = () => fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft', keyCode: 37 });
  const legendRows = () =>
    Array.from(screen.getByTestId('animation-legend').children).map((row) => row.textContent ?? '');

  const conditions: Array<[string, (wm: Weathermap) => void, () => void]> = [
    ['animation off', (wm) => (wm.settings.animation = { enabled: false }), () => {}],
    ['animation on, running', (wm) => (wm.settings.animation = { enabled: true }), () => {}],
    ['animation on, reduced motion', (wm) => (wm.settings.animation = { enabled: true }), reducedMotion],
    [
      'per-link animation on, reduced motion',
      (wm) => {
        wm.settings.animation = { enabled: false };
        wm.links[0].animation = 'enabled';
      },
      reducedMotion,
    ],
    [
      'animation on, over the Max Animated Links cap',
      (wm) => (wm.settings.animation = { enabled: true, maxAnimatedLinks: 0 }),
      () => {},
    ],
  ];

  test.each(conditions)('%s: three static ✕ badges', (_, configure, before) => {
    before();
    const { container } = renderDown(configure);

    const badges = screen.getAllByTestId('link-down-marker');
    expect(badges).toHaveLength(3);
    // Static: no badge moves, and nothing is drawn twice.
    badges.forEach((b) => expect(b.querySelector('animate, animateMotion')).toBeNull());
    expect(screen.getAllByText('DOWN')).toHaveLength(2);
    expect(container.querySelectorAll('[data-testid="link-down-marker"]')).toHaveLength(3);
  });

  test('animation on, timeline scrubbed back: three static ✕ badges', () => {
    renderDown((wm) => {
      wm.settings.animation = { enabled: true };
      wm.settings.link.timeline = { enabled: true };
    });
    expect(screen.getAllByTestId('link-down-marker')).toHaveLength(3);
    scrubBack();
    expect(screen.getAllByTestId('link-down-marker')).toHaveLength(3);
  });

  // Saved maps can hold a null link (#581). Controls: they pass without the
  // `l?.` guard too, since normalizeWeathermap drops a null link before the
  // panel reads the links (#664). They pin that the scan for links with their
  // own animation, which now runs in view mode as well, never trips on one.
  test.each([
    ['edit mode', editMode],
    ['view mode', () => {}],
  ])('control: a map whose links hold a null entry draws its other links: %s', (_, before) => {
    before();
    // No map-wide animation, so the panel looks for links with their own.
    const wm = mapWith({ status: 'status-down' });
    wm.links.push(null as unknown as Weathermap['links'][number]);
    render(<WeathermapPanel {...props(wm)} />);
    expect(screen.getAllByTestId('link')).toHaveLength(1);
  });

  test('edit mode still draws no badges, animated or not', () => {
    editMode();
    renderDown((wm) => (wm.settings.animation = { enabled: true, pauseInEditMode: true }));
    expect(screen.queryAllByTestId('link-down-marker')).toHaveLength(0);
  });

  // Edit mode still draws a down link's static badges, hidden, for Export SVG
  // to show. Placed after every badge the editor shows, they never move one.
  // Two parallel down links, animation running in edit mode: the first is
  // animated, so the editor shows its badges. With a cap of one animated
  // link, the second has hidden static badges; placed first, they would push
  // the first link's along. With a cap of two, both are animated and shown,
  // the first link's placed first: where they must be either way.
  test("edit mode: a link's hidden badges never move the badges the editor shows", () => {
    editMode();
    const parallelDownLinks = (maxAnimatedLinks: number) => (wm: Weathermap) => {
      wm.settings.animation = { enabled: true, pauseInEditMode: false, maxAnimatedLinks };
      const parallel = structuredClone(wm.links[0]);
      parallel.id = 'parallel-link';
      wm.links.push(parallel);
    };
    // Each link's shown badges, by link, in drawing order.
    const shownPerLink = (container: HTMLElement) => {
      const perLink = new Map<Element, string[]>();
      container.querySelectorAll('[data-testid="link-down-marker"] circle').forEach((disc) => {
        const link = disc.parentElement!.parentElement!;
        perLink.set(link, [...(perLink.get(link) ?? []), `${disc.getAttribute('cx')},${disc.getAttribute('cy')}`]);
      });
      return [...perLink.values()];
    };
    const bothShown = renderDown(parallelDownLinks(2));
    const [firstLink, secondLink] = shownPerLink(bothShown.container);
    bothShown.unmount();
    // Guard: the two links' badges are near enough to push each other along.
    expect(firstLink).toHaveLength(3);
    expect(secondLink).not.toEqual(firstLink);

    const secondHidden = renderDown(parallelDownLinks(1));
    expect(secondHidden.container.querySelectorAll('[data-wm-view-only] circle')).toHaveLength(3);
    expect(shownPerLink(secondHidden.container)).toEqual([firstLink]);
  });

  // Beside the down link, an up link with traffic: the one link that would
  // draw moving dots, so "no dots" is not true just because every link is down.
  const withMovingLink = (wm: Weathermap) => {
    wm.settings.animation = { enabled: true };
    wm.settings.link.flowAnimation = { enabled: true, speed: 2 };
    wm.links[0].statusBlink = true;
    const up = structuredClone(wm.links[0]);
    up.id = 'up-link-with-traffic';
    up.statusQuery = 'status-up';
    up.statusBlink = false;
    wm.links.push(up);
  };

  test('reduced motion: nothing on the map moves', () => {
    reducedMotion();
    const { container } = renderDown(withMovingLink);
    expect(container.querySelectorAll('animate, animateMotion')).toHaveLength(0);
    expect(screen.queryAllByTestId('link-anim-dot')).toHaveLength(0);
    screen
      .getAllByTestId('link')
      .flatMap((link) => Array.from(link.querySelectorAll('polyline')))
      .forEach((half) => expect(half.style.animation).toBe(''));
  });

  test('the same map without reduced motion moves: its up link draws dots', () => {
    renderDown(withMovingLink);
    expect(screen.queryAllByTestId('link-anim-dot').length).toBeGreaterThan(0);
  });

  describe('the animation legend', () => {
    const DOTS = /moving dots/;
    const DOWN = /static ✕ \+ DOWN/;

    test('running: both rows, as before', () => {
      renderDown((wm) => (wm.settings.animation = { enabled: true }));
      const rows = legendRows();
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatch(DOTS);
      expect(rows[1]).toMatch(DOWN);
    });

    test('reduced motion: it stays, with the ✕ row only, since no dots are drawn', () => {
      reducedMotion();
      renderDown((wm) => (wm.settings.animation = { enabled: true }));
      const rows = legendRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatch(DOWN);
      expect(within(screen.getByTestId('animation-legend')).queryByText(DOTS)).toBeNull();
    });

    test('timeline scrubbed back: it stays, with the ✕ row only', () => {
      renderDown((wm) => {
        wm.settings.animation = { enabled: true };
        wm.settings.link.timeline = { enabled: true };
      });
      expect(legendRows()).toHaveLength(2);
      scrubBack();
      expect(legendRows()).toHaveLength(1);
      expect(legendRows()[0]).toMatch(DOWN);
    });

    test('Show Animation Legend off still hides it under reduced motion', () => {
      reducedMotion();
      renderDown((wm) => (wm.settings.animation = { enabled: true, showLegend: false }));
      expect(screen.queryByTestId('animation-legend')).toBeNull();
    });

    test('edit mode, animation paused there: no legend, as before', () => {
      editMode();
      renderDown((wm) => (wm.settings.animation = { enabled: true }));
      expect(screen.queryByTestId('animation-legend')).toBeNull();
    });

    test('a map without animation: no legend, as before', () => {
      reducedMotion();
      renderDown((wm) => (wm.settings.animation = { enabled: false }));
      expect(screen.queryByTestId('animation-legend')).toBeNull();
    });
  });
});
